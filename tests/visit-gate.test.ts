import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VisitGate } from '../server/visit-gate.ts';

test('product-image lookup waits until an active collection releases browser access', async () => {
  const gate = new VisitGate();
  const events: string[] = [];
  let release!: () => void;
  const blocker = new Promise<void>(resolve => { release = resolve; });
  const collection = gate.run(async () => { events.push('collection started'); await blocker; events.push('collection finished'); });
  const image = gate.run(async () => { events.push('image started'); });
  await Promise.resolve();
  assert.deepEqual(events, ['collection started']);
  release();
  await Promise.all([collection, image]);
  assert.deepEqual(events, ['collection started', 'collection finished', 'image started']);
});
