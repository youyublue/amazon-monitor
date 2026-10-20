import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Public access goes through a Cloudflare Tunnel. People log in with this app's own accounts;
// optionally (team + aud set) Cloudflare Access must also have let the request through.
export interface PublicAccess { publicHost: string; team?: string; aud?: string }

export function publicAccessConfig(raw: unknown): PublicAccess | null {
  if (raw == null) return null;
  const value = raw as Partial<Record<keyof PublicAccess, unknown>>;
  const publicHost = typeof value.publicHost === 'string' ? value.publicHost.trim().toLowerCase() : '';
  const team = typeof value.team === 'string' ? value.team.trim().toLowerCase() : '';
  const aud = typeof value.aud === 'string' ? value.aud.trim() : '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(publicHost)) throw new Error('公网地址格式错误，例如 monitor.youyublue.top');
  if (!team && !aud) return { publicHost };
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team)) throw new Error('Cloudflare Access 团队域名格式错误，例如 youyublue.cloudflareaccess.com');
  if (!/^[a-f0-9]{64}$/.test(aud)) throw new Error('Cloudflare Access 应用的 AUD 标签格式错误（64 位十六进制）');
  return { publicHost, team, aud };
}

// data/cloudflare-access.json (not committed): { "publicHost": "...", "team": "...", "aud": "..." }
export function loadPublicAccess(dataDir: string): PublicAccess | null {
  const file = path.join(dataDir, 'cloudflare-access.json');
  return existsSync(file) ? publicAccessConfig(JSON.parse(readFileSync(file, 'utf8'))) : null;
}

type FetchKeys = (team: string) => Promise<JsonWebKey[]>;
const fetchKeys: FetchKeys = async team => {
  const response = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Cloudflare Access 公钥获取失败：HTTP ${response.status}`);
  return ((await response.json()) as { keys: JsonWebKey[] }).keys;
};
const keyCache = new Map<string, { keys: Map<string, KeyObject>; at: number }>();
async function keyFor(team: string, kid: string, load: FetchKeys, now: number) {
  let cached = keyCache.get(team);
  // Keys rotate; refetch hourly, or at once when a token names a key we have not seen.
  if (!cached || now - cached.at > 3600000 || !cached.keys.has(kid)) {
    const keys = new Map((await load(team)).filter(k => typeof k.kid === 'string').map(k => [k.kid as string, createPublicKey({ key: k, format: 'jwk' })]));
    cached = { keys, at: now }; keyCache.set(team, cached);
  }
  return cached.keys.get(kid) ?? null;
}

export async function verifyAccessJwt(token: string | undefined, config: Required<PublicAccess>, load: FetchKeys = fetchKeys, now = Date.now()): Promise<{ email: string } | null> {
  try {
    const parts = token?.split('.');
    if (!parts || parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const key = await keyFor(config.team, header.kid, load, now);
    if (!key || !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))) return null;
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(config.aud) || claims.iss !== `https://${config.team}`) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now || (typeof claims.nbf === 'number' && claims.nbf * 1000 > now + 60000)) return null;
    return { email: typeof claims.email === 'string' ? claims.email : '' };
  } catch { return null; }
}
