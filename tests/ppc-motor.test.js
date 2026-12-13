#!/usr/bin/env node
/* =========================================================================
   Agente 5 · PPC · servidor/supabase/functions/amz-ppc/motor.ts

   Qué se prueba: que el motor aplica las normas N4, N5 y N9 tal como están en
   AGENTES.md §3, con la aritmética hecha a mano aquí, para que si una prueba
   falla se sepa quién de los dos está equivocado. Datos 100 % sintéticos.

   Configuración: FBA0500 ACOS objetivo 0,19, contribución 4,45 €, PVP 18,54 €.
   FBA0111 en liquidación (conversión de partida 0,02). IVA 0,21.
   PVP sin IVA = 18,54 / 1,21 = 15,3223 €.

   Conversión de FBA0500 = pedidos ÷ clics de sus grupos (g1 y g3):
     clics  A20 B20 C20 D20 E3 F20 K100 L20 G0 H0 = 223
     pedidos A4 B2 K15 L3                         = 24
     conv = 24 / 223 = 0,10762 → mínimo para juzgar = ceil(2 / 0,10762) = 19

   P1 · A sube 0,20 → 0,24: conv fila 4/20 = 0,20; techo 15,3223×0,20×0,19 =
        0,5822; ACOS 4/74,16 = 5,4 %; +20 % = 0,24 < techo.
   P2 · L sube 0,40 → 0,43: conv 3/20 = 0,15; techo 15,3223×0,15×0,19 =
        0,4367 → 0,43 (el techo manda sobre el +20 % = 0,48).
   P3 · B baja 0,60 → 0,48: ACOS 12/37,08 = 32,4 %; techo 0,2911 → 0,30;
        el −20 % (0,48) manda sobre el techo: N9 no deja bajar más de un 20 %.
   P4 · C baja 0,30 → 0,24: 20 clics sin venta, 4,18 € ≤ 4,45 €.
   P5 · D se pausa: 10,00 € sin venta > 2 × 4,45 = 8,90 €.
   P6 · E sin juicio: 3 clics < 19 y 0,90 € < 4,45 €.
   P7 · F en espera: su último cambio fue hace 24 h (< 72 h).
   P8 · K se mantiene: ACOS 50/278,10 = 18,0 % < 19 %, pero la puja 0,45 ya
        pasa el techo 0,4367: ni sube ni baja.
   P9 · H (campaña «REPOSICION», vigente hasta 11-ene-2027) queda excluida.
   P10 · I (grupo solo de FBA0111, liquidación, conv 0,02 < 5 %) se pausa.
   P11 · J (SKU sin configurar) no recibe propuesta: sinProducto = 1.
   P12 · G (PAUSED) se ignora.
   P13 · g3 mezcla FBA0500 (0 € de gasto) y FBA0111 (3 €): manda el de más
         gasto, FBA0111, pero como el grupo es MEZCLADO no se pausa por
         liquidación (caso real: «España Todas AUTO», 3-dic). M (10 clics,
         1,00 €): conv FBA0111 = 0,02 (I 10 + M 10 = 20 clics < 30) → mínimo
         100 clics y 1,00 € no pasa de 1,00 € → sin juicio. Sin la regla del
         grupo mezclado, M se pausaría.
         «perlas» (19 clics, 1,50 € > 1,00 €) → negativa con sku FBA0111.
   P14 · Cambio manual en la consola («campana:Vehilex AUTO» el 28-nov) con la
         ventana terminando el 25-nov: las 8 filas activas de g1 (A B C D E F K L)
         esperan (la ventana mide la
         configuración anterior). Con la ventana hasta el 10-dic (límite
         3-dic) ya no espera.
   T8 · «gamuza secado coche» existe como exacta en otra campaña sin datos en
        la ventana (caso real: la de reposicionamiento): no se cosecha.
   Términos (FBA0500, mínimo 19 clics, contribución 4,45):
   T1 · «bayeta coche», 19 clics sin venta en automática → negativa exacta.
   T2 · «b07x22phwj», 5,00 € > 4,45 € sin venta → negativa de ASIN.
   T3 · «gamuza secado coche», 3 pedidos, no existe como exacta → cosechar,
        una sola vez aunque salga con dos palabras del mismo producto.
   T4 · «toalla secado coche» ya es exacta → no se cosecha.
   T5 · término de una exacta sin venta → no se negativiza (es la propia
        palabra).
   C1 · Campaña por encima del equilibrio (13-dic). FBA0500, equilibrio
        4,45 / 18,54 = 24,0 %. Conversión del producto 4 / 64 = 0,0625 →
        mínimo 32 clics. «Paños EXACTA» (X1 26 clics 7,55 € 1 pedido 17,99 €;
        X2 7 clics 2,58 €; X3 6 clics 1,68 €) = 39 clics, 11,81 €, ACOS
        65,6 %: ninguna palabra se juzga sola, pero la campaña sí (39 ≥ 32) →
        −20 %: X1 0,18 → 0,15, X2 0,23 → 0,19, X3 0,18 → 0,15.
        «Paños AUTO» (Y1 10 clics 2,11 € 2 pedidos 29,74 €; Y2 15 clics
        3,93 € 1 pedido 14,87 €) = ACOS 13,5 %: no se toca.
   C2 · Con la campaña cambiada hace 24 h, no se propone nada.
   Tope: gasto 91,08 € (4+12+4,18+10+0,9+4+1+2+50+3). Con tope 250 € no avisa;
        con tope 80 € avisa.
   ========================================================================= */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { stripTypeScriptTypes } = require('node:module');
const FUENTE = process.env.PPC_MOTOR || path.resolve(__dirname, '../servidor/supabase/functions/amz-ppc/motor.ts');

let fails = 0;
const check = (label, cond, extra) => {
  if (!cond) fails++;
  console.log('  ' + (cond ? 'OK   ' : 'FALLO') + ' ' + label + (extra !== undefined ? '  → ' + extra : ''));
};

const js = stripTypeScriptTypes(fs.readFileSync(FUENTE, 'utf8')).replace(/^export /gm, '');
const ctx = {}; vm.createContext(ctx); vm.runInContext(js + '\nthis.decidir = decidir;', ctx);
const decidir = ctx.decidir;

const cfg = {
  iva: 0.21, topeMensual: 250, pujaMinima: 0.02,
  productos: {
    FBA0500: { acos: 0.19, contribucion: 4.45, pvp: 18.54, conv: 0.15 },
    FBA0111: { acos: 0.10, contribucion: 1.0, pvp: 5.99, conv: 0.02, liquidacion: true },
  },
  excluidas: [{ contiene: 'REPOSICION', hasta: '2027-01-11' }],
};
const anuncios = [
  { adGroupId: 'g1', sku: 'FBA0500', clics: 223, coste: 88 },
  { adGroupId: 'g2', sku: 'FBA0111', clics: 10, coste: 1 },
  { adGroupId: 'g3', sku: 'FBA0500', clics: 0, coste: 0 },
  { adGroupId: 'g3', sku: 'FBA0111', clics: 5, coste: 3 },
  { adGroupId: 'g4', sku: 'OTRO', clics: 9, coste: 2 },
];
const F = (id, g, texto, mt, puja, estado, clics, coste, pedidos, ventas, unidades, camp = 'Vehilex AUTO') =>
  ({ campaignId: 'c-' + camp, campaignName: camp, adGroupId: g, keywordId: id, texto, matchType: mt, puja, estado, clics, coste, pedidos, ventas, unidades });
const filas = [
  F('A', 'g1', 'toalla secado coche', 'EXACT', 0.20, 'ENABLED', 20, 4.00, 4, 74.16, 4),
  F('B', 'g1', 'paño microfibra', 'PHRASE', 0.60, 'ENABLED', 20, 12.00, 2, 37.08, 2),
  F('C', 'g1', 'microfibra coche', 'EXACT', 0.30, 'ENABLED', 20, 4.18, 0, 0, 0),
  F('D', 'g1', 'trapos', 'BROAD', 0.50, 'ENABLED', 20, 10.00, 0, 0, 0),
  F('E', 'g1', 'gamuza', 'BROAD', 0.30, 'ENABLED', 3, 0.90, 0, 0, 0),
  F('F', 'g1', 'bayetas', 'EXACT', 0.30, 'ENABLED', 20, 4.00, 0, 0, 0),
  F('G', 'g1', 'pausada', 'EXACT', 0.30, 'PAUSED', 0, 0, 0, 0, 0),
  F('H', 'g3', 'pulsera hombre', 'EXACT', 0.83, 'ENABLED', 0, 0, 0, 0, 0, '18KOra REPOSICION EXACTA FBA0103'),
  F('I', 'g2', 'close-match', 'TARGETING_EXPRESSION_PREDEFINED', 0.10, 'ENABLED', 10, 1.00, 0, 0, 0, 'LIQUIDACION'),
  F('J', 'g4', 'otro', 'EXACT', 0.30, 'ENABLED', 40, 2.00, 0, 0, 0),
  F('K', 'g1', 'gamuza secado', 'EXACT', 0.45, 'ENABLED', 100, 50.00, 15, 278.10, 15),
  F('L', 'g1', 'paño secado', 'EXACT', 0.40, 'ENABLED', 20, 3.00, 3, 55.62, 3),
  F('M', 'g3', 'close-match', 'TARGETING_EXPRESSION_PREDEFINED', 0.10, 'ENABLED', 10, 1.00, 0, 0, 0, 'Todas AUTO'),
];
const T = (term, g, kw, mt, clics, coste, pedidos, ventas, camp = 'Vehilex AUTO') =>
  ({ campaignId: 'c-' + camp, campaignName: camp, adGroupId: g, keywordId: kw, matchType: mt, termino: term, clics, coste, pedidos, ventas });
const terminos = [
  T('bayeta coche', 'g1', 'I1', 'TARGETING_EXPRESSION_PREDEFINED', 19, 2.00, 0, 0),
  T('B07X22PHWJ', 'g1', 'I1', 'TARGETING_EXPRESSION_PREDEFINED', 5, 5.00, 0, 0),
  T('Gamuza secado coche', 'g1', 'D', 'BROAD', 15, 3.00, 3, 55.62),
  T('gamuza secado coche', 'g1', 'B', 'PHRASE', 10, 2.00, 2, 37.08),
  T('toalla secado coche', 'g1', 'D', 'BROAD', 12, 2.00, 2, 37.08),
  T('microfibra coche', 'g1', 'C', 'EXACT', 30, 3.00, 0, 0),
  T('trapo', 'g1', 'D', 'BROAD', 5, 1.00, 0, 0),
  T('pulsera barata', 'g3', 'H', 'BROAD', 40, 9.00, 0, 0, '18KOra REPOSICION EXACTA FBA0103'),
  T('perlas', 'g3', 'X', 'BROAD', 19, 1.50, 0, 0),
];
const HOY = '2026-12-03T08:00:00Z';
const r = decidir(filas, terminos, anuncios, cfg, HOY, { F: '2026-12-02T08:00:00Z' }, 30);
const de = (id) => r.propuestas.filter((p) => p.keywordId === id && !['negativa_exacta', 'negativa_asin', 'cosechar'].includes(p.tipo));
const una = (id) => { const l = de(id); return l.length === 1 ? l[0] : null; };

console.log('\nPPC · motor del agente 5');
let p;
p = una('A'); check('P1 · A sube 0,20 → 0,24 (+20 %, por debajo del techo 0,58)', p && p.tipo === 'subir' && p.despues === 0.24, p && p.tipo + ' ' + p.despues);
p = una('L'); check('P2 · L sube 0,40 → 0,43 (manda el techo 0,4367 sobre el +20 %)', p && p.tipo === 'subir' && p.despues === 0.43, p && p.tipo + ' ' + p.despues);
p = una('B'); check('P3 · B baja 0,60 → 0,48 (N9: no más de −20 % aunque el techo sea 0,30)', p && p.tipo === 'bajar' && p.despues === 0.48, p && p.tipo + ' ' + p.despues);
p = una('C'); check('P4 · C baja 0,30 → 0,24 (20 clics sin venta, 4,18 € ≤ contribución)', p && p.tipo === 'bajar' && p.despues === 0.24, p && p.tipo + ' ' + p.despues);
p = una('D'); check('P5 · D se pausa (10,00 € sin venta > 8,90 €)', p && p.tipo === 'pausar', p && p.tipo);
check('P6 · E y M sin juicio', de('E').length === 0 && r.sinJuicio === 2, 'sinJuicio ' + r.sinJuicio);
check('P7 · F en espera (cambio hace 24 h)', de('F').length === 0 && r.enEspera === 1, 'enEspera ' + r.enEspera);
check('P8 · K se mantiene (ACOS bajo pero puja ya en el techo)', de('K').length === 0);
check('P9 · H excluida por reposicionamiento', de('H').length === 0 && r.excluidas === 1, 'excluidas ' + r.excluidas);
p = una('I'); check('P10 · I (liquidación, conv 2 %) se pausa', p && p.tipo === 'pausar' && p.sku === 'FBA0111', p && p.tipo + ' ' + p.sku);
check('P11 · J sin producto configurado', de('J').length === 0 && r.sinProducto === 1, 'sinProducto ' + r.sinProducto);
check('P12 · G (PAUSED) ignorada', de('G').length === 0);
{ const q = r.propuestas.filter((x) => x.texto === 'perlas'); check('P13a · grupo mezclado g3: manda el SKU de más gasto (FBA0111)', q.length === 1 && q[0].sku === 'FBA0111', q.map((x) => x.sku).join(',')); }
check('P13b · grupo mezclado: M no se pausa por liquidación', de('M').length === 0, de('M').map((x) => x.tipo).join(','));
check('Total de propuestas de palabra: 6', r.propuestas.filter((x) => ['subir', 'bajar', 'pausar'].includes(x.tipo)).length === 6, r.propuestas.filter((x) => ['subir', 'bajar', 'pausar'].includes(x.tipo)).map((x) => x.keywordId).join(','));

const neg = r.propuestas.filter((x) => x.tipo === 'negativa_exacta');
const asin = r.propuestas.filter((x) => x.tipo === 'negativa_asin');
const cos = r.propuestas.filter((x) => x.tipo === 'cosechar');
check('T1 · «bayeta coche» → negativa exacta', neg.length === 2 && neg.some((x) => x.texto === 'bayeta coche'), neg.map((x) => x.texto).join(','));
check('T2 · ASIN → negativa de ASIN', asin.length === 1 && asin[0].texto === 'b07x22phwj', asin.map((x) => x.texto).join(','));
check('T3 · «gamuza secado coche» se cosecha una sola vez', cos.length === 1 && cos[0].texto === 'gamuza secado coche', cos.map((x) => x.texto).join(','));
check('T4 · «toalla secado coche» ya es exacta: no se cosecha', !cos.some((x) => x.texto === 'toalla secado coche'));
check('T5 · término de una exacta sin venta: sin negativa', !neg.some((x) => x.texto === 'microfibra coche'));
check('T6 · términos de la campaña de reposicionamiento: ignorados', !r.propuestas.some((x) => x.texto === 'pulsera barata'));
check('T7 · «trapo» (5 clics, 1 €) no se juzga', !r.propuestas.some((x) => x.texto === 'trapo'));

check('Gasto de la ventana 92,08 €', r.gasto === 92.08, r.gasto);
check('Tope 250 €: sin aviso', !r.propuestas.some((x) => x.tipo === 'tope'));
const r2 = decidir(filas, terminos, anuncios, { ...cfg, topeMensual: 80 }, HOY, {}, 30);
check('Tope 80 €: aviso', r2.propuestas.some((x) => x.tipo === 'tope'));
check('Sin el cambio reciente, F se juzga y baja (20 clics, 4,00 € sin venta)', r2.propuestas.some((x) => x.keywordId === 'F' && x.tipo === 'bajar' && x.despues === 0.24));
const r4 = decidir(filas, terminos, anuncios, cfg, HOY, { 'campana:Vehilex AUTO': '2026-11-28T10:00:00Z' }, 30, '2026-11-25');
check('P14a · cambio manual tras el fin de la ventana: g1 espera entero', !r4.propuestas.some((x) => x.adGroupId === 'g1') && r4.enEspera === 8, 'enEspera ' + r4.enEspera);
const r5 = decidir(filas, terminos, anuncios, cfg, '2026-12-18T08:00:00Z', { 'campana:Vehilex AUTO': '2026-11-28T10:00:00Z' }, 30, '2026-12-10');
check('P14b · con 7 días de datos tras el cambio, ya no espera', r5.enEspera === 0 && r5.propuestas.some((x) => x.keywordId === 'A'), 'enEspera ' + r5.enEspera);
const r6 = decidir(filas, terminos, anuncios, cfg, HOY, {}, 30, undefined, ['Gamuza secado coche']);
check('T8 · exacta existente en otra campaña: no se cosecha', !r6.propuestas.some((x) => x.tipo === 'cosechar'));
{
  const cfgC = { ...cfg, productos: { FBA0500: { acos: 0.19, contribucion: 4.45, pvp: 18.54, conv: 0.15 } } };
  const anC = [{ adGroupId: 'g5', sku: 'FBA0500', clics: 39, coste: 11.81 }, { adGroupId: 'g6', sku: 'FBA0500', clics: 25, coste: 6.04 }];
  const fC = [
    F('X1', 'g5', 'keyword-group', 'TARGETING_EXPRESSION', 0.18, 'ENABLED', 26, 7.55, 1, 17.99, 1, 'Paños EXACTA'),
    F('X2', 'g5', 'bayetas microfibra', 'EXACT', 0.23, 'ENABLED', 7, 2.58, 0, 0, 0, 'Paños EXACTA'),
    F('X3', 'g5', 'toalla secado', 'EXACT', 0.18, 'ENABLED', 6, 1.68, 0, 0, 0, 'Paños EXACTA'),
    F('Y1', 'g6', 'close-match', 'TARGETING_EXPRESSION_PREDEFINED', 0.17, 'ENABLED', 10, 2.11, 2, 29.74, 2, 'Paños AUTO'),
    F('Y2', 'g6', 'loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 0.14, 'ENABLED', 15, 3.93, 1, 14.87, 1, 'Paños AUTO'),
  ];
  const rc = decidir(fC, [], anC, cfgC, HOY, {}, 30, '2026-12-05');
  const b = (id) => rc.propuestas.find((x) => x.keywordId === id && x.tipo === 'bajar');
  check('C1a · «Paños EXACTA» por encima del equilibrio: X1 0,18 → 0,15, X2 0,23 → 0,19, X3 0,18 → 0,15',
    b('X1')?.despues === 0.15 && b('X2')?.despues === 0.19 && b('X3')?.despues === 0.15, rc.propuestas.map((x) => x.keywordId + ' ' + x.despues).join(', '));
  check('C1b · «Paños AUTO» (ACOS 13,5 %) no se toca', !rc.propuestas.some((x) => x.campaignName === 'Paños AUTO'));
  const rc2 = decidir(fC, [], anC, cfgC, HOY, { 'campana:Paños EXACTA': '2026-12-02T08:00:00Z' }, 30, '2026-12-05');
  check('C2 · campaña cambiada hace 24 h: nada', rc2.propuestas.length === 0, rc2.propuestas.length);
}
const r3 = decidir(filas, terminos, anuncios, cfg, '2027-01-12T08:00:00Z', {}, 30);
check('La exclusión caduca el 11-ene-2027', r3.excluidas === 0);

console.log(`\n${fails === 0 ? 'Todo en verde' : fails + ' FALLO(S)'}`);
process.exit(fails ? 1 : 0);
