import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessConfig, allowedRequestOrigin, basicAuthorized, privateIPv4 } from '../server/access.ts';

test('LAN mode requires a private Wi-Fi IPv4 address and accepts the configured fixed password', () => {
  assert.deepEqual(accessConfig({}), { host: '127.0.0.1', password: null, names: [] });
  for (const host of ['192.168.5.115', '10.0.0.7', '172.20.0.8']) assert.equal(privateIPv4(host), true);
  for (const host of ['127.0.0.1', '8.8.8.8', '172.32.0.1', 'localhost', '::1']) assert.equal(privateIPv4(host), false);
  assert.throws(() => accessConfig({ MONITOR_LAN_HOST: '8.8.8.8', MONITOR_LAN_PASSWORD: 'ilife123' }));
  assert.throws(() => accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'short' }));
  assert.deepEqual(accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'ilife123' }), { host: '192.168.5.115', password: 'ilife123', names: [] });
});

test('LAN Basic auth accepts only admin and the matching password', () => {
  const encode = (value: string) => `Basic ${Buffer.from(value).toString('base64')}`;
  assert.equal(basicAuthorized(encode('admin:ilife123'), 'ilife123'), true);
  assert.equal(basicAuthorized(encode('monitor:ilife123'), 'ilife123'), false);
  assert.equal(basicAuthorized(encode('admin:wrong-password'), 'ilife123'), false);
  assert.equal(basicAuthorized(undefined, 'ilife123'), false);
});

test('LAN and loopback pages may use their own origin; cross-address writes stay blocked', () => {
  const lan = accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'ilife123' });
  const local = accessConfig({});
  assert.equal(allowedRequestOrigin(lan, '127.0.0.1:4317', 'http://127.0.0.1:4317', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(lan, '192.168.5.115:4317', 'http://192.168.5.115:4317', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'localhost:4317', 'http://localhost:4317', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(lan, '127.0.0.1:4317', 'http://192.168.5.115:4317', 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(lan, '192.168.5.115:4317', 'http://127.0.0.1:4317', 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(lan, '127.0.0.1:4317', undefined, 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(lan, 'evil.example:4317', 'http://evil.example:4317', 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(local, '127.0.0.1:4317', undefined, 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(local, '127.0.0.1:4317', 'http://127.0.0.1:5173', 'POST', 4317), true);
});

test('LAN mode also accepts this Mac\'s own Bonjour name, and only that name', () => {
  const lan = accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'ilife123' }, 'YGP-MacBook-Air');
  assert.deepEqual(lan.names, ['ygp-macbook-air.local']);
  assert.equal(allowedRequestOrigin(lan, 'ygp-macbook-air.local:4317', undefined, 'GET', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'YGP-MacBook-Air.local:4317', undefined, 'GET', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'ygp-macbook-air.local:4317', 'http://ygp-macbook-air.local:4317', 'POST', 4317), true);
  assert.equal(allowedRequestOrigin(lan, 'ygp-macbook-air.local:4317', 'http://192.168.5.115:4317', 'POST', 4317), false);
  assert.equal(allowedRequestOrigin(lan, 'other-mac.local:4317', 'http://other-mac.local:4317', 'POST', 4317), false);
  // without LAN mode the server stays loopback-only
  assert.equal(allowedRequestOrigin(accessConfig({}, 'YGP-MacBook-Air'), 'ygp-macbook-air.local:4317', undefined, 'GET', 4317), false);
  // names that are not plain host labels are ignored
  assert.deepEqual(accessConfig({ MONITOR_LAN_HOST: '192.168.5.115', MONITOR_LAN_PASSWORD: 'ilife123' }, 'bad name.example').names, []);
});
