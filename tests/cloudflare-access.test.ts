import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { allowedRequestOrigin, accessConfig } from '../server/access.ts';
import { publicAccessConfig, verifyAccessJwt } from '../server/cloudflare-access.ts';

const team = 'youyublue.cloudflareaccess.com'; const aud = 'a'.repeat(64);
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
function token(payload: Record<string, unknown>, kid = 'k1', key = privateKey) {
  const head = `${b64({ alg: 'RS256', kid, typ: 'JWT' })}.${b64(payload)}`;
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`;
}
const now = Date.parse('2026-10-20T04:00:00Z');
const good = { aud: [aud], iss: `https://${team}`, exp: now / 1000 + 600, iat: now / 1000 - 10, email: 'boss@example.com' };
const config = { publicHost: 'monitor.youyublue.top', team, aud };
const keys = async () => [jwk];

test('a Cloudflare Access login token is accepted only when signed, for this app, and not expired', async () => {
  assert.equal((await verifyAccessJwt(token(good), config, keys, now))?.email, 'boss@example.com');
  assert.equal(await verifyAccessJwt(token({ ...good, aud: ['other'] }), config, keys, now), null);
  assert.equal(await verifyAccessJwt(token({ ...good, iss: 'https://evil.cloudflareaccess.com' }), config, keys, now), null);
  assert.equal(await verifyAccessJwt(token({ ...good, exp: now / 1000 - 1 }), config, keys, now), null);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.equal(await verifyAccessJwt(token(good, 'k1', other), config, keys, now), null);
  assert.equal(await verifyAccessJwt(token(good, 'missing'), config, keys, now), null);
  assert.equal(await verifyAccessJwt('not-a-token', config, keys, now), null);
  assert.equal(await verifyAccessJwt(undefined, config, keys, now), null);
});

test('the public address is accepted as a host, with its https origin for writes', () => {
  const lan = { ...accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'ilife123' }), publicHost: 'monitor.youyublue.top' };
  assert.equal(allowedRequestOrigin(lan, 'monitor.youyublue.top', undefined, 'GET', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'monitor.youyublue.top', 'https://monitor.youyublue.top', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'monitor.youyublue.top', 'http://192.168.5.115:4317', 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(lan, 'monitor.youyublue.top', undefined, 'POST', 4317), false);
  const local = { ...accessConfig({}), publicHost: 'monitor.youyublue.top' };
  assert.equal(allowedRequestOrigin(local, 'monitor.youyublue.top', 'https://monitor.youyublue.top', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(accessConfig({}), 'monitor.youyublue.top', undefined, 'GET', 4317), false);
});

test('the public access settings must be complete, or the public address stays closed', () => {
  assert.equal(publicAccessConfig(null), null);
  assert.deepEqual(publicAccessConfig({ publicHost: 'Monitor.YouyuBlue.top', team: 'youyublue.cloudflareaccess.com', aud }), { publicHost: 'monitor.youyublue.top', team, aud });
  assert.deepEqual(publicAccessConfig({ publicHost: 'monitor.youyublue.top' }), { publicHost: 'monitor.youyublue.top' });
  assert.throws(() => publicAccessConfig({ publicHost: 'monitor.youyublue.top', team: '', aud }));
  assert.throws(() => publicAccessConfig({ publicHost: 'monitor.youyublue.top', team: 'evil.example.com', aud }));
  assert.throws(() => publicAccessConfig({ publicHost: 'http://monitor.youyublue.top', team, aud }));
});
