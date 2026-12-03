/**
 * 早期导入的规则缺 `jsNeeded*` 新标记的升级表。
 *
 * 分阶段 WebView 上线前，引擎把任意一个 `jsNeeded*` 当成「整站都要 WebView」，
 * 所以旧规则只写 `jsNeededDetail` 也能让图库走 WebView。改成按阶段判定后，
 * 这些旧规则会把图库退回普通 HTTP，拿到 JS 注入前的空壳页面。
 *
 * 这里按域名补齐缺失的阶段标记，规则原文与站点 id 都不动（id 是原文哈希，
 * 改写原文会让已保存的阅读进度和 Cookie 失联）。
 */
const REQUIRED_PHASE_FLAGS: Record<string, string[]> = {
  'mangacopy.com': ['jsNeededIndex', 'jsNeededDetail', 'jsNeededGallery'],
  'comicbz.com': ['jsNeededIndex', 'jsNeededDetail', 'jsNeededGallery'],
  'www.manhuagui.com': ['jsNeededDetail', 'jsNeededGallery'],
};

/** 补齐该域名所需的阶段标记；不认识的域名或已齐全时原样返回。 */
export function upgradePhaseFlags(
  domain: string | undefined,
  flags: string | undefined,
): string | undefined {
  const required = domain
    ? REQUIRED_PHASE_FLAGS[domain.trim().toLowerCase()]
    : undefined;
  if (!required) {
    return flags;
  }
  const current = (flags ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  const existing = new Set(current.map(item => item.toLowerCase()));
  const missing = required.filter(item => !existing.has(item.toLowerCase()));
  if (missing.length === 0) {
    return flags;
  }
  return [...current, ...missing].join(',');
}
