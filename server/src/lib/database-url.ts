/** Symbols such as @ or # in a password break an address, so they are escaped unless someone already did. */
const escapePassword = (url: string) =>
  url.replace(/^(postgres(?:ql)?:\/\/[^:/@]+:)(.*)(@[^@]+)$/, (_, user: string, password: string, rest: string) =>
    user + (/%[0-9a-f]{2}/i.test(password) ? password : encodeURIComponent(password)) + rest);

/**
 * Supabase hands out addresses without TLS settings. This adds them, so the address can be pasted as it is.
 * An address that points anywhere else is left alone.
 */
export function databaseUrl(raw: string, client: 'app' | 'migrations') {
  if (!/@[^/@]*\.supabase\.(com|co)[:/]/.test(raw)) return raw.trim();
  const url = escapePassword(raw.trim());
  if (/[?&]sslmode=/.test(url)) return url;
  // node-postgres needs uselibpqcompat, or "require" also demands a certificate it cannot check.
  return `${url}${url.includes('?') ? '&' : '?'}${client === 'app' ? 'uselibpqcompat=true&' : ''}sslmode=require`;
}
