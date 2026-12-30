#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   EN VIVO · lo que el Hub lee de Supabase (src/29-vivo.js)

   Laboratorio (cifras inventadas, «hoy» = 28-nov-2026 a mediodía, Madrid):

   DINERO POR MES Y PAÍS (amz_panel_ventas_dia)
     2026-10 ES · venta      ingreso 100, comisión −15, logística −20, otros −1, 4 uds
               · reembolso  ingreso −25, comisión +3, 1 ud devuelta
               · publicidad otros −10
               · tarifa     logística −5
       ingresos   = 100 − 25                       =  75,00
       amazon     = (−15 −20 −1) + 3 + (−5)        = −38,00   (sin la publicidad)
       publicidad = −10,00
       neto       = 75 − 38 − 10                   =  27,00
       uds netas  = 4 − 1                          =   3
     2026-10 IT · venta ingreso 50, comisión −7,5, logística −10 → neto 32,50
     2026-11 ES · venta ingreso 10                               → neto 10,00
     Orden: el mes más reciente primero; dentro del mes, por país.
     LA TRAMPA: si la publicidad se sumase dentro de «amazon», amazon saldría
     −48 y el neto seguiría 27. La prueba mira las dos columnas por separado.

   PEDIDOS (amz_panel_pedidos_dia) · 7 días = desde 22-nov; 30 días = desde 30-oct
     28-nov FBA0500 Shipped  2 uds 40 €   → 7 y 30
     22-nov FBA0500 Pending  1 ud  20 €   → 7 y 30 (borde de 7 días)
     21-nov FBA0500 Shipped  3 uds 60 €   → solo 30
     30-oct FBA0103 Shipped  1 ud  15 €   → 30 (borde de 30 días)
     29-oct FBA0103 Shipped  5 uds 75 €   → fuera
     27-nov FBA0103 Canceled 4 uds        → fuera (cancelado)
     26-nov FBA0111 Pending  2 uds SIN PRECIO (null) → cuentan en 7 y 30 días;
                                            importe 0 y 2 uds «sin precio»
       FBA0500: 7 días 3, 30 días 6, 120 €;  FBA0103: 0 / 1, 15 €
       total: 7 días 5, 30 días 9, 135 € y 2 uds pendientes sin precio

   STOCK (amz_panel_inventario): FBA0500 116/28, FBA0103 30/2, FBA0999 10/0
       disponibles 156, 3 SKU

   FRESCURA: inventario ok hoy (0 días, verde); pedidos ok hace 3 días (rojo);
             informe con error (rojo).

   PORTADA (vivoNegocio y vivoNotas), periodo 25-oct → 23-nov:
     margen FBA0500 ES: ingresos 200, margen 73,20 (200 − 30 − 60 − 2 − 10 × 3,48)
     FBA0101 ES: ingresos 50, SIN COSTE → no suma margen
     ventas del periodo: tarifa de cuenta −20 (10-nov), publicidad −40 (15-nov);
       una publicidad de −999 el 1-oct queda FUERA del periodo
     fijos: 470 activo; uno de 100 que acabó el 1-ene-2026 NO cuenta
       ingresos 250 · margen 73,20 · cuenta −20 · publicidad −40 · fijos 470
       neto = 73,20 − 20 − 40 − 470 = −456,80
       % neto = −456,80 / 250 = −182,7 %      → nota 0 (tramo −15 %…+15 %)
       TACOS  = 40 / 250 = 16 %                → nota (0,30 − 0,16)/(0,30 − 0,09) × 10 = 6,7
     cobertura: FBA0500 «> 120 días» = 5; FBA0103 «ok» = 10 → 7,5
     datos al día: inventario sí, pedidos no → 5
     nota global = (0 + 6,7 + 7,5 + 5) / 4 = 4,8

   LIQUIDACIÓN (vivoLiquidacion):
     FBA0111: acción 30 «8,99 → 7,99 € (−20 % sobre 9,99)» y acción 78
       «Precio 7,99 → 5,99 €», las dos ejecutadas → precio actual 5,99 (la más reciente)
       stock 50 (las 10 reservadas no cuentan: ya están vendidas); pedidos 27-nov 2 uds 11,98 € (cuentan) y 26-nov 1 ud
       (antes del inicio, no cuenta) → 2 vendidas, 11,98 €
     FBANS0105: acción 91 «aprobada», no ejecutada → precio «—» (null)
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';
const { chromium } = require('playwright');
const path = require('path');

let fails = 0;
const check = (label, cond, extra) => {
  if(!cond) fails++;
  console.log('  ' + (cond?'OK   ':'FALLO') + ' ' + label + (extra!==undefined ? '  → ' + extra : ''));
};
const near = (a,b)=> typeof a==='number' && Math.abs(a-b) < 0.005;

const VENTAS = [
  {dia:'2026-10-05', pais:'ES', sku:'FBA0500', tipo:'venta', unidades:4, ingreso:100, iva:21, comision:-15, logistica:-20, otros:-1},
  {dia:'2026-10-09', pais:'ES', sku:'FBA0500', tipo:'reembolso', unidades:1, ingreso:-25, iva:-5.25, comision:3, logistica:0, otros:0},
  {dia:'2026-10-15', pais:'ES', sku:null, tipo:'publicidad', unidades:0, ingreso:0, iva:0, comision:0, logistica:0, otros:-10},
  {dia:'2026-10-20', pais:'ES', sku:null, tipo:'tarifa', unidades:0, ingreso:0, iva:0, comision:0, logistica:-5, otros:0},
  {dia:'2026-10-07', pais:'IT', sku:'FBA0500', tipo:'venta', unidades:2, ingreso:50, iva:11, comision:-7.5, logistica:-10, otros:0},
  {dia:'2026-11-02', pais:'ES', sku:'FBA0103', tipo:'venta', unidades:1, ingreso:10, iva:2.1, comision:0, logistica:0, otros:0}];
const PEDIDOS = [
  {dia:'2026-11-28', pais:'ES', sku:'FBA0500', estado:'Shipped', pedidos:2, unidades:2, importe:40},
  {dia:'2026-11-22', pais:'ES', sku:'FBA0500', estado:'Pending', pedidos:1, unidades:1, importe:20},
  {dia:'2026-11-21', pais:'ES', sku:'FBA0500', estado:'Shipped', pedidos:3, unidades:3, importe:60},
  {dia:'2026-10-30', pais:'ES', sku:'FBA0103', estado:'Shipped', pedidos:1, unidades:1, importe:15},
  {dia:'2026-10-29', pais:'ES', sku:'FBA0103', estado:'Shipped', pedidos:5, unidades:5, importe:75},
  {dia:'2026-11-27', pais:'ES', sku:'FBA0103', estado:'Canceled', pedidos:1, unidades:4, importe:0},
  {dia:'2026-11-26', pais:'ES', sku:'FBA0111', estado:'Pending', pedidos:2, unidades:2, importe:null}];
const INVENTARIO = [
  {fecha_foto:'2026-11-28', sku:'FBA0500', asin:'B0DJCCM1D6', disponibles:116, reservadas:28, entrantes:0, no_vendibles:0},
  {fecha_foto:'2026-11-28', sku:'FBA0103', asin:'B0D7CSXHQJ', disponibles:30, reservadas:2, entrantes:0, no_vendibles:0},
  {fecha_foto:'2026-11-28', sku:'FBA0999', asin:'B0XXXXXXXX', disponibles:10, reservadas:0, entrantes:0, no_vendibles:5}];
const INGESTAS = [
  {id_hub:'inventario', estado:'ok', cuando:'2026-11-28T05:17:00Z', mercados:['ES']},
  {id_hub:'pedidos', estado:'ok', cuando:'2026-11-25T05:17:00Z', mercados:['ES']},
  {id_hub:'informe:X', estado:'error', cuando:'2026-11-27T06:00:00Z', mercados:['ES']}];
const MARGEN = [
  {sku:'FBA0500', pais:'ES', unidades:10, ingreso:200, comision:-30, logistica:-60, otros:-2, coste_unidad:3.48, coste_producto:34.80, margen:73.20, sin_coste:false},
  {sku:'FBA0101', pais:'ES', unidades:4, ingreso:50, comision:-7, logistica:-12, otros:0, coste_unidad:null, coste_producto:null, margen:null, sin_coste:true},
  {sku:'FBA0127', pais:'DE', unidades:-1, ingreso:-11.24, comision:1.47, logistica:0, otros:0, coste_unidad:2.3, coste_producto:-2.30, margen:-7.47, sin_coste:false}];
const VENTAS_P = [
  {dia:'2026-11-10', pais:'ES', sku:'(cuenta)', tipo:'tarifa', unidades:0, ingreso:0, comision:0, logistica:-20, otros:0},
  {dia:'2026-11-15', pais:'ES', sku:null, tipo:'publicidad', unidades:0, ingreso:0, comision:0, logistica:0, otros:-40},
  {dia:'2026-11-12', pais:'ES', sku:'FBA0500', tipo:'venta', unidades:3, ingreso:60, comision:-9, logistica:-18, otros:0},
  {dia:'2026-10-01', pais:'ES', sku:null, tipo:'publicidad', unidades:0, ingreso:0, comision:0, logistica:0, otros:-999}];
const FIJOS = [{concepto:'Fijos', importe_mes:470, desde:'2025-10-01', hasta:null},
               {concepto:'Viejo', importe_mes:100, desde:'2025-01-01', hasta:'2026-01-01'}];
const COBERTURA = [
  {sku:'FBA0500', stock:144, ventas_30:27, dias:160, bandera:'> 120 días', ritmo_hasta:'2026-11-23'},
  {sku:'FBA0103', stock:32, ventas_30:12, dias:80, bandera:'ok', ritmo_hasta:'2026-11-23'},
  {sku:'FBA0999', stock:15, ventas_30:0, dias:null, bandera:'sin ventas', ritmo_hasta:'2026-11-23'}];
const EFECTO = [{id:37, decidido:'2026-11-27', modulo:'auditor', sku:'FBA0500', accion:'Título nuevo', estado:'ejecutada',
  antes_7:4, despues_7:null, antes_14:8, despues_14:null, antes_30:16, despues_30:null}];
const RECOM_LIQ = [
  {id:30, sku:'FBA0111', modulo:'precios', estado:'ejecutada', accion:'Liquidación semana 1 completa: 8,99 → 7,99 € (−20 % sobre 9,99)', creada:'2026-11-27T00:07:00Z'},
  {id:78, sku:'FBA0111', modulo:'precio', estado:'ejecutada', accion:'Precio 7,99 → 5,99 €', creada:'2026-11-28T10:15:00Z'},
  {id:91, sku:'FBANS0105', modulo:'precio', estado:'aprobada', accion:'Bajar precio de oferta 11,99 → 7,49 €', creada:'2026-11-28T10:15:00Z'}];
const PEDIDOS_LIQ = [
  {dia:'2026-11-27', sku:'FBA0111', estado:'Shipped', unidades:2, importe:11.98},
  {dia:'2026-11-26', sku:'FBA0111', estado:'Shipped', unidades:1, importe:7.99}];
const INV_LIQ = [{sku:'FBA0111', disponibles:50, reservadas:10}];
const RECOM = [{id:7, creada:'2026-11-28T09:00:00Z', modulo:'auditor', sku:'FBA0500', pais:'ES',
  accion:'<img src=x onerror=alert(1)> título', estado:'ejecutada'}];

(async () => {
  const browser = await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
  const ctx = await browser.newContext({timezoneId:'Europe/Madrid'});
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00+01:00'));   // «hoy» del laboratorio: sin esto la suite caducaba a los 30 días
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const llamadas = [];
  let modo = 'ok';
  await page.route('https://hqmshjjhzwkuumoiksou.supabase.co/**', async route => {
    const url = route.request().url(); const h = route.request().headers();
    llamadas.push({url, apikey:h['apikey'], auth:h['authorization']||''});
    if(modo==='denegado') return route.fulfill({status:403, contentType:'application/json', body:'{"code":"42501","message":"acceso denegado"}'});
    const f = url.split('/rpc/')[1] || '';
    const body = {amz_panel_ventas_dia:VENTAS, amz_panel_pedidos_dia:PEDIDOS, amz_panel_inventario:INVENTARIO,
                  amz_panel_recomendaciones:RECOM, amz_panel_ingestas:INGESTAS, amz_panel_margen_sku:MARGEN,
                  amz_panel_cobertura:COBERTURA, amz_panel_efecto_decisiones:EFECTO, amz_panel_gastos_fijos:FIJOS}[f];
    return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(body||[])});
  });
  const hub = []; let renueva = 200;
  await page.route('https://delrtxytlntzpwobycad.supabase.co/**', async route => {
    const url = route.request().url(), b = JSON.parse(route.request().postData()||'{}'); hub.push({url, b});
    if(/\/verify/.test(url)) return b.token_hash==='bueno' && b.type==='magiclink'
      ? route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({access_token:'tokA', refresh_token:'tokR', expires_in:3600})})
      : route.fulfill({status:403, contentType:'application/json', body:'{"error_code":"otp_expired"}'});
    if(/refresh_token/.test(url)) return route.fulfill({status:renueva, contentType:'application/json', body:renueva===200?'{"access_token":"tokN","refresh_token":"refN","expires_in":3600}':'{}'});
    return route.fulfill({status:204, body:''});
  });
  await page.goto('file://' + path.resolve(__dirname,'..','index.html'));
  await page.waitForTimeout(700);
  await page.click('.appcard:not(.soon)');
  await page.waitForTimeout(300);

  console.log('\n1 · Cálculos puros');
  const r = await page.evaluate(([V,P,I,G])=>{
    const hoy = new Date(2026,10,28,12,0,0);
    return {me:vivoDineroPorMes(V), pe:vivoPedidos(P,hoy), st:vivoStock(I), fr:vivoFrescura(G,hoy)};
  }, [VENTAS, PEDIDOS, INVENTARIO, INGESTAS]);
  const es10 = r.me.filter(a=>a.mes==='2026-10'&&a.pais==='ES')[0]||{};
  check('ES oct · ingresos 75,00', near(es10.ingresos,75), es10.ingresos);
  check('ES oct · amazon −38,00 (sin publicidad)', near(es10.amazon,-38), es10.amazon);
  check('ES oct · publicidad −10,00', near(es10.publicidad,-10), es10.publicidad);
  check('ES oct · neto 27,00', near(es10.neto,27), es10.neto);
  check('ES oct · 3 uds netas', es10.unidades===3, es10.unidades);
  const it10 = r.me.filter(a=>a.mes==='2026-10'&&a.pais==='IT')[0]||{};
  check('IT oct · neto 32,50', near(it10.neto,32.5), it10.neto);
  check('orden: noviembre primero', r.me[0] && r.me[0].mes==='2026-11', r.me.map(a=>a.mes+a.pais).join(','));
  const s500 = r.pe.skus.filter(s=>s.sku==='FBA0500')[0]||{}, s103 = r.pe.skus.filter(s=>s.sku==='FBA0103')[0]||{};
  check('FBA0500 · 7 días 3 uds (borde del 22 incluido)', s500.u7===3, s500.u7);
  check('FBA0500 · 30 días 6 uds, 120 €', s500.u30===6 && near(s500.importe30,120), s500.u30+' / '+s500.importe30);
  check('FBA0103 · 30 días 1 ud (borde 30-oct dentro, 29-oct fuera, cancelado fuera)', s103.u30===1 && s103.u7===0, s103.u7+' / '+s103.u30);
  check('pendientes sin precio · 2 uds de FBA0111 (sin precio)', r.pe.total.sinPrecio30===2, r.pe.total.sinPrecio30);
  check('total · 7 días 5, 30 días 9 (con las 2 pendientes), 135 €', r.pe.total.u7===5 && r.pe.total.u30===9 && near(r.pe.total.importe30,135),
        r.pe.total.u7+' / '+r.pe.total.u30+' / '+r.pe.total.importe30);
  check('último pedido 28-nov', r.pe.total.ultimoDia==='2026-11-28', r.pe.total.ultimoDia);
  check('stock · 156 disponibles, 3 SKU', r.st.disponibles===156 && r.st.skus===3, r.st.disponibles+' / '+r.st.skus);
  check('stock · FBA0500 116 disp. 28 res.', r.st.clave.FBA0500 && r.st.clave.FBA0500.disponibles===116 && r.st.clave.FBA0500.reservadas===28);
  const fr = {}; r.fr.forEach(f=>fr[f.fuente]=f);
  check('frescura · inventario de hoy en verde', fr.inventario && fr.inventario.vieja===false && fr.inventario.dias===0);
  check('frescura · pedidos de hace 3 días en rojo', fr.pedidos && fr.pedidos.vieja===true && fr.pedidos.dias===3);
  check('frescura · informe con error en rojo', fr['informe:X'] && fr['informe:X'].vieja===true);

  console.log('\n1b · Portada: negocio, notas y liquidación');
  const q = await page.evaluate(([M,V,F,C,G,R,P,I])=>{
    const hoy = new Date(2026,10,28,12,0,0);
    const neg = vivoNegocio({margen:M.filter(m=>m.sku!=='FBA0127'), ventas:V, fijos:F, margenDesde:'2026-10-25', margenHasta:'2026-11-23'});
    const notas = vivoNotas(neg, C, vivoFrescura(G, hoy));
    return {neg, notas, liq:vivoLiquidacion(R,P,I), px:vivoPrecioDeAccion('Liquidación semana 1 completa: 8,99 → 7,99 € (−20 % sobre 9,99)')};
  }, [MARGEN, VENTAS_P, FIJOS, COBERTURA, INGESTAS, RECOM_LIQ, PEDIDOS_LIQ, INV_LIQ]);
  check('ingresos 250 (con y sin coste)', near(q.neg.ingresos,250), q.neg.ingresos);
  check('margen solo de SKU con coste: 73,20', near(q.neg.margenCC,73.2), q.neg.margenCC);
  check('FBA0101 listado como sin coste (50 €)', q.neg.sinCoste.join()==='FBA0101' && near(q.neg.ingresosSinCoste,50));
  check('tarifas de cuenta −20', near(q.neg.cuenta,-20), q.neg.cuenta);
  check('publicidad −40 (la de −999 del 1-oct fuera)', near(q.neg.publicidad,-40), q.neg.publicidad);
  check('fijos 470 (el que acabó en enero no cuenta)', near(q.neg.fijos,470), q.neg.fijos);
  check('neto −456,80', near(q.neg.neto,-456.8), q.neg.neto);
  const nota = k => (q.notas.indicadores.filter(o=>o.indicador===k)[0]||{}).nota;
  check('nota margen neto 0', nota('Margen neto')===0, nota('Margen neto'));
  check('nota TACOS 6,7', nota('Publicidad (TACOS)')===6.7, nota('Publicidad (TACOS)'));
  check('nota cobertura 7,5', nota('Cobertura FBA0500 y FBA0103')===7.5, nota('Cobertura FBA0500 y FBA0103'));
  check('nota datos al día 5', nota('Datos al día')===5, nota('Datos al día'));
  check('nota global 4,8', q.notas.global===4.8, q.notas.global);
  check('cada nota enseña su regla', q.notas.indicadores.every(o=>o.regla && o.regla.length>10));
  check('precio leído de la acción: 7,99', near(q.px,7.99), q.px);
  const l111 = q.liq.filter(l=>l.sku==='FBA0111')[0], lns = q.liq.filter(l=>l.sku==='FBANS0105')[0];
  check('FBA0111 precio actual 5,99 (la acción más reciente)', l111 && near(l111.precio,5.99), l111&&l111.precio);
  check('FBA0111 stock 50 sin reservadas, 2 vendidas, 11,98 € (el 26-nov no cuenta)', l111 && l111.stock===50 && l111.vendidas===2 && near(l111.importe,11.98));
  check('FBANS0105 sin precio: la acción solo está aprobada', lns && lns.precio===null);
  check('los 9 SKU declarados salen', q.liq.length===9, q.liq.length);

  console.log('\n2 · Sin sesión: no se pide nada a Supabase');
  await page.evaluate(()=>{ localStorage.removeItem('aresstore_hub_sesion'); VIVO.datos=null; VIVO.cargado=null; VIVO.error=''; VIVO.aviso=''; go('vivo'); });
  await page.waitForTimeout(300);
  const sinSesion = await page.evaluate(()=>document.getElementById('vivoCuerpo').innerText);
  check('ofrece «Entrar» con el Hub, sin contraseña ni enlace por correo', /sesión del Arestora Hub/.test(sinSesion) && !/Mandarme el enlace/.test(sinSesion) && await page.locator('#vivoCuerpo input').count()===0);
  check('ninguna llamada a las funciones sin sesión', llamadas.filter(l=>/\/rpc\//.test(l.url)).length===0, llamadas.length);

  console.log('\n2b · Acceso caducado');
  await page.evaluate(async()=>{ location.hash='#acceso=viejo&v=vivo'; vivoLeerRetorno(); await VIVO.entrando; renderVivo(); });
  const mal = await page.evaluate(()=>({t:document.getElementById('vivoCuerpo').innerText, s:localStorage.getItem('aresstore_hub_sesion'), h:location.hash}));
  check('lo dice, no guarda sesión y limpia la dirección', /No se ha podido abrir/.test(mal.t) && !mal.s && mal.h==='#gestion/vivo', mal.h);

  console.log('\n2c · Renovación de la sesión');
  const caducada = JSON.stringify({access_token:'v', refresh_token:'r', expires_at:1});
  hub.length = 0;
  const dos = await page.evaluate(async c=>{ localStorage.setItem('aresstore_hub_sesion', c); return Promise.all([vivoToken(), vivoToken()]); }, caducada);
  check('dos peticiones a la vez renuevan una sola vez', dos[0]==='tokN' && dos[1]==='tokN' && hub.length===1, hub.length);
  renueva = 503;
  const c503 = await page.evaluate(async c=>{ localStorage.setItem('aresstore_hub_sesion', c); await vivoToken(); return !!vivoSesion(); }, caducada);
  check('un fallo del servidor no cierra la sesión', c503===true);
  renueva = 400;
  const c400 = await page.evaluate(async c=>{ localStorage.setItem('aresstore_hub_sesion', c); await vivoToken(); return !!vivoSesion(); }, caducada);
  check('si el Hub la rechaza, se olvida', c400===false);
  await page.evaluate(()=>{ VIVO.datos=null; VIVO.cargado=null; VIVO.error=''; VIVO.aviso=''; });
  llamadas.length = 0;

  console.log('\n3 · Vuelta del Hub y lectura');
  await page.evaluate(async()=>{ location.hash = '#acceso=bueno&v=vivo';
    vivoLeerRetorno(); go('vivo'); });
  await page.waitForTimeout(800);
  const ses = await page.evaluate(()=>({s:JSON.parse(localStorage.getItem('aresstore_hub_sesion')||'null'), h:location.hash}));
  check('guarda la sesión del Hub', ses.s && ses.s.access_token==='tokA' && ses.s.refresh_token==='tokR');
  check('limpia el acceso de la barra de direcciones', ses.h==='#gestion/vivo', ses.h);
  const rpc = llamadas.filter(l=>/\/rpc\//.test(l.url));
  check('pide las 9 funciones', rpc.length===9, rpc.map(l=>l.url.split('/rpc/')[1]).join(','));
  check('con la clave publicable, nunca service_role', rpc.every(l=>/^sb_publishable_/.test(l.apikey||'')), rpc[0]&&rpc[0].apikey);
  check('con el token de la sesión', rpc.every(l=>l.auth==='Bearer tokA'));
  const txt = await page.evaluate(()=>document.getElementById('vivoCuerpo').innerText);
  check('pinta el stock 156', /156/.test(txt));
  check('avisa de las uds pendientes sin precio', /falta el precio de 2 uds pendientes/.test(txt));
  check('portada con nota global', /El negocio en números · nota/.test(txt));
  check('decimales con coma (nota y TACOS), nunca con punto', !/nota \d+\.\d/.test(txt) && !/TACOS \d+\.\d/.test(txt), (txt.match(/TACOS [^ ]+/)||[''])[0]);
  const fila127 = await page.evaluate(()=>{ const tr=[...document.querySelectorAll('#vivoCuerpo tr')].find(r=>/FBA0127/.test(r.innerText)&&/DE/.test(r.innerText)); return tr?tr.innerText:''; });
  check('€/ud no sale positivo con unidades netas negativas (FBA0127 DE)', /—\s*$/.test(fila127.trim()), fila127.replace(/\s+/g,' '));
  check('margen por SKU marca «sin coste»', /sin coste/.test(txt));
  check('dice que el gasto del reposicionamiento no está en Supabase', /no está en Supabase/.test(txt));
  check('pinta «Neto antes de coste» y no «beneficio» como cifra', /Neto antes de coste/.test(txt));
  check('dice la fecha de corte del dinero (2026-11-02)', /hasta el 2026-11-02/.test(txt));
  check('dice que los pedidos son solo de España', /Solo España/.test(txt));
  const inyectado = await page.evaluate(()=>document.querySelectorAll('#vivoCuerpo img').length);
  check('el texto de la bandeja se escapa (sin <img> inyectado)', inyectado===0, inyectado);
  const html = await page.evaluate(()=>document.documentElement.outerHTML);
  check('index.html no lleva ninguna clave service_role', !/service_role/.test(html));

  console.log('\n4 · Sesión de otro usuario: permiso denegado');
  modo = 'denegado';
  await page.evaluate(()=>{ VIVO.datos=null; VIVO.cargado=null; VIVO.error=''; return vivoCargar(); });
  await page.waitForTimeout(300);
  const den = await page.evaluate(()=>({t:document.getElementById('vivoCuerpo').innerText, d:VIVO.datos}));
  check('dice que la sesión no tiene permiso', /no tiene permiso/.test(den.t));
  check('no deja datos en pantalla', den.d===null && !/156/.test(den.t));

  check('sin errores de página', errors.length===0, errors.join(' | '));
  await browser.close();
  console.log('\n' + (fails ? '✗ ' + fails + ' FALLO' : '✓ todo correcto'));
  process.exit(fails ? 1 : 0);
})();
