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
   20-dic (012): la fila 300 trae plazo 2026-12-24 → «quedan 5 días» desde el 19-dic
     y lo que pasa si no responde. Control: ppc en sombra → «En prueba».
     Activar sin escribir ACTIVAR no llama al servidor. Pausar llama a
     amz_panel_cerebro_pausa con true. Mes de noviembre: antes de fijos −140,50 €
     y beneficio −610,50 €. Reposición: FBA0103 mandar 21. Producto FBA0500
     clase dejar_de_reponer → «Casi no gana». Un SKU con HTML en el motivo de
     la clasificación (trampa XSS 2).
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
    motivo:'Contribución medida a 60 días', impacto_eur_mes:15, confianza:'media', estado:'propuesta',
    plazo:'2026-12-24', si_no_responde:'Se termina lo que hay y no se compra más'}],
  hecho:[
    {id:303, creada:'2026-12-18T10:00:00Z', cerebro:'operativo', sku:'FBA0500', accion:'<img src=x onerror="window.__xss=1"> puja', explicacion:null, estado:'decidida', puntuacion:null, ventana_hasta:'2027-01-01'},
    {id:301, creada:'2026-12-17T10:00:00Z', cerebro:'operativo', sku:'FBA0103', accion:'Bajar pujas 20 %', explicacion:'He bajado un 20 % lo que pagamos por clic en la pulsera.', estado:'ejecutada', puntuacion:1, resultado:'ACOS 24 % → 17 %'},
    {id:302, creada:'2026-12-10T10:00:00Z', cerebro:'producto', sku:null, accion:'Analizar candidato', explicacion:'He estudiado un producto nuevo.', estado:'decidida', puntuacion:null, ventana_hasta:'2026-12-24'}],
  progreso:[{mes:'2026-12-01', cerebro:'operativo', evaluadas:4, puntuacion_media:0.75, empeoraron:1}],
  aprendizajes:[{id:1, area:'ppc', aprendizaje:'Las automáticas con pujas bajas son lo rentable.', evidencia:'ACOS 7,3 %', aplica_a:'cuenta', veces_confirmado:3}],
  jugadas:{validada:2, refutada:1},
  control:{pausa:false, modo:{ppc:'sombra', precios:'apagado', inventario:'informa'}},
  cartera:{objetivo_mes:500, beneficio_medio:-563.67, fijos_mes_siguiente:470, fijos_estimados:false, brecha:1063.67},
  meses:[{mes:'2026-11-01', dias:30, completo:true, ventas_sin_iva:1041.28, contribucion_productos:167.62, tarifas_cuenta:-92.43, publicidad:-215.69, antes_de_fijos:-140.5, fijos:470, beneficio:-610.5}],
  productos:[{sku:'FBA0500', unidades:44, ventas_sin_iva:667.88, contribucion_ud:1.75, neto_pct:-0.0454, stock:40, clase:'dejar_de_reponer', motivo:'Gana -4,5 %'},
             {sku:'ZZ<img src=x onerror="window.__xss2=1">', unidades:1, ventas_sin_iva:1, contribucion_ud:null, neto_pct:null, stock:0, clase:'sin_coste', motivo:'<b>x</b>'}],
  reposicion:[{sku:'FBA0103', stock:31, entrantes:0, ritmo_dia:0.694, factor_temporada:0.79, dias_cobertura:45, enviar:21, clase:'optimizar', decision:'enviar', explicacion:'Manda 21 uds'}],
  mercado:[]
};

(async () => {
  const browser = await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
  const ctx = await browser.newContext({timezoneId:'Europe/Madrid'});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const decisiones = []; const llamadas = [];
  await page.route('https://hqmshjjhzwkuumoiksou.supabase.co/**', async route => {
    const url = route.request().url();
    const f = url.split('/rpc/')[1] || '';
    if(f && f!=='amz_panel_cerebro') llamadas.push({f, b:JSON.parse(route.request().postData()||'{}')});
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
  const q = await page.evaluate(()=>({
    c1:cerebroClaseLlana('dejar_de_reponer'), r1:cerebroRepoLlana('urgente'), m1:cerebroModoLlano('sombra'),
    d5:cerebroDiasHasta('2026-12-24', new Date(2026,11,19,12)), dm1:cerebroDiasHasta('2026-12-18', new Date(2026,11,19,12)), dn:cerebroDiasHasta(null, new Date())
  }));
  check('clase dejar_de_reponer en llano', /Casi no gana/.test(q.c1), q.c1);
  check('reposición urgente → «Manda ya»', q.r1==='Manda ya', q.r1);
  check('modo sombra en llano', /En prueba/.test(q.m1), q.m1);
  check('días hasta el plazo: 24-dic desde el 19-dic = 5', q.d5===5, q.d5);
  check('plazo de ayer = −1', q.dm1===-1, q.dm1);
  check('sin plazo → null', q.dn===null, q.dn);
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
  const xss = await page.evaluate(()=>window.__xss===1 || window.__xss2===1);
  check('el HTML de una acción o de un SKU no se ejecuta', !xss);
  check('enseña el plazo y lo que pasa si no responde', /Plazo: 2026-12-24/.test(txt) && /Si no dices nada: Se termina lo que hay/.test(txt));
  check('enseña el modo de la mano de anuncios', /En prueba: calcula y apunta/.test(txt));
  check('enseña noviembre: antes de fijos y beneficio', /140,50/.test(txt) && /610,50/.test(txt), txt.match(/2026-11[^\n]{0,200}/)?.[0]);
  check('enseña la brecha hasta el objetivo', /Faltan €?1\.?063,67/.test(txt));
  check('enseña cuánto mandar: FBA0103 21 uds', /Hoy toca mandar: FBA0103 21 uds/.test(txt));
  check('clasificación en llano', /Casi no gana/.test(txt));
  check('guía de Product Opportunity Explorer', /Product Opportunity Explorer/.test(txt));

  console.log('\n3 · Decidir desde el Hub');
  await page.click('button:has-text("Aprobar")');
  await page.waitForTimeout(600);
  check('llama a amz_panel_decidir con la fila 300 y «aprobada»', decisiones.length===1 && decisiones[0].p_id===300 && decisiones[0].p_decision==='aprobada', JSON.stringify(decisiones));
  const txt2 = await page.textContent('#cerebroCuerpo');
  check('confirma lo guardado en lenguaje llano', /Guardado: aprobado/.test(txt2));

  console.log('\n3b · Control');
  await page.selectOption('#cerebroModo_ppc', 'activo');
  await page.click('tr:has(#cerebroModo_ppc) button:has-text("Guardar")');
  await page.waitForTimeout(300);
  check('activar sin escribir ACTIVAR no llama al servidor', !llamadas.some(x=>x.f==='amz_panel_cerebro_modo'), JSON.stringify(llamadas));
  check('y lo explica', /escribe ACTIVAR/.test(await page.textContent('#cerebroCuerpo')));
  await page.click('button:has-text("Pausar el cerebro")');
  await page.waitForTimeout(500);
  check('pausar llama a amz_panel_cerebro_pausa con true', llamadas.some(x=>x.f==='amz_panel_cerebro_pausa' && x.b.p_pausa===true), JSON.stringify(llamadas));

  console.log('\n4 · Sin sesión');
  await page.evaluate(()=>{ localStorage.removeItem('aresstore_sb_sesion'); renderCerebro(); });
  const txt3 = await page.textContent('#cerebroCuerpo');
  check('sin sesión manda a «En vivo» y no enseña datos', /entra primero con tu sesión/.test(txt3) && !/FBA0102/.test(txt3));

  check('sin errores de página', errors.length===0, errors.join(' | '));
  await browser.close();
  console.log(fails ? '\n✗ '+fails+' fallos' : '\n✓ cerebro: todo bien');
  process.exit(fails?1:0);
})();
