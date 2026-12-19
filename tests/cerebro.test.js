#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   CEREBRO · la vista que enseña lo que hace el Cerebro Seller (src/29-zcerebro.js)

   Laboratorio (cifras inventadas, «hoy» = 19-dic-2026 a mediodía):
     esperan: 1 fila (id 300) que necesita el OK de Juancho.
     hecho:   id 301 del 17-dic (dentro de 7 días) con puntuación +1
              id 302 del 10-dic (fuera de 7 días), sin medir, se comprueba el 24-dic
              id 303 del 18-dic sin explicación llana y con HTML en la acción (trampa XSS)
       → «Hecho en 7 días» = 2 (301 y 303); la 302 queda fuera por fecha.
     progreso: mes 2026-12, 4 evaluadas, media 0,75 → la cabecera dice «+0.75».
     aprendizajes: 1 lección, confirmada 3 veces.
     jugadas: 2 validadas, 1 refutada.
   Traducciones: puntuación −2 → «muy mal (se revierte)»; null → «Aún no se ha medido».
   Decidir: el botón Aprobar llama a amz_panel_decidir con {p_id:300, p_decision:'aprobada'}.
   LA TRAMPA: si la explicación no se escapase, el <img onerror> entraría en la página.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';
const { chromium } = require('playwright');
const path = require('path');

let fails = 0;
const check = (label, cond, extra) => {
  if(!cond) fails++;
  console.log('  ' + (cond?'OK   ':'FALLO') + ' ' + label + (extra!==undefined ? '  → ' + extra : ''));
};

const DATOS = {
  esperan:[{id:300, creada:'2026-12-19T09:00:00Z', cerebro:'operativo', modulo:'cerebro_operativo', sku:'FBA0102',
    accion:'No reponer FBA0102', explicacion:'Propongo no volver a comprar FBA0102: cada venta deja 1,04 €.',
    motivo:'Contribución medida a 60 días', impacto_eur_mes:15, confianza:'media', estado:'propuesta'}],
  hecho:[
    {id:303, creada:'2026-12-18T10:00:00Z', cerebro:'operativo', sku:'FBA0500', accion:'<img src=x onerror="window.__xss=1"> puja', explicacion:null, estado:'decidida', puntuacion:null, ventana_hasta:'2027-01-01'},
    {id:301, creada:'2026-12-17T10:00:00Z', cerebro:'operativo', sku:'FBA0103', accion:'Bajar pujas 20 %', explicacion:'He bajado un 20 % lo que pagamos por clic en la pulsera.', estado:'ejecutada', puntuacion:1, resultado:'ACOS 24 % → 17 %'},
    {id:302, creada:'2026-12-10T10:00:00Z', cerebro:'producto', sku:null, accion:'Analizar candidato', explicacion:'He estudiado un producto nuevo.', estado:'decidida', puntuacion:null, ventana_hasta:'2026-12-24'}],
  progreso:[{mes:'2026-12-01', cerebro:'operativo', evaluadas:4, puntuacion_media:0.75, empeoraron:1}],
  aprendizajes:[{id:1, area:'ppc', aprendizaje:'Las automáticas con pujas bajas son lo rentable.', evidencia:'ACOS 7,3 %', aplica_a:'cuenta', veces_confirmado:3}],
  jugadas:{validada:2, refutada:1}
};

(async () => {
  const browser = await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
  const ctx = await browser.newContext({timezoneId:'Europe/Madrid'});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const decisiones = [];
  await page.route('https://hqmshjjhzwkuumoiksou.supabase.co/**', async route => {
    const url = route.request().url();
    const f = url.split('/rpc/')[1] || '';
    if(f==='amz_panel_cerebro') return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(DATOS)});
    if(f==='amz_panel_decidir'){ decisiones.push(JSON.parse(route.request().postData()||'{}'));
      return route.fulfill({status:200, contentType:'application/json', body:'{"id":300,"estado":"aprobada"}'}); }
    return route.fulfill({status:200, contentType:'application/json', body:'[]'});
  });
  await page.goto('file://' + path.resolve(__dirname,'..','index.html'));
  await page.waitForTimeout(700);
  await page.click('.appcard:not(.soon)');
  await page.waitForTimeout(300);

  console.log('\n1 · Traducciones y resumen (puros)');
  const p = await page.evaluate((D)=>({
    e1:cerebroEstadoLlano('decidida'), e2:cerebroEstadoLlano('raro'),
    pM2:cerebroPuntuacionLlana(-2), pNull:cerebroPuntuacionLlana(null), p1:cerebroPuntuacionLlana(1), p0:cerebroPuntuacionLlana(0),
    res:cerebroResumen(D, new Date(2026,11,19,12,0,0))
  }), DATOS);
  check('estado decidida → «Decidido, pendiente de aplicar»', p.e1==='Decidido, pendiente de aplicar', p.e1);
  check('estado desconocido se enseña tal cual', p.e2==='raro', p.e2);
  check('puntuación −2 → se revierte', p.pM2==='Salió muy mal (se revierte)', p.pM2);
  check('puntuación null → aún no medida', p.pNull==='Aún no se ha medido', p.pNull);
  check('puntuación 0 → sin efecto claro (0 no es «sin medir»)', p.p0==='Sin efecto claro', p.p0);
  check('resumen · 1 espera tu decisión', p.res.esperan===1, p.res.esperan);
  check('resumen · 2 hechas en 7 días (la del 10-dic fuera)', p.res.hecho7===2, p.res.hecho7);
  check('resumen · nota 0,75 con 4 evaluadas', p.res.nota===0.75 && p.res.evaluadas===4, p.res.nota+' / '+p.res.evaluadas);

  console.log('\n2 · Pantalla con sesión');
  await page.evaluate(()=>{ localStorage.setItem('aresstore_sb_sesion', JSON.stringify({access_token:'tok', refresh_token:'ref', expires_at:Math.floor(Date.now()/1000)+3600})); go('cerebro'); });
  await page.waitForTimeout(800);
  const txt = await page.textContent('#cerebroCuerpo');
  check('enseña la decisión pendiente en lenguaje llano', /Propongo no volver a comprar FBA0102/.test(txt));
  check('enseña lo hecho en lenguaje llano', /He bajado un 20 %/.test(txt));
  check('enseña el resultado medido', /Salió bien/.test(txt) && /ACOS 24 % → 17 %/.test(txt));
  check('fila sin medir dice cuándo se comprueba', /se comprueba el 2026-12-24/.test(txt));
  check('fila sin explicación lo avisa', /sin explicación llana/.test(txt));
  check('enseña la lección y las jugadas', /automáticas con pujas bajas/.test(txt) && /2 confirmadas/.test(txt) && /1 que aquí no funcionan/.test(txt));
  const xss = await page.evaluate(()=>window.__xss===1);
  check('el HTML de una acción no se ejecuta', !xss);

  console.log('\n3 · Decidir desde el Hub');
  await page.click('button:has-text("Aprobar")');
  await page.waitForTimeout(600);
  check('llama a amz_panel_decidir con la fila 300 y «aprobada»', decisiones.length===1 && decisiones[0].p_id===300 && decisiones[0].p_decision==='aprobada', JSON.stringify(decisiones));
  const txt2 = await page.textContent('#cerebroCuerpo');
  check('confirma lo guardado en lenguaje llano', /Guardado: aprobado/.test(txt2));

  console.log('\n4 · Sin sesión');
  await page.evaluate(()=>{ localStorage.removeItem('aresstore_sb_sesion'); renderCerebro(); });
  const txt3 = await page.textContent('#cerebroCuerpo');
  check('sin sesión manda a «En vivo» y no enseña datos', /entra primero con tu sesión/.test(txt3) && !/FBA0102/.test(txt3));

  check('sin errores de página', errors.length===0, errors.join(' | '));
  await browser.close();
  console.log(fails ? '\n✗ '+fails+' fallos' : '\n✓ cerebro: todo bien');
  process.exit(fails?1:0);
})();
