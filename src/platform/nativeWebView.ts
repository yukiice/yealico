import { NativeModules } from 'react-native';

import type { WebViewRendererLike } from './webviewFetcher';
import { createSerializedRenderer } from './serializedRenderer';

interface NativeWebViewRenderer {
  render(
    url: string,
    waitForSelector: string | null,
    timeoutMs: number,
    userAgent: string | null,
    cookie: string | null,
  ): Promise<{ url: string; body: string; cookie?: string }>;
  renderHtml(
    html: string,
    baseUrl: string,
    waitForSelector: string | null,
    timeoutMs: number,
  ): Promise<{ url: string; body: string; cookie?: string }>;
  /** 打开可见的站内会话，关闭时回传该地址下的 Cookie。 */
  openSession?(url: string, cookie: string | null): Promise<string>;
}

function nativeRenderer(): NativeWebViewRenderer {
  const module = NativeModules.WebViewRenderer as
    | NativeWebViewRenderer
    | undefined;
  if (
    !module ||
    typeof module.render !== 'function' ||
    typeof module.renderHtml !== 'function'
  ) {
    throw new Error('Native WebViewRenderer module is not available');
  }
  return module;
}

/**
 * 打开站内浏览会话：用户在 WebView 里登录/过风控，关闭后取回 Cookie。
 *
 * 不返回页面 HTML，只关心 CookieManager 里落下的东西；已经有 Cookie 时
 * 会先写进去，所以重复打开是在原会话上继续，不会把登录态清掉。
 */
export async function openSiteSession(
  url: string,
  cookie?: string,
): Promise<string> {
  const module = NativeModules.WebViewRenderer as
    | NativeWebViewRenderer
    | undefined;
  if (!module || typeof module.openSession !== 'function') {
    throw new Error('当前运行环境不支持站内会话（需要 Android 原生模块）');
  }
  return module.openSession(url, cookie ?? null);
}

/**
 * Android 原生 WebView renderer 的 JS 包装。
 *
 * 原生模块负责把页面挂到 Activity、执行 JS、等待 DOM 标记并返回 outerHTML；
 * 这里是产品路径，Node 测试不会加载。
 *
 * 整个进程共享一个串行 renderer：列表、详情、阅读器各自会创建 fetcher，
 * 如果每个 fetcher 各带一条队列，跨页面的渲染仍会撞上原生的 busy 保护。
 */
let sharedRenderer: WebViewRendererLike | undefined;

export function createNativeWebViewRenderer(): WebViewRendererLike {
  if (sharedRenderer) {
    return sharedRenderer;
  }
  const module = nativeRenderer();
  sharedRenderer = createSerializedRenderer({
    render(url, options = {}) {
      return module.render(
        url,
        options.waitForSelector ?? null,
        options.timeoutMs ?? 15_000,
        options.userAgent ?? null,
        options.cookie ?? null,
      );
    },
    renderHtml(html, baseUrl, options = {}) {
      return module.renderHtml(
        html,
        baseUrl,
        options.waitForSelector ?? null,
        options.timeoutMs ?? 15_000,
      );
    },
  });
  return sharedRenderer;
}
