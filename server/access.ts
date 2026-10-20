import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

// names: this Mac's own Bonjour name (e.g. ygp-macbook-air.local), accepted next to the LAN IP.
export interface AccessConfig { host: string; password: string | null; names: string[]; publicHost?: string | null }

export function privateIPv4(host: string): boolean {
  if (isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function accessConfig(env: NodeJS.ProcessEnv, localHostName?: string): AccessConfig {
  if (!env.MONITOR_LAN_HOST) return { host: '127.0.0.1', password: null, names: [] };
  if (!privateIPv4(env.MONITOR_LAN_HOST)) throw new Error('局域网地址必须是 Wi-Fi 的私有 IPv4 地址');
  if (!env.MONITOR_LAN_PASSWORD || env.MONITOR_LAN_PASSWORD.length < 8) throw new Error('局域网访问密码至少需要 8 位');
  const names = localHostName && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(localHostName) ? [`${localHostName.toLowerCase()}.local`] : [];
  return { host: env.MONITOR_LAN_HOST, password: env.MONITOR_LAN_PASSWORD, names };
}

export function allowedRequestOrigin(access: AccessConfig, hostHeader: string | undefined, origin: string | undefined, method: string, port: number): boolean {
  const host = hostHeader?.split(':')[0].toLowerCase();
  // The public address arrives through Cloudflare over https; its login is checked separately.
  if (access.publicHost && host === access.publicHost) {
    const own = `https://${access.publicHost}`;
    if (origin && origin !== own) return false;
    return ['GET', 'HEAD', 'OPTIONS'].includes(method) || origin === own;
  }
  const allowedHosts = access.password ? [access.host, ...access.names, '127.0.0.1', 'localhost'] : ['127.0.0.1', 'localhost'];
  if (!host || !allowedHosts.includes(host)) return false;
  const allowedOrigins = allowedHosts.map(h => `http://${h}:${port}`);
  if (!access.password) allowedOrigins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  if (origin && !allowedOrigins.includes(origin)) return false;
  return !(access.password && !['GET', 'HEAD', 'OPTIONS'].includes(method) && origin !== `http://${host}:${port}`);
}

export function basicAuthorized(header: string | undefined, password: string): boolean {
  if (!header?.startsWith('Basic ')) return false;
  const received = createHash('sha256').update(Buffer.from(header.slice(6), 'base64')).digest();
  const expected = createHash('sha256').update(`admin:${password}`).digest();
  return timingSafeEqual(received, expected);
}
