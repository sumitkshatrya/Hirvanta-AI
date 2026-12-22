import dns from 'node:dns';
import { execFile } from 'node:child_process';
import { isIP } from 'node:net';
import { promisify } from 'node:util';

// On Windows, Node can report only localhost even when Windows has a working
// DNS server. Use the active adapter settings only after a failed SRV lookup.
export async function prepareMongoDns(uri: string): Promise<void> {
  if (!uri.startsWith('mongodb+srv://')) return;
  const override = process.env.MONGO_DNS_SERVERS?.split(',').map(s => s.trim()).filter(Boolean);
  if (override?.length) {
    dns.setServers(override);
    return;
  }
  if (process.platform !== 'win32' || !dns.getServers().every(s => ['127.0.0.1', '::1'].includes(s))) return;
  const name = '_mongodb._tcp.' + new URL(uri).hostname;
  try {
    await dns.promises.resolveSrv(name);
    return;
  } catch (err: any) {
    if (!['ECONNREFUSED', 'ETIMEOUT'].includes(err.code)) return;
  }
  try {
    const { stdout } = await promisify(execFile)('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-DnsClientServerAddress -AddressFamily IPv4 | Select-Object -ExpandProperty ServerAddresses -Unique',
    ], { windowsHide: true, timeout: 8000 });
    const servers = stdout.split(/\s+/).filter(s => isIP(s) && s !== '127.0.0.1');
    if (!servers.length) return;
    const resolver = new dns.promises.Resolver({ timeout: 3000, tries: 1 });
    resolver.setServers(servers);
    await resolver.resolveSrv(name);
    dns.setServers(servers);
  } catch {
    console.warn('Could not resolve MongoDB SRV records via Windows DNS. Check MONGO_DNS_SERVERS.');
  }
}
