import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  filterShipments,
  findDuplicates,
  labelObjectKey,
  MAX_FILE_BYTES,
  permissions,
  relativeTime,
  safeFileName,
  sniffMime,
  validateLabelFile,
} from './rules.ts';
import { parseDueDate, shipmentDraftSchema } from './validation.ts';
import type { Shipment } from './types.ts';

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const PDF = new TextEncoder().encode('%PDF-1.7 ....');
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0]);

test('sniffMime detecta tipos reales por contenido', () => {
  assert.equal(sniffMime(JPEG), 'image/jpeg');
  assert.equal(sniffMime(PNG), 'image/png');
  assert.equal(sniffMime(PDF), 'application/pdf');
  assert.equal(sniffMime(HEIC), 'image/heic');
  assert.equal(sniffMime(new TextEncoder().encode('<html>')), null);
});

test('validateLabelFile: tamaño, tipo y extensión', () => {
  assert.deepEqual(validateLabelFile({ name: 'qr.jpeg', size: 1000, head: JPEG }), { ok: true, mime: 'image/jpeg' });
  assert.deepEqual(validateLabelFile({ name: 'etiqueta.pdf', size: 1000, head: PDF }), { ok: true, mime: 'application/pdf' });
  assert.deepEqual(validateLabelFile({ name: 'sin-extension', size: 10, head: PNG }), { ok: true, mime: 'image/png' });
  assert.equal(validateLabelFile({ name: 'a.jpg', size: MAX_FILE_BYTES + 1, head: JPEG }).ok, false);
  assert.deepEqual(validateLabelFile({ name: 'a.jpg', size: 0, head: JPEG }), { ok: false, reason: 'empty' });
  assert.deepEqual(validateLabelFile({ name: 'falso.pdf', size: 10, head: JPEG }), { ok: false, reason: 'extension_mismatch' });
  assert.deepEqual(validateLabelFile({ name: 'x.exe', size: 10, head: bytes(0x4d, 0x5a) }), { ok: false, reason: 'unsupported_type' });
});

test('claves de almacenamiento particionadas por espacio y deterministas', () => {
  const k = labelObjectKey('ws-1', 'sh-1', 'Captura de pantalla ñ.png');
  assert.ok(k.startsWith('ws-1/labels/sh-1/'));
  assert.equal(k, labelObjectKey('ws-1', 'sh-1', 'Captura de pantalla ñ.png'));
  assert.doesNotMatch(safeFileName('../../etc/passwd'), /\//);
});

test('permisos por rol', () => {
  assert.equal(permissions.canWrite('viewer'), false);
  assert.equal(permissions.canWrite('member'), true);
  assert.equal(permissions.canManageMembers('member'), false);
  assert.equal(permissions.canManageMembers('owner'), true);
  assert.equal(permissions.canDeleteShipments('member'), false);
  assert.equal(permissions.canChangeStatus(null), false);
});

test('transiciones de estado', () => {
  assert.ok(canTransition('pending', 'sent'));
  assert.ok(canTransition('sent', 'pending'));
  assert.ok(!canTransition('archived', 'sent'));
});

function ship(p: Partial<Shipment>): Shipment {
  return {
    id: 'id',
    workspaceId: 'ws',
    salesAccountId: 'acc1',
    productId: null,
    productTitleSnapshot: 'Producto',
    productPhotoSnapshotKey: null,
    carrierId: null,
    carrierLabelSnapshot: 'Correos',
    status: 'pending',
    labelObjectKey: 'ws/labels/id/a.png',
    labelMimeType: 'image/png',
    labelFileName: 'a.png',
    labelSha256: 'a'.repeat(64),
    detectedCodeType: 'unknown',
    dueAt: null,
    notes: null,
    version: 1,
    createdBy: 'u1',
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-01T10:00:00Z',
    sentAt: null,
    sentBy: null,
    deletedAt: null,
    ...p,
  };
}

test('filterShipments: estado, filtros, búsqueda sin acentos y orden', () => {
  const list = [
    ship({ id: '1', productTitleSnapshot: 'Camiseta azul', createdAt: '2026-01-02T00:00:00Z' }),
    ship({ id: '2', productTitleSnapshot: 'Pantalón vaquero', createdAt: '2026-01-01T00:00:00Z', carrierLabelSnapshot: 'InPost' }),
    ship({ id: '3', status: 'sent', sentAt: '2026-01-03T00:00:00Z' }),
    ship({ id: '4', deletedAt: '2026-01-03T00:00:00Z' }),
    ship({ id: '5', salesAccountId: 'acc2', createdBy: 'u2', createdAt: '2026-01-03T00:00:00Z' }),
  ];
  assert.deepEqual(filterShipments(list, { status: 'pending' }).map((s) => s.id), ['2', '1', '5']);
  assert.deepEqual(filterShipments(list, { status: 'pending', query: 'PANTALON' }).map((s) => s.id), ['2']);
  assert.deepEqual(filterShipments(list, { status: 'pending', carrierLabel: 'InPost' }).map((s) => s.id), ['2']);
  assert.deepEqual(filterShipments(list, { status: 'pending', salesAccountId: 'acc2' }).map((s) => s.id), ['5']);
  assert.deepEqual(filterShipments(list, { status: 'pending', createdBy: 'u2' }).map((s) => s.id), ['5']);
  assert.deepEqual(filterShipments(list, { status: 'sent' }).map((s) => s.id), ['3']);
});

test('duplicados por hash: avisa sin fusionar y excluye borrados', () => {
  const h = 'b'.repeat(64);
  const list = [ship({ id: '1', labelSha256: h }), ship({ id: '2', labelSha256: h, deletedAt: 'x' }), ship({ id: '3' })];
  assert.deepEqual(findDuplicates(list, h).map((s) => s.id), ['1']);
  assert.deepEqual(findDuplicates(list, h, '1'), []);
});

test('validación de borrador de envío', () => {
  const ok = shipmentDraftSchema.safeParse({
    salesAccountId: '7d6f9a52-0f1e-4b8e-9d55-0c8f0b0f2a11',
    carrierId: null,
    carrierLabel: 'Correos',
    productId: null,
    productTitle: '  Libro ',
    codeType: 'qr',
    dueAt: null,
    notes: null,
  });
  assert.ok(ok.success);
  assert.equal(ok.success && ok.data.productTitle, 'Libro');
  const bad = shipmentDraftSchema.safeParse({ salesAccountId: '', carrierId: null, carrierLabel: '', productId: null, productTitle: '', codeType: 'qr', dueAt: null, notes: null });
  assert.ok(!bad.success);
});

test('fecha límite y tiempo relativo', () => {
  assert.equal(parseDueDate(''), null);
  assert.equal(parseDueDate('2026-02-30'), 'invalid');
  assert.equal(parseDueDate('20/12/2026'), 'invalid');
  assert.equal(typeof parseDueDate('2026-12-20'), 'string');
  const now = new Date('2026-01-01T12:00:00Z');
  assert.equal(relativeTime('2026-01-01T11:40:00Z', now), 'hace 20 min');
  assert.equal(relativeTime('2026-01-01T11:59:50Z', now), 'ahora mismo');
});

test('nombres de usuario: normaliza, valida y genera correo interno', async () => {
  const { usernameError, usernameToEmail, isAdminUsername, normalizeUsername } = await import('./rules.ts');
  assert.equal(normalizeUsername('  Ana '), 'ana');
  assert.equal(usernameError('ana'), null);
  assert.equal(usernameError('ana.p_2-x'), null);
  assert.ok(usernameError('an'));
  assert.ok(usernameError('maría'));
  assert.ok(usernameError('ana prueba'));
  assert.ok(usernameError('a'.repeat(21)));
  assert.equal(usernameToEmail(' Ana '), 'ana@usuarios.envios-familia.invalid');
  assert.ok(isAdminUsername('ADMIN '));
  assert.ok(!isAdminUsername('admin2'));
});