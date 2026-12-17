// Match the full authority. Reject userinfo, lookalike suffixes and ambiguous separators.
export function isAllowedWebUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const host = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?#]|$)/i.exec(url)?.[1].toLowerCase();
  if (!host) return false;
  if (host === 'beian.miit.gov.cn' || host === 'meetpr.cn') return true;
  return host.endsWith('.meetpr.cn') &&
    host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}
