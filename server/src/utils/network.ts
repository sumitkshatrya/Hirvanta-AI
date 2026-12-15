import dns from 'dns/promises';
import net from 'net';

/**
 * Checks whether an IPv4 or IPv6 address is loopback, private, link-local, or cloud metadata.
 */
export function isRestrictedIp(ip: string): boolean {
  const cleanIp = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!net.isIP(cleanIp)) return false;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (cleanIp.startsWith('::ffff:')) {
    const v4 = cleanIp.slice(7);
    if (net.isIPv4(v4)) return isRestrictedIp(v4);
  }

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map((p) => parseInt(p, 10));
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    return false;
  }

  // IPv6 restricted ranges
  if (cleanIp === '::' || cleanIp === '::1') return true;
  if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true; // fc00::/7 ULA
  if (cleanIp.startsWith('fe8') || cleanIp.startsWith('fe9') || cleanIp.startsWith('fea') || cleanIp.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  return false;
}

/**
 * Validates that a hostname is not a restricted internal/metadata address (and optionally resolves DNS).
 */
export async function isRestrictedHost(
  hostname: string,
  options: { allowLoopbackInTest?: boolean; resolveDns?: boolean } = {}
): Promise<boolean> {
  const host = (hostname || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return true;

  const isLoopbackName =
    host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1';

  if (options.allowLoopbackInTest && process.env.NODE_ENV === 'test' && isLoopbackName) {
    return false;
  }

  if (
    isLoopbackName ||
    host === '0.0.0.0' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true;
  }

  if (net.isIP(host)) {
    return isRestrictedIp(host);
  }

  if (options.resolveDns) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (records.some((r) => isRestrictedIp(r.address))) {
        return true;
      }
    } catch {
      // Allow downstream HTTP client to handle DNS resolution failures normally
    }
  }

  return false;
}

/**
 * Validates that a URL is a safe external HTTP/HTTPS URL (blocks SSRF targets).
 */
export async function validateSafeExternalUrl(
  rawUrl: string,
  options: { allowLoopbackInTest?: boolean; resolveDns?: boolean } = {}
): Promise<{ safe: boolean; parsed?: URL; reason?: string }> {
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { safe: false, reason: 'Only HTTP/HTTPS URLs are permitted' };
    }
    if (await isRestrictedHost(parsed.hostname, options)) {
      return { safe: false, reason: `Restricted host blocked: ${parsed.hostname}` };
    }
    return { safe: true, parsed };
  } catch {
    return { safe: false, reason: 'Malformed URL' };
  }
}
