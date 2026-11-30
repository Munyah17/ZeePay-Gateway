/**
 * SSRF guard for merchant-supplied callback URLs (webhook endpoints).
 *
 * Webhook delivery is server-side, so a merchant registering an
 * internal address (cloud metadata, localhost, RFC1918, link-local)
 * could pivot ZeePay's infrastructure or exfiltrate payloads.
 *
 * This validates the URL *shape* — it cannot resolve DNS, so a
 * hostname that resolves to a private IP (DNS rebinding) is still
 * theoretically possible. Delivery should additionally pin/connect
 * to the validated address where the runtime allows.
 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'instance-data',
]);

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a > 255 || b > 255) return false;
  return (
    a === 0 || // "this" network
    a === 10 || // RFC1918
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // RFC1918
    (a === 192 && b === 168) || // RFC1918
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    a >= 224 // multicast + reserved
  );
}

function isPrivateIpv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === '::1' || h === '::') return true;
  if (h.startsWith('fe80') || h.startsWith('fc') || h.startsWith('fd')) return true; // link-local / ULA
  // IPv4-mapped IPv6 (::ffff:127.0.0.1)
  const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (mapped) return isPrivateIpv4(mapped[1]);
  return false;
}

/**
 * Returns true when the URL is a plain http(s) URL pointing at a
 * public host — safe to deliver webhooks to.
 */
export function isPublicWebhookUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password) return false;

  let host = url.hostname.toLowerCase();
  // URL keeps brackets on IPv6 literals
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) return false;
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    return false;
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) return false;
  return true;
}

/** Throws a 400-friendly Error when the URL fails validation. */
export function assertPublicWebhookUrl(raw: string): void {
  if (!isPublicWebhookUrl(raw)) {
    throw new Error('Webhook URL must be a public http(s) address');
  }
}
