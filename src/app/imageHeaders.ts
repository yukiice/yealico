import type { RuleDocument } from '../engine';

export const IMAGE_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/126.0.0.0 Safari/537.36';

/**
 * 图片请求头：沿用规则头，缺 Referer / UA / Accept 时补浏览器默认值。
 *
 * 图床普遍按 Referer 和 UA 防盗链；漫画柜站点对缺 UA 的请求直接 403，
 * 部分图床还按会话校验 Cookie。规则显式给出的头优先，这里只补缺。
 */
export function imageHeaders(
  rule: RuleDocument,
  domain: string,
  baseUrl?: string,
  cookie?: string,
): Record<string, string> {
  const headers: Record<string, string> = { ...(rule.headers ?? {}) };
  const hasHeader = (name: string): boolean =>
    Object.keys(headers).some(key => key.toLowerCase() === name);
  if (!hasHeader('referer')) {
    // 图床常校验章节页 Referer，而不只是域名根路径。
    // 浏览器发 Referer 时会去掉 fragment，这里同样剥掉，否则严格比对的图床会 403。
    const stripped = baseUrl ? baseUrl.split('#')[0] : '';
    const referer = /^https?:/i.test(stripped)
      ? stripped
      : domain
        ? `https://${domain}/`
        : '';
    if (referer) {
      headers.Referer = referer;
    }
  }
  if (!hasHeader('user-agent')) {
    headers['User-Agent'] = IMAGE_USER_AGENT;
  }
  if (!hasHeader('accept')) {
    headers.Accept = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';
  }
  // 部分图床按会话校验（不只是 Referer），站点级 Cookie 必须一起带上。
  if (cookie && !hasHeader('cookie')) {
    headers.Cookie = cookie;
  }
  return headers;
}
