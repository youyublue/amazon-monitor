import { isIP } from 'node:net';

// lan: also listening on the Wi-Fi address (people sign in with their accounts there).
// names: this Mac's own Bonjour name (e.g. ygp-macbook-air.local), accepted next to the LAN IP.
export interface AccessConfig { host: string; lan: boolean; names: string[]; publicHost?: string | null }

export function privateIPv4(host: string): boolean {
  if (isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function accessConfig(env: NodeJS.ProcessEnv, localHostName?: string): AccessConfig {
  if (!env.MONITOR_LAN_HOST) return { host: '127.0.0.1', lan: false, names: [] };
  if (!privateIPv4(env.MONITOR_LAN_HOST)) throw new Error('局域网地址必须是 Wi-Fi 的私有 IPv4 地址');
  const names = localHostName && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(localHostName) ? [`${localHostName.toLowerCase()}.local`] : [];
  return { host: env.MONITOR_LAN_HOST, lan: true, names };
}

export function allowedRequestOrigin(access: AccessConfig, hostHeader: string | undefined, origin: string | undefined, method: string, port: number): boolean {
  const host = hostHeader?.split(':')[0].toLowerCase();
  // The public address arrives through Cloudflare over https; its login is checked separately.
  if (access.publicHost && host === access.publicHost) {
    const own = `https://${access.publicHost}`;
    if (origin && origin !== own) return false;
    return ['GET', 'HEAD', 'OPTIONS'].includes(method) || origin === own;
  }
  const allowedHosts = access.lan ? [access.host, ...access.names, '127.0.0.1', 'localhost'] : ['127.0.0.1', 'localhost'];
  if (!host || !allowedHosts.includes(host)) return false;
  const allowedOrigins = allowedHosts.map(h => `http://${h}:${port}`);
  if (!access.lan) allowedOrigins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  if (origin && !allowedOrigins.includes(origin)) return false;
  return !(access.lan && !['GET', 'HEAD', 'OPTIONS'].includes(method) && origin !== `http://${host}:${port}`);
}

// The listener a request arrived on is this Mac's loopback (127.0.0.1), not the Wi-Fi address.
export const loopbackAddress = (address: string | undefined) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address || '');

// The address a sign-in is counted against. Cloudflare's CF-Connecting-IP is believed only for the public
// address arriving on loopback, where cloudflared on this Mac connects; on the Wi-Fi listener anyone could
// send that header (with the public Host) and change it every try to escape the per-address lockout.
export function loginClientIp(publicRequest: boolean, forwarded: string | string[] | undefined, localAddress: string | undefined, remoteAddress: string | undefined): string {
  return publicRequest && loopbackAddress(localAddress) && typeof forwarded === 'string' && forwarded ? forwarded : remoteAddress || '';
}
