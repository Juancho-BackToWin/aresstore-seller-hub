#!/usr/bin/env node
/* =========================================================================
   Recolector de dinero · servidor/supabase/functions/amz-finanzas/index.ts

   Por qué existe: el 3-dic-2026 se midió que la Finances API trae cada venta
   DOS veces (una con su fecha real, otra el día en que Amazon libera el
   dinero) y que la v0 fecha por liberación, no por transacción. Cualquiera de
   las dos cosas, sin vigilar, duplica ventas en la frontera del 24-nov con el
   informe de transacciones: un número creíble y falso.

   Esta suite EJECUTA el reparto de la función (quita los tipos con
   stripTypeScriptTypes y lo importa como módulo). Los dos primeros casos
   reproducen dos transacciones reales del 12-nov-2026, con los identificadores
   sustituidos por valores inventados.

   Aritmética a mano:
   F1 · Copia de liberación: RELEASED con DEFERRED_TRANSACTION_ID → fuera.
        Entran 1 DEFERRED_RELEASED + 1 DEFERRED + 1 RELEASED sin esa marca = 3.
   F2 · Venta real (FBA0103, ES): ProductCharges 14,99 · DST −0,10 · FBA
        −2,74 · Commission −3,63 → ingreso 14,99 · iva 0 · comisión −3,63 ·
        logística −2,74 · otros −0,10. Suma 8,52 = total de Amazon.
   F3 · Reembolso real (FBA0113, ES): DST +0,10 · Tax −2,43 · ProductCharges
        −11,56 · Commission +3,39 · RefundCommission −0,68 → ingreso −11,56 ·
        iva −2,43 · comisión +2,71 · otros +0,10. Suma −11,18 = total.
   F4 · Caja: Transfer y Adjustment «CrossAccountGroupDebtOffset» no se
        escriben; se cuentan (2).
   F5 · Tipo desconocido: no se escribe; se cuenta.
   F6 · Día de Madrid: 23-nov 23:30 UTC = 24-nov 00:30 en Madrid → 2026-11-24.
   F7 · Descuadre: total 10,00 con desgloses que suman 9,00 → otros +1,00 y
        descuadres = 1 (no se traga en silencio).
   F8 · Tarifa sin ítems «FBADisposal» −0,89 en Amazon.de → logística −0,89,
        país DE.
   F9 · Medianoche de Madrid: 24-nov → 2026-11-23T23:00Z (invierno, +1 h);
        1-jul → 2026-06-30T22:00Z (verano, +2 h).
   F10 · La referencia es estable: la misma transacción repartida dos veces
        da la misma ref_linea (repetir la carga no duplica).
   F11 · Ningún dato del pedido en la fila: ni el transactionId ni el ORDER_ID
        aparecen en claro.
   F12 · Reparto como el informe (medido el 3-dic contra 1-23 nov): envío
        cobrado 3,00 y promoción −1,00 → ingreso 10 + 3 − 1 = 12,00;
        ShippingChargeback −3,00 y FBAFees −1,50 → logística −4,50.
   F13 · «ServiceFee - Reversal» se reparte como tarifa (no se pierde en
        «desconocidos»).
   F14 · Publicidad con IVA desglosado: base −89,58 + IVA −18,81 → otros
        −108,39, iva 0 (igual que el informe).
   F15 · Apunte en amz_ingestas (8-dic): la clave es el último día ESCRITO,
        no el último del rango. Escritos 2026-12-05 y 2026-12-07, rango hasta
        el 2026-12-08 (sin documento) → «spapi/finanzas/2026-12-07». Ningún
        día escrito → null (la clave foránea admite null; un día sin
        documento no).
   F16 · El error del insert se comprueba: una base que devuelve error hace
        que apuntar() lance, con el mensaje de la base dentro.
   ========================================================================= */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { stripTypeScriptTypes } = require('node:module');
const FUENTE = path.resolve(__dirname, '../servidor/supabase/functions/amz-finanzas/index.ts');

let fails = 0;
const check = (label, cond, extra) => {
  if (!cond) fails++;
  console.log('  ' + (cond ? 'OK   ' : 'FALLO') + ' ' + label + (extra !== undefined ? '  → ' + extra : ''));
};
const eur = (v) => ({ currencyAmount: v, currencyCode: 'EUR' });
const bd = (t, v, hijos = []) => ({ breakdownType: t, breakdownAmount: eur(v), breakdowns: hijos });
const ids = (extra = []) => [{ relatedIdentifierName: 'ORDER_ID', relatedIdentifierValue: '999-0000000-0000001' }, ...extra];

(async () => {
  let src = stripTypeScriptTypes(fs.readFileSync(FUENTE, 'utf8'));
  src = src.replace(/^import .*$/m, 'const createClient = () => { throw new Error("sin base en la prueba"); };');
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-')), 'm.mjs');
  fs.writeFileSync(tmp, src);
  const M = await import(tmp);

  const venta = {
    transactionType: 'Shipment', transactionStatus: 'DEFERRED_RELEASED', transactionId: 'TX-VENTA',
    postedDate: '2026-11-12T21:37:39Z', marketplaceDetails: { marketplaceName: 'Amazon.es' }, totalAmount: eur(8.52),
    relatedIdentifiers: ids([{ relatedIdentifierName: 'RELEASE_TRANSACTION_ID', relatedIdentifierValue: 'R1' }]),
    items: [{ totalAmount: eur(8.52), contexts: [{ contextType: 'ProductContext', sku: 'FBA0103', quantityShipped: 1 }],
      breakdowns: [bd('DigitalServicesFee', -0.10), bd('ProductCharges', 14.99),
        bd('AmazonFees', -6.37, [bd('FBAPerUnitFulfillmentFee', -2.74), bd('Commission', -3.63)])] }],
  };
  const reembolso = {
    transactionType: 'Refund', transactionStatus: 'RELEASED', transactionId: 'TX-REEMB',
    postedDate: '2026-11-12T22:24:50Z', marketplaceDetails: { marketplaceName: 'Amazon.es' }, totalAmount: eur(-11.18),
    relatedIdentifiers: ids(),
    items: [{ totalAmount: eur(-11.18), contexts: [{ contextType: 'ProductContext', sku: 'FBA0113', quantityShipped: 1 }],
      breakdowns: [bd('DigitalServicesFee', 0.10), bd('Tax', -2.43), bd('ProductCharges', -11.56),
        bd('AmazonFees', 2.71, [bd('Commission', 3.39), bd('RefundCommission', -0.68)])] }],
  };
  const copia = { ...venta, transactionStatus: 'RELEASED', transactionId: 'TX-COPIA', postedDate: '2026-11-19T21:37:39Z',
    relatedIdentifiers: ids([{ relatedIdentifierName: 'DEFERRED_TRANSACTION_ID', relatedIdentifierValue: 'D1' }]) };
  const diferida = { ...venta, transactionStatus: 'DEFERRED', transactionId: 'TX-DIF', relatedIdentifiers: ids() };

  console.log('F1 · copia de liberación');
  const r1 = await M.repartir([venta, copia, diferida, reembolso]);
  check('entran 3 líneas, no 4', r1.filas.length === 3, r1.filas.length);
  check('una copia contada', r1.cuenta.copias === 1, r1.cuenta.copias);

  console.log('F2 · venta real');
  const v = r1.filas.find((f) => f.tipo === 'venta');
  check('ingreso 14,99', v.ingreso === 14.99, v.ingreso);
  check('iva 0', v.iva === 0, v.iva);
  check('comisión −3,63', v.comision === -3.63, v.comision);
  check('logística −2,74', v.logistica === -2.74, v.logistica);
  check('otros −0,10', v.otros === -0.1, v.otros);
  check('sku, país, unidades', v.sku === 'FBA0103' && v.pais === 'ES' && v.unidades === 1, [v.sku, v.pais, v.unidades].join(' '));

  console.log('F3 · reembolso real');
  const b = r1.filas.find((f) => f.tipo === 'reembolso');
  check('ingreso −11,56 · iva −2,43', b.ingreso === -11.56 && b.iva === -2.43, b.ingreso + ' · ' + b.iva);
  check('comisión +2,71 (3,39 − 0,68)', b.comision === 2.71, b.comision);
  check('otros +0,10 · logística 0', b.otros === 0.1 && b.logistica === 0, b.otros + ' · ' + b.logistica);
  check('sin descuadres', r1.cuenta.descuadres === 0, r1.cuenta.descuadres);

  console.log('F4/F5 · caja y desconocidos');
  const r4 = await M.repartir([
    { transactionType: 'Transfer', transactionStatus: 'RELEASED', transactionId: 'T', postedDate: '2026-11-27T21:52:00Z', totalAmount: eur(121.25) },
    { transactionType: 'Adjustment', description: 'CrossAccountGroupDebtOffset', transactionStatus: 'RELEASED', transactionId: 'A', postedDate: '2026-11-12T17:57:52Z', totalAmount: eur(-24.39) },
    { transactionType: 'NuevoTipoRaro', transactionStatus: 'RELEASED', transactionId: 'X', postedDate: '2026-11-12T17:57:52Z', totalAmount: eur(-1) },
  ]);
  check('ninguna línea escrita', r4.filas.length === 0, r4.filas.length);
  check('2 de caja', Object.values(r4.cuenta.caja).reduce((a, x) => a + x, 0) === 2, JSON.stringify(r4.cuenta.caja));
  check('1 desconocido', r4.cuenta.desconocidos.NuevoTipoRaro === 1, JSON.stringify(r4.cuenta.desconocidos));

  console.log('F6/F7/F8 · día, descuadre y tarifa sin ítems');
  const r6 = await M.repartir([
    { ...venta, transactionId: 'TX-NOCHE', postedDate: '2026-11-23T23:30:00Z',
      items: [{ totalAmount: eur(10), contexts: [{ sku: 'FBA0500', quantityShipped: 1 }], breakdowns: [bd('ProductCharges', 9)] }] },
    { transactionType: 'ServiceFee', description: 'FBADisposal', transactionStatus: 'RELEASED', transactionId: 'TX-DISP',
      postedDate: '2026-11-26T15:22:40Z', marketplaceDetails: { marketplaceName: 'Amazon.de' }, totalAmount: eur(-0.89), relatedIdentifiers: [] },
  ]);
  const noche = r6.filas.find((f) => f.sku === 'FBA0500');
  check('23-nov 23:30 UTC cae el 24-nov', noche.dia === '2026-11-24', noche.dia);
  check('descuadre de 1,00 a otros y contado', noche.otros === 1 && r6.cuenta.descuadres === 1, noche.otros + ' · ' + r6.cuenta.descuadres);
  const disp = r6.filas.find((f) => f.tipo === 'tarifa');
  check('FBADisposal → logística −0,89, DE', disp.logistica === -0.89 && disp.otros === 0 && disp.pais === 'DE', JSON.stringify(disp));

  console.log('F9 · medianoche de Madrid');
  check('24-nov → 23:00Z', M.inicioMadrid('2026-11-24').toISOString() === '2026-11-23T23:00:00.000Z', M.inicioMadrid('2026-11-24').toISOString());
  check('1-jul → 22:00Z', M.inicioMadrid('2026-07-01').toISOString() === '2026-06-30T22:00:00.000Z', M.inicioMadrid('2026-07-01').toISOString());

  console.log('F10/F11 · referencia estable y sin datos del pedido');
  const r10 = await M.repartir([venta]);
  check('misma ref al repetir', r10.filas[0].ref_linea === v.ref_linea, r10.filas[0].ref_linea);
  const txt = JSON.stringify(r1.filas);
  check('ni transactionId ni ORDER_ID en claro', !txt.includes('TX-VENTA') && !txt.includes('999-0000000'), '');

  console.log('F12/F13/F14 · reparto como el informe');
  const r12 = await M.repartir([
    { ...venta, transactionId: 'TX-ENVIO', items: [{ totalAmount: eur(7.5), contexts: [{ sku: 'FBA0500', quantityShipped: 1 }],
      breakdowns: [bd('ProductCharges', 10), bd('Shipping', 3), bd('PromoRebates', -1), bd('FBAFees', -1.5),
        bd('AmazonFees', -3, [bd('ShippingChargeback', -3)])] }] },
    { transactionType: 'ServiceFee - Reversal', description: 'FBAPerUnitFulfillmentFee', transactionStatus: 'RELEASED', transactionId: 'TX-REV',
      postedDate: '2026-11-20T10:00:00Z', marketplaceDetails: { marketplaceName: 'Amazon.es' }, totalAmount: eur(2.74), relatedIdentifiers: [] },
    { transactionType: 'ProductAdsPayment', description: 'ProductAdsPayment', transactionStatus: 'RELEASED', transactionId: 'TX-ADS',
      postedDate: '2026-11-20T10:00:00Z', marketplaceDetails: { marketplaceName: 'Amazon.es' }, totalAmount: eur(-108.39), relatedIdentifiers: [],
      items: [{ totalAmount: eur(-108.39), breakdowns: [bd('Base', -89.58), bd('Tax', -18.81)] }] },
  ]);
  const env = r12.filas.find((f) => f.sku === 'FBA0500');
  check('envío y promoción en el ingreso: 12,00', env.ingreso === 12, env.ingreso);
  check('chargeback de envío y FBAFees en logística: −4,50', env.logistica === -4.5 && env.otros === 0, env.logistica + ' · ' + env.otros);
  const rev = r12.filas.find((f) => f.tipo === 'tarifa');
  check('Reversal entra como tarifa de logística +2,74', rev && rev.logistica === 2.74 && !r12.cuenta.desconocidos['ServiceFee - Reversal'], rev && rev.logistica);
  const ads = r12.filas.find((f) => f.tipo === 'publicidad');
  check('publicidad entera en otros: −108,39, iva 0', ads.otros === -108.39 && ads.iva === 0, ads.otros + ' · ' + ads.iva);

  console.log('F15/F16 · apunte en amz_ingestas');
  check('clave = último día escrito (7-dic), no el «hasta» (8-dic)', M.claveApunte(['2026-12-07', '2026-12-05']) === 'spapi/finanzas/2026-12-07', M.claveApunte(['2026-12-07', '2026-12-05']));
  check('sin días escritos → clave null', M.claveApunte([]) === null, M.claveApunte([]));
  const dbMala = { from: () => ({ insert: async () => ({ error: { message: 'violates foreign key constraint "amz_ingestas_clave_fkey"' } }) }) };
  let lanzo = '';
  try { await M.apuntar(dbMala, { clave: 'x' }); } catch (e) { lanzo = e.message; }
  check('un insert que falla no se calla', lanzo.includes('amz_ingestas_clave_fkey'), lanzo || 'no lanzó');
  const dbBuena = { from: () => ({ insert: async () => ({ error: null }) }) };
  let ok = true; try { await M.apuntar(dbBuena, { clave: null }); } catch { ok = false; }
  check('un insert correcto no lanza', ok, '');

  console.log(fails ? `\n${fails} FALLOS` : '\nfinanzas: todo en verde');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
