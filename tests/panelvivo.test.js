#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   PANEL CON DATOS REALES (src/29-zpanel.js) · 21-dic-2026

   El fallo que persigue (captura de Juancho, 21-dic 18:13): con un navegador
   sin informes importados, el Panel enseñaba «€0», «Estás mirando una
   estimación» y «Registro EPR pendiente en DE, FR, IT, ES», mientras el
   servidor tenía 3.611 líneas de ventas reales.

   Laboratorio (cifras inventadas):
     meses: 2026-12 hasta el día 20 · ventas 812,40 · antes de fijos −35,10 · beneficio −280,10
            2026-11 completo         · ventas 1.041,28 · antes de fijos −140,50 · beneficio −610,50
     cartera: objetivo 500, brecha 1.063,67
     esperan: 1 (FBA0102, plazo 2026-12-24)
     reposición: FBA0103 mandar 21
     salud: amarillo, «anuncios» en amarillo

   1 · Sin sesión ni ficheros → ninguna cifra; «Entra para ver tu negocio».
       LA TRAMPA: si el Panel antiguo siguiera visible, saldrían «€0» y
       «Estás mirando una estimación».
   2 · Con sesión → ventas de diciembre 812,40, beneficio de noviembre −610,50,
       faltan 1.063,67; la atención incluye la decisión, el envío y la señal
       amarilla; el aviso EPR de serie NO aparece.
   3 · Coherencia: la cifra de noviembre que pinta el Panel es la misma que
       pinta la vista Cerebro, y el servidor se ha llamado UNA sola vez para
       las dos (comparten CEREBRO.datos).
   4 · Solo con ficheros importados y sin sesión → Panel antiguo con el aviso
       «Modo manual».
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
  esperan:[{id:300, modulo:'cerebro_operativo', sku:'FBA0102', accion:'No reponer FBA0102',
    explicacion:'Propongo no volver a comprar FBA0102.', estado:'propuesta', plazo:'2026-12-24', si_no_responde:'No se compra más'}],
  hecho:[], progreso:[], aprendizajes:[], jugadas:{},
  control:{pausa:false, modo:{}},
  cartera:{objetivo_mes:500, beneficio_medio:-563.67, fijos_mes_siguiente:245, fijos_estimados:true, brecha:1063.67},
  meses:[
    {mes:'2026-12-01', dias:20, completo:false, ventas_sin_iva:812.40, contribucion_productos:120, tarifas_cuenta:-60, publicidad:-95.10, antes_de_fijos:-35.10, fijos:245, beneficio:-280.10},
    {mes:'2026-11-01', dias:30, completo:true, ventas_sin_iva:1041.28, contribucion_productos:167.62, tarifas_cuenta:-92.43, publicidad:-215.69, antes_de_fijos:-140.5, fijos:470, beneficio:-610.5}],
  productos:[], reposicion:[{sku:'FBA0103', stock:29, entrantes:0, ritmo_dia:1.1, dias_cobertura:26, enviar:21, decision:'enviar', explicacion:'Te quedan 26 días.'}],
  mercado:[]
};
const SALUD = {color:'amarillo', resumen:'El cerebro funciona, pero algo falla.', calculado:'2026-12-21T17:00:00Z',
  senales:[{clave:'anuncios', nombre:'Gasto diario de anuncios', color:'amarillo', texto:'Último día descargado: 15-12.'},
           {clave:'diaria', nombre:'Pasada diaria del cerebro', color:'verde', texto:'Ha pasado hace 3 h.'}]};

(async () => {
  const browser = await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
  const ctx = await browser.newContext({timezoneId:'Europe/Madrid'});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const llamadas = {};
  await page.route('https://hqmshjjhzwkuumoiksou.supabase.co/**', async route => {
    const f = route.request().url().split('/rpc/')[1] || '';
    llamadas[f] = (llamadas[f]||0) + 1;
    if(f==='amz_panel_cerebro') return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(DATOS)});
    if(f==='amz_panel_salud') return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(SALUD)});
    return route.fulfill({status:200, contentType:'application/json', body:'[]'});
  });
  await page.goto('file://' + path.resolve(__dirname,'..','index.html'));
  await page.waitForTimeout(700);
  await page.click('.appcard:not(.soon)');
  await page.waitForTimeout(300);
  const visible = () => page.evaluate(()=>document.getElementById('view-panel').innerText);

  console.log('\n1 · Sin sesión ni ficheros');
  await page.evaluate(()=>{ localStorage.removeItem('aresstore_sb_sesion'); go('panel'); });
  await page.waitForTimeout(400);
  let t = await visible();
  check('dice cómo entrar', /Entra para ver tu negocio/.test(t));
  check('no enseña «Estás mirando una estimación»', !/Estás mirando una estimación/.test(t));
  check('no enseña ninguna cifra en euros', !/€\s?0|0\s?€|€0/.test(t), t.match(/.{0,20}€.{0,20}/)?.[0]);
  check('no enseña el aviso EPR de serie', !/Registro EPR pendiente/.test(t));

  console.log('\n2 · Con sesión: datos reales');
  await page.evaluate(()=>{ localStorage.setItem('aresstore_sb_sesion', JSON.stringify({access_token:'tok', refresh_token:'ref', expires_at:Math.floor(Date.now()/1000)+3600})); CEREBRO.cargado=null; CEREBRO.datos=null; go('panel'); });
  await page.waitForTimeout(900);
  t = await visible();
  check('ventas de diciembre 812,40 hasta el día 20', /812,40/.test(t) && /hasta el día 20/.test(t), t.match(/Ventas sin IVA[^\n]*\n[^\n]*/)?.[0]);
  check('beneficio de noviembre −610,50', /610,50/.test(t));
  check('faltan 1.063,67 para el objetivo', /1\.?063,67/.test(t));
  check('atención: la decisión pendiente', /Propongo no volver a comprar FBA0102/.test(t));
  check('atención: el envío de FBA0103', /Manda 21 uds de FBA0103/.test(t));
  check('atención: la señal amarilla del cerebro', /Gasto diario de anuncios/.test(t));
  check('semáforo arriba', await page.evaluate(()=>document.querySelector('#panelVivo #cerebroSemaforo')?.dataset.color)==='amarillo');
  check('el Panel antiguo no se ve (ni estimación ni EPR de serie)', !/Estás mirando una estimación/.test(t) && !/Registro EPR pendiente/.test(t));

  console.log('\n3 · Coherencia con la vista Cerebro');
  const nov = await page.evaluate(()=>[...document.querySelectorAll('#panelVivoMeses tbody tr')].find(r=>/noviembre/.test(r.innerText))?.lastElementChild.innerText);
  await page.evaluate(()=>go('cerebro')); await page.waitForTimeout(500);
  const novC = await page.evaluate(()=>[...document.querySelectorAll('#cerebroCuerpo table tbody tr')].find(r=>/^2026-11/.test(r.innerText))?.lastElementChild.innerText);
  check('noviembre: misma cifra en Panel y Cerebro', nov && nov===novC, nov+' | '+novC);
  check('una sola lectura del servidor para las dos vistas', llamadas.amz_panel_cerebro===1, llamadas.amz_panel_cerebro);

  console.log('\n4 · Solo ficheros, sin sesión');
  await page.evaluate(()=>{ localStorage.removeItem('aresstore_sb_sesion'); window.freshness = ()=>[{age:1, r:{label:'Pedidos'}}]; go('panel'); });
  await page.waitForTimeout(400);
  t = await visible();
  check('aviso «Modo manual»', /Modo manual/.test(t));
  check('y el Panel antiguo se ve debajo', await page.evaluate(()=>document.getElementById('panelKpis').style.display!=='none' && document.getElementById('panelKpis').innerText.length>0));

  check('sin errores de página', errors.length===0, errors.join(' | '));
  await browser.close();
  console.log(fails ? '\n✗ '+fails+' fallos' : '\n✓ panel en vivo: todo bien');
  process.exit(fails?1:0);
})();
