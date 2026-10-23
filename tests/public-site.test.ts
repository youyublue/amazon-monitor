import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { publicSite } from '../server/public-site.ts';

test('the public site serves only its own files: no monitor pages, APIs, hidden files or paths outside it', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'public-site-'));
  const dir = path.join(root, 'site'); mkdirSync(dir);
  writeFileSync(path.join(dir, 'index.html'), '<h1>Robot Vacuum Guide</h1>'); writeFileSync(path.join(dir, '.env'), 'secret');
  writeFileSync(path.join(root, 'monitor.sqlite'), 'private');
  const server = publicSite(dir).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200); assert.match(await home.text(), /Robot Vacuum Guide/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    for (const p of ['/api/dashboard', '/login', '/.env', '/../monitor.sqlite', '/%2e%2e/monitor.sqlite']) assert.equal((await fetch(base + p)).status, 404, p);
    assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 404);
  } finally { server.close(); rmSync(root, { recursive: true, force: true }); }
});
