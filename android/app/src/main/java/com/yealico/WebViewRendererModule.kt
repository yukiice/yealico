package com.yealico

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.net.Uri
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import org.json.JSONObject
import org.json.JSONTokener

/**
 * 用 Android WebView 渲染需要 JS 的详情/图库页，返回 outerHTML。
 *
 * 这是有意的“隐藏浏览器”而不是网络抓取：页面在真实 WebView 里执行，
 * 等待规则指定的 DOM 标记后把 DOM 交给现有规则引擎。一次只渲染一个页面。
 */
class WebViewRendererModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  private val handler = Handler(Looper.getMainLooper())
  private var active = false
  private var activeWebView: WebView? = null
  private val browserUserAgent =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
      "AppleWebKit/537.36 (KHTML, like Gecko) " +
      "Chrome/126.0.0.0 Safari/537.36"

  override fun getName(): String = "WebViewRenderer"

  @ReactMethod
  fun render(
    url: String,
    waitForSelector: String?,
    timeoutMs: Double,
    userAgent: String?,
    cookie: String?,
    promise: Promise,
  ) {
    // 先写入 Cookie 再 loadUrl：Cloudflare 的 cf_clearance 和登录态
    // 都靠这一步才能在页面请求时生效。
    if (!cookie.isNullOrEmpty()) {
      val manager = CookieManager.getInstance()
      manager.setAcceptCookie(true)
      manager.setCookie(url, cookie)
      manager.flush()
    }
    start(promise, waitForSelector, timeoutMs, userAgent) { webView ->
      webView.loadUrl(
        url,
        mapOf("Accept-Language" to "zh-CN,zh;q=0.9,en;q=0.8"),
      )
    }
  }

  @ReactMethod
  fun renderHtml(
    html: String,
    baseUrl: String,
    waitForSelector: String?,
    timeoutMs: Double,
    promise: Promise,
  ) {
    start(promise, waitForSelector, timeoutMs, null) { webView ->
      webView.loadDataWithBaseURL(baseUrl, html, "text/html", "UTF-8", null)
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun start(
    promise: Promise,
    waitForSelector: String?,
    timeoutMs: Double,
    userAgent: String?,
    load: (WebView) -> Unit,
  ) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "No current Android Activity for WebView")
      return
    }

    UiThreadUtil.runOnUiThread {
      if (active) {
        promise.reject("busy", "WebViewRenderer is already rendering a page")
        return@runOnUiThread
      }
      active = true

      val container = FrameLayout(activity).apply {
        alpha = 0f
      }
      var pollingStarted = false
      val webView = WebView(activity).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.loadsImagesAutomatically = false
        settings.blockNetworkImage = true
        settings.userAgentString =
          userAgent?.takeIf { it.isNotBlank() } ?: browserUserAgent
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        webViewClient = object : WebViewClient() {
          override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
          ): WebResourceResponse? {
            // mangacopy 的章节接口和章节主文档都按 Client Hints 分流：桌面 CH 的
            // HTML 带 contentKey（加密图片数据），移动 CH 的 HTML 不带，页面因此
            // 渲染不出图片。Android WebView 改不了 UA-CH，所以对这两类请求用
            // 桌面请求头代发，再把响应交给页面 JS 解密。
            val target = request.url.toString()
            val isChapterPage =
              request.isForMainFrame &&
                target.contains("/comic/") &&
                target.contains("/chapter/")
            val isChaptersApi =
              target.contains("/comicdetail/") && target.contains("/chapters")
            if (!isChapterPage && !isChaptersApi) {
              return null
            }
            return try {
              val connection = URL(target).openConnection() as HttpURLConnection
              connection.connectTimeout = 15_000
              connection.readTimeout = 15_000
              connection.instanceFollowRedirects = true
              connection.setRequestProperty("User-Agent", browserUserAgent)
              connection.setRequestProperty(
                "Accept",
                if (isChapterPage) {
                  "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
                } else {
                  "application/json, text/plain, */*"
                },
              )
              connection.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
              // WebResourceResponse 不会解压 gzip，显式要未压缩响应。
              connection.setRequestProperty("Accept-Encoding", "identity")
              connection.setRequestProperty("Sec-CH-UA-Mobile", "?0")
              connection.setRequestProperty("Sec-CH-UA-Platform", "\"macOS\"")
              connection.setRequestProperty(
                "Sec-CH-UA",
                "\"Chromium\";v=\"126\", \"Google Chrome\";v=\"126\", \"Not-A.Brand\";v=\"99\"",
              )
              val referer = request.requestHeaders["Referer"]
                ?: request.requestHeaders["referer"]
              if (!referer.isNullOrEmpty()) {
                connection.setRequestProperty("Referer", referer)
              }
              val cookie = CookieManager.getInstance().getCookie(target)
              if (!cookie.isNullOrEmpty()) {
                connection.setRequestProperty("Cookie", cookie)
              }
              connection.connect()
              if (connection.responseCode !in 200..299) {
                connection.disconnect()
                return null
              }
              val mime =
                connection.contentType?.substringBefore(';')
                  ?: if (isChapterPage) "text/html" else "application/json"
              WebResourceResponse(mime, "utf-8", connection.inputStream)
            } catch (error: Exception) {
              null
            }
          }

          override fun onPageFinished(view: WebView, finishedUrl: String) {
            if (pollingStarted) {
              return
            }
            pollingStarted = true
            pollForDocument(
              view,
              waitForSelector,
              timeoutMs.toLong().coerceAtLeast(1_000L),
              promise,
              container,
              0,
            )
          }

          override fun onReceivedHttpError(
            view: WebView,
            request: android.webkit.WebResourceRequest,
            errorResponse: android.webkit.WebResourceResponse,
          ) {
            if (request.isForMainFrame) {
              fail(
                promise,
                container,
                "http_error",
                "HTTP ${errorResponse.statusCode} for ${request.url}",
              )
            }
          }
        }
      }
      activeWebView = webView
      container.addView(
        webView,
        FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        ),
      )
      activity.addContentView(
        container,
        ViewGroup.LayoutParams(1, 1),
      )
      load(webView)
    }
  }

  private fun pollForDocument(
    webView: WebView,
    waitForSelector: String?,
    timeoutMs: Long,
    promise: Promise,
    container: FrameLayout,
    attempt: Int,
  ) {
    if (!active) {
      return
    }
    if (attempt * 100L > timeoutMs) {
      val infoScript =
        "document.title + ' | ' + location.href + ' | manga=' + " +
          "(document.querySelector('#manga') ? 'yes' : 'no') + ' | imgs=' + " +
          "document.querySelectorAll('img').length + ' | ' + " +
          "'wait=' + " + quoteJs(waitForSelector ?: "") + " + ' | ' + " +
          "Array.prototype.slice.call(document.images, 0, 4).map(function (img) {" +
          "return (img.src || '') + '|' + (img.className || '') + '|' + " +
          "(img.parentElement ? (img.parentElement.id || '') : '') + '|' + " +
          "(img.parentElement ? (img.parentElement.className || '') : '');" +
          "}).join(' ; ')"
      webView.evaluateJavascript(infoScript) { raw ->
        val info = decodeJavascriptString(raw)
        webView.evaluateJavascript(
          "(function(){try{return document.documentElement.outerHTML;}catch(e){return '';}})()",
        ) { htmlRaw ->
          val debugHtml = decodeJavascriptString(htmlRaw)
          val debuggable =
            (reactApplicationContext.applicationInfo.flags and
              ApplicationInfo.FLAG_DEBUGGABLE) != 0
          if (debuggable) {
            try {
              java.io.File(
                reactApplicationContext.filesDir,
                "yelico-last-render.html",
              ).writeText(debugHtml)
            } catch (error: Exception) {
              // 调试落盘失败不影响主流程。
            }
          }
          fail(
            promise,
            container,
            "timeout",
            "WebView render timed out after ${timeoutMs}ms: $info",
          )
        }
      }
      return
    }

    val script = if (waitForSelector.isNullOrBlank()) {
      // JSON API 会被 WebView 包成 <pre> 显示，outerHTML 不再是原始 JSON，
      // 规则引擎无法按 JSONPath 解析；这时返回 body.innerText。
      "(function(){try{var ct=(document.contentType||'').toLowerCase();" +
        "if(ct.indexOf('json')>=0&&document.body){return document.body.innerText;}}" +
        "catch(e){}return document.documentElement?document.documentElement.outerHTML:null;})()"
    } else {
      "(function(){return document.querySelector(${quoteJs(waitForSelector)}) ? document.documentElement.outerHTML : null;})()"
    }
    webView.evaluateJavascript(script) { raw ->
      val html = decodeJavascriptString(raw)
      if (html.isNotEmpty()) {
        succeed(promise, container, webView.url ?: "", html)
      } else {
        handler.postDelayed(
          {
            pollForDocument(
              webView,
              waitForSelector,
              timeoutMs,
              promise,
              container,
              attempt + 1,
            )
          },
          100L,
        )
      }
    }
  }

  private fun succeed(
    promise: Promise,
    container: FrameLayout,
    url: String,
    html: String,
  ) {
    // 把站点实际落下的 Cookie 回传 JS，用于下次直接走 fetch。
    val cookie = try {
      CookieManager.getInstance().getCookie(url) ?: ""
    } catch (error: Exception) {
      ""
    }
    cleanup(container)
    promise.resolve(
      com.facebook.react.bridge.Arguments.createMap().apply {
        putString("url", url)
        putString("body", html)
        putString("cookie", cookie)
      },
    )
  }

  private fun fail(
    promise: Promise,
    container: FrameLayout,
    code: String,
    message: String,
  ) {
    cleanup(container)
    promise.reject(code, message)
  }

  private fun cleanup(container: FrameLayout) {
    if (!active) {
      return
    }
    active = false
    handler.removeCallbacksAndMessages(null)
    val webView = activeWebView
    activeWebView = null
    // 先从窗口上摘下来再销毁：仍在 window 上时 destroy() 会让 Chromium
    // 吐 "destroy() called while WebView is still attached"，并把 WebView 池
    // 弄成不可用，后续渲染会一直不返回（阅读器卡在「正在加载章节图片」）。
    (container.parent as? ViewGroup)?.removeView(container)
    webView?.apply {
      stopLoading()
      webViewClient = WebViewClient()
      destroy()
    }
  }

  private var sessionDialog: Dialog? = null
  private var sessionRoot: ViewGroup? = null
  private var sessionWebView: WebView? = null
  private var sessionPromise: Promise? = null

  /**
   * 打开一个可见的站内浏览会话，供用户登录或过风控，关闭时回传该站 Cookie。
   *
   * 用全屏 Dialog 而不是直接 addContentView：系统返回键会自动取消 Dialog，
   * 能保证收尾一定发生，不会留一个看不见的 WebView 在后台。
   */
  @ReactMethod
  fun openSession(url: String, cookie: String?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "no current activity")
      return
    }
    UiThreadUtil.runOnUiThread {
      if (sessionDialog != null) {
        promise.reject("busy", "a site session is already open")
        return@runOnUiThread
      }
      if (!cookie.isNullOrEmpty()) {
        val manager = CookieManager.getInstance()
        manager.setAcceptCookie(true)
        manager.setCookie(url, cookie)
        manager.flush()
      }

      val root = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(Color.BLACK)
        // 无标题栏主题会画到状态栏下，这里让出状态栏高度，
        // 否则「完成」按钮会被时间/信号遮住而点不到。
        val statusBarId =
          resources.getIdentifier("status_bar_height", "dimen", "android")
        val statusBarHeight =
          if (statusBarId > 0) resources.getDimensionPixelSize(statusBarId) else 0
        setPadding(0, statusBarHeight, 0, 0)
      }
      val bar = LinearLayout(activity).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(28, 28, 28, 28)
      }
      val title = TextView(activity).apply {
        text = "站点会话"
        setTextColor(Color.WHITE)
        textSize = 16f
      }
      val done = Button(activity).apply { text = "完成" }
      bar.addView(
        title,
        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
      )
      bar.addView(done)
      root.addView(
        bar,
        LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
        ),
      )

      val webView = WebView(activity).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.loadsImagesAutomatically = true
        settings.userAgentString = browserUserAgent
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
      }
      root.addView(
        webView,
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f),
      )

      val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar)
      dialog.setContentView(root)
      dialog.setOnCancelListener { finishSession(url) }
      dialog.window?.setLayout(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      )

      sessionDialog = dialog
      sessionRoot = root
      sessionWebView = webView
      sessionPromise = promise
      done.setOnClickListener { finishSession(url) }

      webView.loadUrl(
        url,
        mapOf("Accept-Language" to "zh-CN,zh;q=0.9,en;q=0.8"),
      )
      dialog.show()
    }
  }

  private fun finishSession(url: String) {
    val promise = sessionPromise ?: return
    sessionPromise = null

    val manager = CookieManager.getInstance()
    val cookies = manager.getCookie(url).orEmpty()
    manager.flush()

    val dialog = sessionDialog
    sessionDialog = null
    dialog?.setOnCancelListener(null)
    // 必须先关窗口再销毁：WebView 仍挂在 window 上时 destroy() 会让
    // Chromium 留下 "destroy() called while WebView is still attached"，
    // 后续阅读器的渲染会莫名卡住。
    dialog?.dismiss()

    val root = sessionRoot
    sessionRoot = null
    val webView = sessionWebView
    sessionWebView = null
    if (webView != null && root != null) {
      root.removeView(webView)
    }
    webView?.apply {
      stopLoading()
      webViewClient = WebViewClient()
      destroy()
    }

    promise.resolve(cookies)
  }

  /**
   * 带请求头下载图片到缓存目录，返回 file:// URI。
   *
   * 为什么不用 `<Image source={{uri, headers}}>`：新架构（Fabric）下这条
   * 路径实测不会把 headers 发出去，需要 Referer/UA/Cookie 的图床一律 403。
   * 这里用 HttpURLConnection 自己下载，请求头完全可控，也不占 base64 内存。
   */
  @ReactMethod
  fun downloadImage(url: String, headers: ReadableMap?, promise: Promise) {
    Thread {
      try {
        val directory = File(reactApplicationContext.cacheDir, "images").apply { mkdirs() }
        val key = MessageDigest.getInstance("SHA-1")
          .digest((url + headerSignature(headers)).toByteArray())
          .joinToString("") { "%02x".format(it) }
        val file = File(directory, key)
        if (file.exists() && file.length() > 0L) {
          promise.resolve(Uri.fromFile(file).toString())
          return@Thread
        }

        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 20_000
        connection.readTimeout = 20_000
        connection.instanceFollowRedirects = true
        connection.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
        connection.setRequestProperty("Accept-Encoding", "identity")
        headers?.let { map ->
          val iterator = map.keySetIterator()
          while (iterator.hasNextKey()) {
            val name = iterator.nextKey()
            val value = map.getString(name)
            if (name.isNotEmpty() && !value.isNullOrEmpty()) {
              connection.setRequestProperty(name, value)
            }
          }
        }
        connection.connect()
        val code = connection.responseCode
        if (code !in 200..299) {
          connection.disconnect()
          promise.reject("http_$code", "HTTP $code for $url")
          return@Thread
        }
        val temporary = File(directory, "$key.tmp")
        connection.inputStream.use { input ->
          temporary.outputStream().use { output -> input.copyTo(output) }
        }
        connection.disconnect()
        if (!temporary.renameTo(file)) {
          temporary.delete()
          promise.reject("cache_write_failed", "cannot write $url")
          return@Thread
        }
        promise.resolve(Uri.fromFile(file).toString())
      } catch (error: Exception) {
        promise.reject("download_failed", error.message ?: error.toString(), error)
      }
    }.start()
  }

  /** 把请求头拼成稳定字符串，作为缓存 key 的一部分。 */
  private fun headerSignature(headers: ReadableMap?): String {
    if (headers == null) {
      return ""
    }
    val names = mutableListOf<String>()
    val iterator = headers.keySetIterator()
    while (iterator.hasNextKey()) {
      names.add(iterator.nextKey())
    }
    return names.sorted().joinToString("&") { "$it=${headers.getString(it).orEmpty()}" }
  }

  /** 图片缓存当前占用字节数，用于设置页展示。 */
  @ReactMethod
  fun getImageCacheSize(promise: Promise) {
    Thread {
      try {
        val directory = File(reactApplicationContext.cacheDir, "images")
        val size = directory.listFiles()?.sumOf { it.length() } ?: 0L
        promise.resolve(size.toDouble())
      } catch (error: Exception) {
        promise.reject("cache_failed", error.message ?: error.toString(), error)
      }
    }.start()
  }

  /** 清空图片缓存，返回释放的字节数。 */
  @ReactMethod
  fun clearImageCache(promise: Promise) {
    Thread {
      try {
        val directory = File(reactApplicationContext.cacheDir, "images")
        var freed = 0L
        directory.listFiles()?.forEach { file ->
          freed += file.length()
          file.delete()
        }
        promise.resolve(freed.toDouble())
      } catch (error: Exception) {
        promise.reject("cache_failed", error.message ?: error.toString(), error)
      }
    }.start()
  }

  private fun decodeJavascriptString(raw: String?): String {
    if (raw == null || raw == "null" || raw == "\"\"") {
      return ""
    }
    return try {
      when (val value = JSONTokener(raw).nextValue()) {
        is String -> value
        else -> ""
      }
    } catch (_: Exception) {
      ""
    }
  }

  private fun quoteJs(value: String): String {
    return JSONObject.quote(value)
  }
}
