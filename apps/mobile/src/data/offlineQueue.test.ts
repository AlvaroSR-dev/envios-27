import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfflineQueue, PermanentError, pendingStatusFor, type KeyValueStore, type Mutation } from './offlineQueue.ts';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      data.set(k, v);
    },
  };
}

const status = (shipmentId: string, to: 'sent' | 'pending', expected: 'sent' | 'pending'): Mutation => ({
  kind: 'setStatus',
  shipmentId,
  workspaceId: 'ws',
  to,
  expected,
});

test('sin red: conserva la mutación y la reintenta con la MISMA clave idempotente', async () => {
  const store = memoryStore();
  const keys: string[] = [];
  let online = false;
  const q = new OfflineQueue(store, async (_m, key) => {
    keys.push(key);
    if (!online) throw new TypeError('Network request failed');
  });
  await q.enqueue('k1', status('s1', 'sent', 'pending'));
  await q.flush();
  assert.equal(q.snapshot().length, 1);
  assert.equal(q.snapshot()[0].state, 'queued');
  assert.equal(pendingStatusFor(q.snapshot(), 's1'), 'sent');

  online = true;
  await q.flush();
  assert.equal(q.snapshot().length, 0);
  assert.deepEqual(keys, ['k1', 'k1']);
});

test('enqueue con la misma clave no duplica', async () => {
  const q = new OfflineQueue(memoryStore(), async () => {
    throw new TypeError('offline');
  });
  await q.enqueue('k1', status('s1', 'sent', 'pending'));
  await q.enqueue('k1', status('s1', 'sent', 'pending'));
  assert.equal(q.snapshot().length, 1);
});

test('deshacer antes de sincronizar reemplaza el cambio de estado anterior', async () => {
  const q = new OfflineQueue(memoryStore(), async () => {
    throw new TypeError('offline');
  });
  await q.enqueue('k1', status('s1', 'sent', 'pending'));
  await q.enqueue('k2', status('s1', 'pending', 'sent'));
  assert.equal(q.snapshot().length, 1);
  assert.equal(pendingStatusFor(q.snapshot(), 's1'), 'pending');
});

test('error permanente (conflicto/permiso) se marca fallido y no bloquea la cola', async () => {
  const done: string[] = [];
  const q = new OfflineQueue(memoryStore(), async (m) => {
    if (m.kind === 'setStatus' && m.shipmentId === 'bad') throw new PermanentError('40001', 'conflicto');
    if (m.kind === 'setStatus') done.push(m.shipmentId);
  });
  await q.enqueue('a', status('bad', 'sent', 'pending'));
  await q.enqueue('b', status('ok', 'sent', 'pending'));
  await q.flush();
  assert.deepEqual(done, ['ok']);
  const [failed] = q.snapshot();
  assert.equal(failed.state, 'failed');
  assert.equal(failed.lastError, 'conflicto');
  assert.equal(pendingStatusFor(q.snapshot(), 'bad'), null, 'un cambio fallido no se muestra como aplicado');
});

test('persiste entre reinicios', async () => {
  const store = memoryStore();
  const q1 = new OfflineQueue(store, async () => {
    throw new TypeError('offline');
  });
  await q1.enqueue('k1', status('s1', 'sent', 'pending'));
  const q2 = new OfflineQueue(store, async () => undefined);
  await q2.load();
  assert.equal(q2.snapshot().length, 1);
  await q2.flush();
  assert.equal(q2.snapshot().length, 0);
});

test('orden FIFO: el alta se procesa antes que su cambio de estado', async () => {
  const order: string[] = [];
  const q = new OfflineQueue(memoryStore(), async (m) => {
    order.push(m.kind);
  });
  await q.enqueue('c', {
    kind: 'createShipment',
    shipmentId: 's1',
    workspaceId: 'ws',
    draft: {
      salesAccountId: 'a',
      carrierId: null,
      carrierLabel: 'Correos',
      productId: null,
      productTitle: 'X',
      codeType: 'qr',
      dueAt: null,
      notes: null,
    },
    label: { uri: 'file:///x', name: 'x.png', mimeType: 'image/png', size: 1, sha256: 'a'.repeat(64) },
    productPhotoKey: null,
  });
  await q.enqueue('s', status('s1', 'sent', 'pending'));
  await q.flush();
  assert.deepEqual(order, ['createShipment', 'setStatus']);
});
