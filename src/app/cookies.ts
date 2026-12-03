/**
 * Cookie 合并。
 *
 * 站内会话拿到的是 CookieManager 里该域名当前的 Cookie，可能比用户原先
 * 粘贴的少（只覆盖根路径那部分）。直接替换会把登录态之外的东西弄丢，
 * 所以按名字合并：后来的同名 Cookie 覆盖旧的，其余保留。
 */
export function mergeCookies(existing: string | undefined, fresh: string): string {
  const pairs = new Map<string, string>();

  const collect = (raw: string): void => {
    for (const part of raw.split(';')) {
      const item = part.trim();
      if (!item) {
        continue;
      }
      const eq = item.indexOf('=');
      if (eq <= 0) {
        continue;
      }
      pairs.set(item.slice(0, eq), item);
    }
  };

  if (existing) {
    collect(existing);
  }
  collect(fresh);

  return [...pairs.values()].join('; ');
}
