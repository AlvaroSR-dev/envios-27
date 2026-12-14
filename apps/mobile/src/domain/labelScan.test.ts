// Textos sintéticos con el formato de las capturas de Vinted (sin datos reales).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestProductMatch, parseLabelText } from './labelScan.ts';

const NOW = new Date('2026-12-01T10:00:00');

test('InPost: transportista, título en dos líneas, QR y validez', () => {
  const r = parseLabelText(
    [
      '15:04', 'Etiqueta digital', '#@!* %%', 'Empresa de paquetería', 'InPost Punto Pack | Locker', 'Pedido',
      'Camiseta de algodón azul talla', 'M manga corta', 'Destinatario', 'NOMBRE FICTICIO', 'Entrega estimada', '3 - 6 días laborables',
      'Validez del código', 'diciembre 10',
    ],
    NOW,
  );
  assert.equal(r.carrier, 'InPost');
  assert.equal(r.title, 'Camiseta de algodón azul talla M manga corta');
  assert.equal(r.codeType, 'qr');
  assert.equal(new Date(r.dueAt!).getDate(), 10);
  assert.equal(new Date(r.dueAt!).getMonth(), 11);
});

test('Vinted Go en modo oscuro (bloques con saltos de línea y basura del icono)', () => {
  const r = parseLabelText(['Etiqueta digital\n¿No se puede escanear? Utiliza este código:\n000000000000', 'Empresa de paquetería\nVinted Go  V', 'Pedido\nLibro de cocina tapa dura |', 'Destinatario  Nombre Ficticio']);
  assert.equal(r.carrier, 'Vinted Go');
  assert.equal(r.title, 'Libro de cocina tapa dura');
  assert.equal(r.codeType, 'qr');
  assert.equal(r.dueAt, null);
});

test('Correos: código de barras y título sin cabecera de transportista legible', () => {
  const r = parseLabelText(['Escanear etiqueta digital', 'Empresa de paqueteria', 'Correos Domicilio', 'Pedido', 'Zapatillas deportivas 42', 'Destinatario']);
  assert.equal(r.carrier, 'Correos');
  assert.equal(r.title, 'Zapatillas deportivas 42');
  assert.equal(r.codeType, 'barcode');
});

test('ruido de la miniatura al final de línea se descarta; las tallas se conservan', () => {
  assert.equal(parseLabelText(['Pedido', 'Bolso de piel con asa E', 'marrón vintage', 'Destinatario']).title, 'Bolso de piel con asa marrón vintage');
  assert.equal(parseLabelText(['Pedido', 'Camiseta básica talla M', 'Destinatario']).title, 'Camiseta básica talla M');
  assert.equal(parseLabelText(['Pedido', 'Pantalón chino 42 »', 'Destinatario']).title, 'Pantalón chino 42');
});

test('sin formato reconocible no inventa datos; el destinatario nunca forma parte del título', () => {
  const r = parseLabelText(['hola', 'mundo']);
  assert.deepEqual(r, { carrier: null, title: null, codeType: 'unknown', dueAt: null });
  const r2 = parseLabelText(['Pedido', 'Destinatario', 'Nombre Ficticio']);
  assert.equal(r2.title, null);
});

test('validez en enero vista en diciembre → año siguiente', () => {
  const r = parseLabelText(['Validez del código', 'enero 5'], NOW);
  assert.equal(new Date(r.dueAt!).getFullYear(), 2027);
});

test('coincidencia con el catálogo por palabras', () => {
  const products = [{ title: 'Camiseta algodón azul talla M manga corta' }, { title: 'Libro de cocina' }];
  assert.equal(bestProductMatch('Camiseta de algodón azul talla M manga corta', products), products[0]);
  assert.equal(bestProductMatch('Pantalón vaquero', products), null);
  assert.equal(bestProductMatch(null, products), null);
});
