#!/usr/bin/env node
/* =========================================================================
   Cerebro Seller · manos de anuncios · servidor/supabase/functions/amz-ppc/aplicador.ts

   Qué se prueba: que los límites viven en el código y no en el prompt.
   Datos sintéticos. Hoy = 2026-12-20T09:00:00Z. Tope 250 €. Puja mínima 0,02.

   A1 · subir 0,50 → 0,70 (+40 %): se recorta a 0,50 × 1,2 = 0,60.
   A2 · bajar 0,50 → 0,30 (−40 %): se recorta a 0,50 × 0,8 = 0,40.
   A3 · bajar 0,02 → 0,01: el mínimo 0,02 manda → no cabe, no se aplica.
   A4 · subir con el último cambio hace 48 h (< 72 h): espera.
   A5 · subir con el último cambio hace 80 h: se aplica.
   A6 · gasto del mes 251 € ≥ 250 €: la subida se para; la bajada y la
        negativa del mismo lote sí se aplican.
   A7 · campaña «X REPOSICION» con exclusión hasta 2027-01-11: no se toca.
   A8 · cosechar: nunca automático.
   A9 · pausa global: nada se aplica.
   A10 · presupuesto 10 → 15 (+50 %): se recorta a 13 (+30 %).
   A11 · presupuesto cambiado hace 5 días (< 7): espera.
   A12 · dos propuestas sobre la misma palabra en la misma pasada: solo la primera.
   A14 · propuesta sin nombre de campaña: no se toca (no se puede saber si es REPOSICION).
   A13 · SIN límites (se prueba con el control de que el recorte existe): si el
         código aplicara la propuesta tal cual, A1 daría 0,70; la prueba exige 0,60.
   ========================================================================= */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { stripTypeScriptTypes } = require('node:module');
const FUENTE = process.env.PPC_APLICADOR || path.resolve(__dirname, '../servidor/supabase/functions/amz-ppc/aplicador.ts');
let fails = 0;
const check = (label, cond, extra) => { if (!cond) fails++; console.log('  ' + (cond ? 'OK   ' : 'FALLO') + ' ' + label + (extra !== undefined ? '  → ' + extra : '')); };
const js = stripTypeScriptTypes(fs.readFileSync(FUENTE, 'utf8')).replace(/^export /gm, '');
const ctx = {}; vm.createContext(ctx); vm.runInContext(js + '\nthis.planificar = planificar;', ctx);
const { planificar } = ctx;

const hoy = '2026-12-20T09:00:00Z';
const hace = (h) => new Date(Date.parse(hoy) - h * 3600e3).toISOString();
const base = { hoy, pausa: false, gastoMes: 100, topeMensual: 250, pujaMinima: 0.02,
  excluidas: [{ contiene: 'REPOSICION', hasta: '2027-01-11' }], ultimos: {} };
const P = (id, tipo, extra = {}) => ({ id, tipo, campaignId: 'c' + id, campaignName: 'Campaña ' + id, adGroupId: 'g', keywordId: 'k' + id, ...extra });
const una = (p, e = {}) => planificar([p], { ...base, ...e })[0];

console.log('\nPPC · límites de aplicación del cerebro');
let a = una(P(1, 'subir', { antes: 0.5, despues: 0.7 }));
check('A1 subida +40 % recortada a +20 %', a.aplicar && a.despues === 0.6 && a.recortada, a.despues);
check('A13 sin el recorte habría salido 0,70', a.despues !== 0.7);
a = una(P(2, 'bajar', { antes: 0.5, despues: 0.3 }));
check('A2 bajada −40 % recortada a −20 %', a.aplicar && a.despues === 0.4, a.despues);
a = una(P(3, 'bajar', { antes: 0.02, despues: 0.01 }));
check('A3 no baja de 0,02', !a.aplicar, a.motivo);
a = una(P(4, 'subir', { antes: 0.5, despues: 0.55 }), { ultimos: { k4: hace(48) } });
check('A4 a las 48 h espera', !a.aplicar && /esperar 72/.test(a.motivo), a.motivo);
a = una(P(5, 'subir', { antes: 0.5, despues: 0.55 }), { ultimos: { k5: hace(80) } });
check('A5 a las 80 h se aplica', a.aplicar && a.despues === 0.55);
const lote = planificar([P(6, 'subir', { antes: 0.5, despues: 0.55 }), P(7, 'bajar', { antes: 0.5, despues: 0.45 }),
  P(8, 'negativa_exacta', { texto: 'x' })], { ...base, gastoMes: 251 });
check('A6 con el tope pasado la subida se para', !lote[0].aplicar && /tope/.test(lote[0].motivo), lote[0].motivo);
check('A6 la bajada sí se aplica', lote[1].aplicar);
check('A6 la negativa sí se aplica', lote[2].aplicar);
a = una(P(9, 'bajar', { antes: 0.5, despues: 0.45, campaignName: 'Vehilex REPOSICION' }));
check('A7 campaña de reposicionamiento intocable', !a.aplicar && /excluida/.test(a.motivo), a.motivo);
a = una(P(10, 'bajar', { antes: 0.5, despues: 0.45, campaignName: 'Vehilex REPOSICION' }), { hoy: '2027-01-12T09:00:00Z' });
check('A7b pasada la fecha ya se puede tocar', a.aplicar);
a = una(P(11, 'cosechar', { texto: 'gamuza' }));
check('A8 cosechar pide OK', !a.aplicar && /OK/.test(a.motivo));
a = una(P(12, 'bajar', { antes: 0.5, despues: 0.45 }), { pausa: true });
check('A9 en pausa no se aplica nada', !a.aplicar && /pausa/.test(a.motivo));
a = una(P(13, 'presupuesto', { antes: 10, despues: 15 }));
check('A10 presupuesto +50 % recortado a +30 %', a.aplicar && a.despues === 13, a.despues);
a = una(P(14, 'presupuesto', { antes: 10, despues: 11 }), { ultimos: { 'presupuesto:c14': hace(120) } });
check('A11 presupuesto cambiado hace 5 días espera', !a.aplicar, a.motivo);
const dos = planificar([P(15, 'bajar', { antes: 0.5, despues: 0.45, keywordId: 'kx' }), P(16, 'subir', { antes: 0.5, despues: 0.55, keywordId: 'kx' })], base);
check('A12 una sola propuesta por palabra y pasada', dos[0].aplicar && !dos[1].aplicar, dos[1].motivo);

a = una(P(17, 'bajar', { antes: 0.5, despues: 0.45, campaignName: '' }));
check('A14 sin nombre de campaña no se toca', !a.aplicar && /nombre/.test(a.motivo), a.motivo);

console.log(fails ? `\n${fails} FALLO(S)` : '\nTodo OK');
process.exit(fails ? 1 : 0);
