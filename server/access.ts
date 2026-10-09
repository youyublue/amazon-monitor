import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

export interface AccessConfig { host: string; password: string | null }

export function privateIPv4(host: string): boolean {
  if (isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function accessConfig(env: NodeJS.ProcessEnv): AccessConfig {
  if (!env.MONITOR_LAN_HOST) return { host: '127.0.0.1', password: null };
  if (!privateIPv4(env.MONITOR_LAN_HOST)) throw new Error('局域网地址必须是 Wi-Fi 的私有 IPv4 地址');
  if (!env.MONITOR_LAN_PASSWORD || env.MONITOR_LAN_PASSWORD.length < 8) throw new Error('局域网访问密码至少需要 8 位');
  return { host: env.MONITOR_LAN_HOST, password: env.MONITOR_LAN_PASSWORD };
}

export function allowedRequestOrigin(access: AccessConfig, hostHeader: string | undefined, origin: string | undefined, method: string, port: number): boolean {
  const host = hostHeader?.split(':')[0];
  const allowedHosts = access.password ? [access.host, '127.0.0.1', 'localhost'] : ['127.0.0.1', 'localhost'];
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
