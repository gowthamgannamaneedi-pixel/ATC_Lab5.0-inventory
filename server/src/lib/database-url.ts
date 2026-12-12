/**
 * Supabase hands out addresses without TLS settings. This adds them, so the address can be pasted as it is.
 * An address that already sets sslmode, or points anywhere else, is left alone.
 */
export function databaseUrl(raw: string, client: 'app' | 'migrations') {
  const url = raw.trim();
  if (!/@[^/]*\.supabase\.(com|co)[:/]/.test(url) || /[?&]sslmode=/.test(url)) return url;
  // node-postgres needs uselibpqcompat, or "require" also demands a certificate it cannot check.
  return `${url}${url.includes('?') ? '&' : '?'}${client === 'app' ? 'uselibpqcompat=true&' : ''}sslmode=require`;
}
