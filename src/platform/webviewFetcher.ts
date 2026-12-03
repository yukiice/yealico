import type { RuleFetcher, RuleRequest, RuleResponse } from '../engine/load';

/**
 * 可执行 JS 的页面渲染器接口。
 *
 * Android 用原生 WebView 实现；Node 测试注入 fake renderer。
 */
export interface WebViewRendererLike {
  render(
    url: string,
    options?: {
      waitForSelector?: string;
      timeoutMs?: number;
      userAgent?: string;
      /** 渲染前写入 WebView CookieManager，用于 cf_clearance 和登录态。 */
      cookie?: string;
    },
  ): Promise<{ url: string; body: string; cookie?: string }>;
  renderHtml(
    html: string,
    baseUrl: string,
    options?: { waitForSelector?: string; timeoutMs?: number },
  ): Promise<{ url: string; body: string; cookie?: string }>;
}

export interface WebViewFetcherOptions {
  /** 渲染后把站点落下的 Cookie 回传，供调用方持久化。 */
  onCookies?: (cookie: string) => void;
  /** 站点级 Cookie：规则没写 Cookie 时用它。 */
  cookie?: string;
}

export function createWebViewRuleFetcher(
  renderer: WebViewRendererLike,
  options: WebViewFetcherOptions = {},
): RuleFetcher {
  return {
    webview: true,
    async fetch(request: RuleRequest): Promise<RuleResponse> {
      // WebView 需要等页面 JS 渲染完再匹配选择器；重页面（如 mangacopy
      // 详情页）在真机上可能超过默认 15s，这里给渲染阶段一个更高的下限。
      const timeoutMs = Math.max(request.timeoutMs ?? 0, 30_000);
      const userAgent =
        request.headers['User-Agent'] ?? request.headers['user-agent'];
      const cookie =
        request.headers.Cookie ?? request.headers.cookie ?? options.cookie;

      const rendered = await renderWithRetry(
        () =>
          renderer.render(request.url, {
            waitForSelector: request.waitForSelector,
            timeoutMs,
            ...(userAgent ? { userAgent } : {}),
            ...(cookie ? { cookie } : {}),
          }),
        request.url,
      );
      if (rendered.cookie && options.onCookies) {
        options.onCookies(rendered.cookie);
      }
      return {
        url: rendered.url,
        status: 200,
        body: unwrapJsonDocument(rendered.body),
      };
    },
  };
}

/** 首次失败后等这么久再重试：站点限流通常几秒内就缓解。 */
export const RENDER_RETRY_DELAY_MS = 3_000;

/** 只重试「可能自己会好」的错误：超时、忙、429/5xx。 */
export function isRetryableRenderError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (/timed out|busy/i.test(message)) {
    return true;
  }
  const status = message.match(/http_(\d{3})|HTTP (\d{3})/i);
  if (status) {
    const code = Number(status[1] ?? status[2]);
    return code === 429 || code >= 500;
  }
  return false;
}

/**
 * 拷贝漫画这类站点在短时间多次打开后会限流（详情页章节列表不再渲染）。
 * 一次重试能接住大部分偶发超时；仍失败则把原错误抛回去，由界面提示重试。
 */
async function renderWithRetry<T>(
  render: () => Promise<T>,
  url: string,
): Promise<T> {
  try {
    return await render();
  } catch (error) {
    if (!isRetryableRenderError(error)) {
      throw error;
    }
    await new Promise<void>(resolve => {
      setTimeout(resolve, RENDER_RETRY_DELAY_MS);
    });
    try {
      return await render();
    } catch (retryError) {
      const message =
        retryError instanceof Error ? retryError.message : String(retryError);
      throw new Error(`${message}: ${url}`);
    }
  }
}

/**
 * JSON API 被 WebView 包成 <pre> 显示时，outerHTML 不是原始 JSON。
 * 规则引擎需要原始文本才能按 JSONPath 解析，所以这里解包。
 */
function unwrapJsonDocument(body: string): string {
  const trimmed = body.trim();
  if (!trimmed.startsWith('<')) {
    return body;
  }
  const match = trimmed.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
  if (!match) {
    return body;
  }
  return match[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}
