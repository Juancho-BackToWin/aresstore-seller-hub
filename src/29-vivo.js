/* ═══════════════════════════════════════════════════════════════════════════
   EN VIVO · el Hub lee Supabase (fase 3 de docs/ESTADO-DATOS.md)

   QUÉ RESPONDE. «¿Qué dicen hoy los datos que ya recogen los agentes?»: stock
   de la última foto, pedidos de España de los últimos 7 y 30 días, el dinero
   por mes y país hasta donde llega el informe de transacciones, la bandeja de
   decisiones y lo fresca que está cada fuente.

   QUÉ NO HACE (y lo dice en pantalla):
   · No resta el coste de producto: en Supabase solo hay 4 costes confirmados.
     La cifra es «neto antes de coste de producto», no beneficio.
   · Los pedidos por API son solo de España; el stock es el pool europeo. No
     calcula cobertura con esas dos cosas juntas: saldría un número creíble y
     falso (el stock de cuatro países entre las ventas de uno).
   · El dinero se corta en la última fecha de `amz_ventas_linea` (hoy, 23-nov).
     Lo posterior no se inventa.
   · No sustituye a la importación manual: los módulos de siempre siguen
     leyendo de este navegador. Esta vista es aparte.

   SEGURIDAD. Se entra con la sesión del Arestora Hub (30-dic): sin contraseña
   ni correo propios. El Hub da un acceso de un solo uso, esta app lo canjea por
   una sesión del Hub y la guarda en este navegador. Los datos se piden a la
   función `seller-panel`, que comprueba en el servidor que la cuenta es la del
   titular y solo deja llamar a las funciones `amz_panel_*` de su lista. Aquí
   solo hay claves PUBLICABLES (hechas para ir en el navegador).
   ═══════════════════════════════════════════════════════════════════════════ */

const VIVO = {
  url:'https://hqmshjjhzwkuumoiksou.supabase.co/functions/v1/seller-panel',
  clave:'sb_publishable_gzfv2xmn5WcAvH0-hMoPvg_5ulMv_pl',
  hubAuth:'https://delrtxytlntzpwobycad.supabase.co/auth/v1',
  hubClave:'sb_publishable_UsGBFvpGbt7JGtQ2Fbno8g_XQ1OWRsM',
  hubEntrar:'https://arestora-hub.vercel.app/entrar-seller.html',
  claveSesion:'aresstore_hub_sesion', claveIntento:'aresstore_intento',
  entrando:null, renovando:null,
  datos:null, cargado:null, cargando:false, error:'', aviso:'',
  SKUS_CLAVE:['FBA0500','FBA0103']
};

/* ── Fechas en hora local (misma regla que iso() de 12-datos) ─────────────── */
function vivoDia(d){
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function vivoHace(hoy, n){ const d=new Date(hoy.getTime()); d.setHours(12,0,0,0); d.setDate(d.getDate()-n); return vivoDia(d); }
function vivoNum(x){ const n=Number(x); return isFinite(n)?n:0; }
function vivoR2(x){ return Math.round(x*100)/100; }

/* ── Cálculos puros (los prueba tests/vivo.test.js) ──────────────────────────
   Dinero por mes y país desde amz_panel_ventas_dia.
   · ingresos      = Σ ingreso (sin IVA) de todas las filas (ventas y reembolsos)
   · amazon        = Σ comisión + logística + otros, SALVO las filas de tipo
                     «publicidad» (que van aparte)
   · publicidad    = Σ otros de las filas de tipo «publicidad»
   · neto          = ingresos + amazon + publicidad  (= liquidado − IVA)
   Los costes vienen en negativo en el informe; aquí se respetan los signos. */
function vivoDineroPorMes(filas){
  const m = {};
  (filas||[]).forEach(f=>{
    const mes = String(f.dia||'').slice(0,7), pais = f.pais||'—';
    if(!mes) return;
    const k = mes+'|'+pais;
    const a = m[k] || (m[k] = {mes, pais, ingresos:0, amazon:0, publicidad:0, unidades:0, neto:0});
    const ing = vivoNum(f.ingreso), com = vivoNum(f.comision), log = vivoNum(f.logistica), otr = vivoNum(f.otros);
    a.ingresos += ing;
    if(f.tipo==='publicidad'){ a.publicidad += com+log+otr; }
    else { a.amazon += com+log+otr; }
    if(f.tipo==='venta') a.unidades += vivoNum(f.unidades);
    if(f.tipo==='reembolso') a.unidades -= Math.abs(vivoNum(f.unidades));
  });
  return Object.values(m).map(a=>{
    a.ingresos=vivoR2(a.ingresos); a.amazon=vivoR2(a.amazon); a.publicidad=vivoR2(a.publicidad);
    a.neto=vivoR2(a.ingresos+a.amazon+a.publicidad); return a;
  }).sort((x,y)=> x.mes===y.mes ? (x.pais<y.pais?-1:1) : (x.mes<y.mes?1:-1));
}

/* Pedidos de los últimos 7 y 30 días (hoy incluido), sin cancelados. */
function vivoPedidos(filas, hoy){
  const d7 = vivoHace(hoy,6), d30 = vivoHace(hoy,29);
  const porSku = {}, tot = {u7:0,u30:0,importe30:0,pedidos30:0,ultimoDia:null,sinPrecio30:0};
  (filas||[]).forEach(f=>{
    if(f.estado==='Canceled') return;
    const dia = String(f.dia||'');
    if(!tot.ultimoDia || dia>tot.ultimoDia) tot.ultimoDia = dia;
    if(dia < d30) return;
    const s = porSku[f.sku] || (porSku[f.sku] = {sku:f.sku, u7:0, u30:0, importe30:0});
    const u = vivoNum(f.unidades);
    s.u30 += u; s.importe30 += vivoNum(f.importe); tot.u30 += u; tot.importe30 += vivoNum(f.importe);
    tot.pedidos30 += vivoNum(f.pedidos);
    if(dia >= d7){ s.u7 += u; tot.u7 += u; }
    /* Amazon no da precio a un pedido pendiente: esas unidades cuentan, pero
       su importe todavía no. Se dice cuántas son para que el importe no pase
       por completo. */
    if(u > 0 && (f.importe===null || f.importe===undefined)) tot.sinPrecio30 += u;
  });
  tot.importe30 = vivoR2(tot.importe30);
  return {total:tot, skus:Object.values(porSku).map(s=>(s.importe30=vivoR2(s.importe30),s))
                                 .sort((a,b)=>b.u30-a.u30)};
}

/* Stock de la última foto: total y los dos SKU que se conservan. */
function vivoStock(filas){
  const r = {fecha:null, skus:0, disponibles:0, reservadas:0, entrantes:0, no_vendibles:0, clave:{}};
  (filas||[]).forEach(f=>{
    r.fecha = f.fecha_foto || r.fecha; r.skus++;
    r.disponibles += vivoNum(f.disponibles); r.reservadas += vivoNum(f.reservadas);
    r.entrantes += vivoNum(f.entrantes); r.no_vendibles += vivoNum(f.no_vendibles);
    if(VIVO.SKUS_CLAVE.indexOf(f.sku)>=0) r.clave[f.sku] = {
      disponibles:vivoNum(f.disponibles), reservadas:vivoNum(f.reservadas), entrantes:vivoNum(f.entrantes)};
  });
  return r;
}

/* Frescura: días desde la última ingesta buena de cada fuente. */
function vivoFrescura(ingestas, hoy){
  return (ingestas||[]).map(g=>{
    const t = new Date(g.cuando); const dias = Math.floor((hoy - t)/86400000);
    return {fuente:g.id_hub, estado:g.estado, cuando:g.cuando, dias,
            vieja: g.estado!=='ok' || ((g.id_hub==='inventario'||g.id_hub==='pedidos') && dias>=2)};
  }).sort((a,b)=> a.fuente<b.fuente?-1:1);
}

/* ── Portada: el negocio en números (fase 4) ────────────────────────────────
   Todo con los 30 días que acaban en el último día de transacciones (D.margenHasta).
   · margenCC   = Σ margen de los SKU CON coste (ingreso + comisión + logística +
                  otros − unidades × coste). Los SKU sin coste no suman margen:
                  la cifra es conservadora y lo dice.
   · cuenta     = Σ (ingreso + comisión + logística + otros) de las filas sin SKU
                  o con '(cuenta)' que no son publicidad (almacenaje, tarifas…)
   · publicidad = Σ (comisión + logística + otros) de las filas «publicidad»
   · fijos      = gastos fijos activos (€/mes) × 30/30
   · neto       = margenCC + cuenta + publicidad − fijos
   · pctNeto    = neto / ingresos de todos los SKU;  tacos = −publicidad / ingresos */
function vivoNegocio(D){
  const desde = D.margenDesde, hasta = D.margenHasta;
  let ing=0, ingSC=0, margenCC=0; const sinCoste=[];
  (D.margen||[]).forEach(m=>{
    ing += vivoNum(m.ingreso);
    if(m.sin_coste){ ingSC += vivoNum(m.ingreso); if(sinCoste.indexOf(m.sku)<0) sinCoste.push(m.sku); }
    else margenCC += vivoNum(m.margen);
  });
  let cuenta=0, publicidad=0;
  (D.ventas||[]).forEach(f=>{
    if(!f.dia || f.dia < desde || f.dia > hasta) return;
    const fees = vivoNum(f.comision)+vivoNum(f.logistica)+vivoNum(f.otros);
    if(f.tipo==='publicidad') publicidad += fees;
    else if(!f.sku || f.sku==='(cuenta)') cuenta += vivoNum(f.ingreso) + fees;
  });
  const fijos = (D.fijos||[]).filter(g=>!g.hasta || g.hasta >= hasta).reduce((a,g)=>a+vivoNum(g.importe_mes),0);
  const neto = margenCC + cuenta + publicidad - fijos;
  return {desde, hasta, ingresos:vivoR2(ing), ingresosSinCoste:vivoR2(ingSC), sinCoste,
          margenCC:vivoR2(margenCC), cuenta:vivoR2(cuenta), publicidad:vivoR2(publicidad),
          fijos:vivoR2(fijos), neto:vivoR2(neto),
          pctNeto: ing ? neto/ing : null, tacos: ing ? -publicidad/ing : null};
}

function vivoComa(n){ return n===null||n===undefined ? '—' : String(n).replace('.', ','); }
function vivoPct(x){ return x===null ? '—' : vivoComa(Math.round(x*1000)/10)+' %'; }
function vivoTramo(x, cero, diez){ /* lineal: en `cero` vale 0, en `diez` vale 10 */
  if(x===null || !isFinite(x)) return null;
  const n = (x - cero) / (diez - cero) * 10;
  return Math.round(Math.max(0, Math.min(10, n))*10)/10;
}
function vivoNotaCobertura(b){ return b==='ok'?10 : b==='> 120 días'?5 : b==='< 28 días'?2 : 0; }

function vivoNotas(neg, cobertura, frescura){
  const out = [];
  out.push({indicador:'Margen neto', valor: vivoPct(neg.pctNeto),
    nota: vivoTramo(neg.pctNeto, -0.15, 0.15), regla:'−15 % = 0 · 0 % = 5 · +15 % (objetivo de las normas) = 10'});
  out.push({indicador:'Publicidad (TACOS)', valor: vivoPct(neg.tacos),
    nota: vivoTramo(neg.tacos, 0.30, 0.09), regla:'≥ 30 % = 0 · ≤ 9 % (tope de los paños) = 10'});
  const clave = (cobertura||[]).filter(c=>VIVO.SKUS_CLAVE.indexOf(c.sku)>=0);
  out.push({indicador:'Cobertura FBA0500 y FBA0103',
    valor: clave.map(c=>c.sku+' '+(c.dias===null?'—':c.dias+' d')).join(' · ')||'—',
    nota: clave.length ? Math.round(clave.reduce((a,c)=>a+vivoNotaCobertura(c.bandera),0)/clave.length*10)/10 : null,
    regla:'28-120 días = 10 · > 120 = 5 · < 28 = 2 · sin stock o sin ventas = 0 (N10)'});
  const f2 = (frescura||[]).filter(f=>f.fuente==='inventario'||f.fuente==='pedidos');
  out.push({indicador:'Datos al día', valor: f2.map(f=>f.fuente+' '+f.dias+' d').join(' · ')||'—',
    nota: f2.length ? Math.round(f2.filter(f=>!f.vieja).length/f2.length*100)/10 : null,
    regla:'cada fuente diaria recogida hoy o ayer = 10; si no, 0; se promedia'});
  const val = out.filter(o=>o.nota!==null);
  return {indicadores:out, global: val.length ? Math.round(val.reduce((a,o)=>a+o.nota,0)/val.length*10)/10 : null};
}

/* Liquidación: SKU declarados (AGENTES §3), precio de la última acción de
   precio ejecutada, stock y lo vendido en España desde el inicio (27-nov). */
const VIVO_LIQ = ['FBA0111','FBA0112','FBA0115','FBA0120','FBA0122','FBASPB0105','FBASPB0108','FBASPB0110','FBANS0105'];
const VIVO_LIQ_INICIO = '2026-11-27';
function vivoPrecioDeAccion(txt){
  const m = String(txt||'').match(/→\s*([0-9]+(?:[.,][0-9]+)?)\s*€/g);
  if(!m) return null;
  return parseFloat(m[m.length-1].replace(/[^0-9.,]/g,'').replace(',','.'));
}
function vivoLiquidacion(recom, pedidos, inventario){
  return VIVO_LIQ.map(sku=>{
    const filas = (recom||[]).filter(r=>r.sku===sku && r.estado==='ejecutada' && /^precio/.test(r.modulo||''))
                             .sort((a,b)=> a.id<b.id?1:-1);
    const precio = filas.length ? vivoPrecioDeAccion(filas[0].accion) : null;
    const inv = (inventario||[]).filter(i=>i.sku===sku)[0];
    let u=0, importe=0;
    (pedidos||[]).forEach(p=>{ if(p.sku===sku && p.estado!=='Canceled' && p.dia>=VIVO_LIQ_INICIO){ u+=vivoNum(p.unidades); importe+=vivoNum(p.importe); } });
    return {sku, precio, desde: filas.length ? filas[0].creada : null,
            stock: inv ? vivoNum(inv.disponibles) : null,  // sin reservadas (8-dic): ya están vendidas
            vendidas:u, importe:vivoR2(importe)};
  });
}

function vivoHtmlPortada(D, hoy){
  const neg = vivoNegocio(D), fr = vivoFrescura(D.ingestas, hoy), notas = vivoNotas(neg, D.cobertura, fr);
  const pill = n => n===null?'<span class="pill">—</span>':'<span class="pill '+(n>=7?'go':n>=4?'warn':'stop')+'">'+vivoComa(n)+'</span>';
  let h = '<div class="panel"><h2>El negocio en números · nota '+vivoComa(notas.global)+' / 10</h2>'+
    '<p class="desc">Medido, 30 días del <strong>'+esc(neg.desde||'—')+'</strong> al <strong>'+esc(neg.hasta||'—')+'</strong> (último día con transacciones de Seller Central). '+
    'Margen solo de los SKU con coste de producto: '+(neg.sinCoste.length? esc(neg.sinCoste.length+' SKU sin coste ('+vivoEur(neg.ingresosSinCoste)+' de ingresos) no suman margen, así que el neto es conservador.') : 'todos tienen coste.')+'</p>'+
    '<div class="kpis">'+
      kpi('Ingresos sin IVA', vivoEur(neg.ingresos), 'medido · ventas menos reembolsos')+
      kpi('Margen de producto', vivoEur(neg.margenCC), 'medido · tras comisión, logística y coste')+
      kpi('Publicidad', vivoEur(neg.publicidad), 'medido · facturas de anuncios · TACOS '+vivoPct(neg.tacos))+
      kpi('Neto tras fijos', vivoEur(neg.neto), 'tarifas de cuenta '+vivoEur(neg.cuenta)+' · fijos '+vivoEur(-neg.fijos), neg.neto<0?'neg':'pos')+
    '</div>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Indicador</th><th>Valor</th><th class="r">Nota</th><th>Cómo se calcula</th></tr></thead><tbody>'+
    notas.indicadores.map(o=>'<tr><td>'+esc(o.indicador)+'</td><td>'+esc(o.valor)+'</td><td class="r">'+pill(o.nota)+'</td><td class="desc">'+esc(o.regla)+'</td></tr>').join('')+
    '</tbody></table></div></div>';

  h += '<div class="panel"><h2>Margen por SKU y país</h2>'+
    '<p class="desc">Mismo periodo. Margen = ingresos − comisión − logística − otros − unidades × coste. Antes de publicidad y fijos. «Sin coste» = falta el coste en Supabase, no es cero.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>SKU</th><th>País</th><th class="r">Uds</th><th class="r">Ingresos</th><th class="r">Amazon</th><th class="r">Producto</th><th class="r">Margen</th><th class="r">€/ud</th></tr></thead><tbody>'+
    (D.margen||[]).slice(0,30).map(m=>{
      const am = vivoNum(m.comision)+vivoNum(m.logistica)+vivoNum(m.otros);
      return '<tr><td>'+esc(m.sku)+'</td><td>'+esc(m.pais)+'</td><td class="r">'+num(vivoNum(m.unidades))+'</td><td class="r">'+vivoEur(vivoNum(m.ingreso))+
        '</td><td class="r">'+vivoEur(am)+'</td><td class="r">'+(m.sin_coste?'<span class="pill warn">sin coste</span>':vivoEur(-vivoNum(m.coste_producto)))+
        '</td><td class="r"><strong>'+(m.sin_coste?'—':vivoEur(vivoNum(m.margen)))+'</strong></td><td class="r">'+(m.sin_coste||vivoNum(m.unidades)<=0?'—':vivoEur(vivoNum(m.margen)/vivoNum(m.unidades)))+'</td></tr>';
    }).join('')+'</tbody></table></div></div>';

  h += '<div class="panel"><h2>Stock y cobertura (N10)</h2>'+
    '<p class="desc">Stock de la última foto (pool europeo, solo disponibles: las reservadas ya están vendidas). Ritmo: ventas netas de <strong>todos los países</strong> en los 30 días hasta el '+esc(((D.cobertura||[])[0]||{}).ritmo_hasta||'—')+'. Fuera de 28-120 días, la norma N10 pide actuar.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>SKU</th><th class="r">Stock</th><th class="r">Ventas 30 d</th><th class="r">Días</th><th>Estado</th></tr></thead><tbody>'+
    (D.cobertura||[]).filter(c=>vivoNum(c.stock)>0).slice(0,40).map(c=>'<tr><td>'+esc(c.sku)+'</td><td class="r">'+num(vivoNum(c.stock))+'</td><td class="r">'+num(vivoNum(c.ventas_30))+'</td><td class="r">'+(c.dias===null?'—':num(vivoNum(c.dias)))+
      '</td><td><span class="pill '+(c.bandera==='ok'?'go':c.bandera==='< 28 días'?'stop':'warn')+'">'+esc(c.bandera)+'</span></td></tr>').join('')+
    '</tbody></table></div></div>';

  const liq = vivoLiquidacion(D.recom, D.pedidos, D.inventario);
  h += '<div class="panel"><h2>Liquidación</h2>'+
    '<p class="desc">SKU declarados en liquidación. Precio: el de la última acción de precio ejecutada en la bandeja. Vendido: pedidos de España desde el '+VIVO_LIQ_INICIO+', importe con IVA y antes de comisiones (la caja real llega con la Finances API).</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>SKU</th><th class="r">Precio actual</th><th class="r">Stock</th><th class="r">Vendidas</th><th class="r">Importe</th></tr></thead><tbody>'+
    liq.map(l=>'<tr><td>'+esc(l.sku)+'</td><td class="r">'+(l.precio===null?'—':vivoEur(l.precio))+'</td><td class="r">'+(l.stock===null?'—':num(l.stock))+'</td><td class="r">'+num(l.vendidas)+'</td><td class="r">'+vivoEur(l.importe)+'</td></tr>').join('')+
    '</tbody></table></div></div>';

  h += '<div class="panel"><h2>Reposicionamiento 18KOra (FBA0103)</h2>'+
    '<p class="desc">Tope de pérdida 300 €, control el 18-dic, fin el 11-ene-2027 (AGENTES §3). <strong>El gasto de la campaña no está en Supabase</strong>: llega cuando se pida la Ads API. Hasta entonces lo mide el chat en la consola de anuncios y lo apunta en la bandeja.</p></div>';

  h += '<div class="panel"><h2>Qué han hecho los agentes y qué ha pasado después</h2>'+
    '<p class="desc">Acciones ejecutadas con SKU. Unidades de España (pedidos por API) en los 7, 14 y 30 días antes y después. «—» = la ventana aún no se ha cumplido. No separa el efecto de cada acción si coinciden varias en el mismo SKU.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>#</th><th>Fecha</th><th>SKU</th><th>Acción</th><th class="r">7 d antes/después</th><th class="r">14 d</th><th class="r">30 d</th></tr></thead><tbody>'+
    (D.efecto||[]).slice(0,30).map(e=>{
      const par = (a,b)=> num(vivoNum(a))+' / '+(b===null||b===undefined?'—':num(vivoNum(b)));
      return '<tr><td>'+e.id+'</td><td>'+esc(e.decidido)+'</td><td>'+esc(e.sku)+'</td><td>'+esc(e.accion)+'</td><td class="r">'+par(e.antes_7,e.despues_7)+'</td><td class="r">'+par(e.antes_14,e.despues_14)+'</td><td class="r">'+par(e.antes_30,e.despues_30)+'</td></tr>';
    }).join('')+'</tbody></table></div></div>';
  return h;
}

/* ── Sesión ──────────────────────────────────────────────────────────────── */
function vivoSesion(){
  try{ return JSON.parse(localStorage.getItem(VIVO.claveSesion)||'null'); }catch(e){ return null; }
}
function vivoGuardarSesion(s){
  try{ if(s) localStorage.setItem(VIVO.claveSesion, JSON.stringify(s)); else localStorage.removeItem(VIVO.claveSesion); }catch(e){}
}
function vivoSesionDe(j){
  return {access_token:j.access_token, refresh_token:j.refresh_token,
    expires_at: Math.floor(Date.now()/1000) + (parseInt(j.expires_in,10)||3600)};
}
/* Vuelta del Arestora Hub: #acceso=<un solo uso>&v=<pantalla>. Se quita de la
   barra de direcciones antes de nada y se canjea por una sesión del Hub. */
function vivoLeerRetorno(){
  const p = new URLSearchParams((location.hash||'').replace(/^#/,''));
  const acceso = p.get('acceso'); if(!acceso) return false;
  const v = p.get('v')==='cerebro' ? 'cerebro' : 'vivo';
  try{ history.replaceState(null,'',location.pathname+location.search+'#gestion/'+v); }catch(e){ location.hash='#gestion/'+v; }
  VIVO.entrando = vivoCanjear(acceso).catch(()=>{
    if(!vivoSesion()) VIVO.error = 'No se ha podido abrir el Seller con tu sesión del Hub. Toca «Entrar».';
  }).then(()=>{
    VIVO.entrando = null;
    renderVivo(); if(typeof renderCerebro==='function') renderCerebro();   // pinta la que esté abierta
  });
  return true;
}
async function vivoCanjear(acceso){
  const r = await fetch(VIVO.hubAuth+'/verify', {method:'POST',
    headers:{'apikey':VIVO.hubClave,'Content-Type':'application/json'}, body:JSON.stringify({type:'magiclink', token_hash:acceso})});
  const j = await r.json().catch(()=>({}));
  if(!r.ok || !j.access_token) throw new Error('acceso no válido');
  vivoGuardarSesion(vivoSesionDe(j));
  try{ sessionStorage.removeItem(VIVO.claveIntento); }catch(e){}
}
async function vivoToken(){
  if(VIVO.entrando) await VIVO.entrando;
  const s = vivoSesion(); if(!s) return null;
  if(s.expires_at && s.expires_at - 60 > Date.now()/1000) return s.access_token;
  if(!s.refresh_token) return null;
  /* Una sola renovación a la vez: «En vivo» y «Cerebro» la piden juntas y el
     token de renovación solo vale una vez. */
  if(!VIVO.renovando) VIVO.renovando = vivoRenovar(s).finally(()=>{ VIVO.renovando = null; });
  return VIVO.renovando;
}
async function vivoRenovar(s){
  const r = await fetch(VIVO.hubAuth+'/token?grant_type=refresh_token', {method:'POST',
    headers:{'apikey':VIVO.hubClave,'Content-Type':'application/json'}, body:JSON.stringify({refresh_token:s.refresh_token})});
  /* Solo se olvida la sesión si el Hub dice que ya no vale; un fallo de red o
     del servidor no obliga a entrar otra vez. */
  if(!r.ok){ if(r.status===400 || r.status===401 || r.status===403) vivoGuardarSesion(null); return null; }
  const n = vivoSesionDe(await r.json()); vivoGuardarSesion(n); return n.access_token;
}
/* Sin sesión: al Hub, que vuelve solo con el acceso. El automático se intenta una
   vez por minuto como mucho, para no quedarse dando vueltas si algo falla. */
function vivoHace1Min(){
  try{ return Date.now() - Number(sessionStorage.getItem(VIVO.claveIntento)||0) < 60000; }catch(e){ return true; }
}
function vivoIrAlHub(vista){
  try{ sessionStorage.setItem(VIVO.claveIntento, String(Date.now())); }catch(e){}
  location.replace(VIVO.hubEntrar+'?v='+(vista==='cerebro'?'cerebro':'vivo'));
}
function vivoEntrarSolo(vista){
  if(location.protocol!=='https:' && location.protocol!=='http:') return false;
  if(navigator.onLine===false || VIVO.entrando || vivoSesion() || vivoHace1Min()) return false;
  vivoIrAlHub(vista); return true;
}
function vivoHtmlEntrar(vista){
  if(VIVO.entrando) return '<div class="panel"><strong>Entrando con tu sesión del Hub…</strong></div>';
  return '<div class="panel"><h2>Entrar</h2>'+
    '<p class="desc">Se entra con tu sesión del Arestora Hub, sin contraseña ni correo.</p>'+
    '<button class="btn primary" onclick="vivoIrAlHub(\''+vista+'\')">Entrar</button></div>';
}
function vivoSalir(){
  const s = vivoSesion();
  if(s) fetch(VIVO.hubAuth+'/logout?scope=local', {method:'POST', headers:{'apikey':VIVO.hubClave,'Authorization':'Bearer '+s.access_token}}).catch(()=>{});
  vivoGuardarSesion(null);
  try{ sessionStorage.setItem(VIVO.claveIntento, String(Date.now())); }catch(e){}
  VIVO.datos=null; VIVO.cargado=null; VIVO.aviso='Sesión cerrada.';
  if(typeof CEREBRO!=='undefined'){ CEREBRO.datos=null; CEREBRO.cargado=null; }
  renderVivo();
}

async function vivoRpc(nombre, args, token){
  const r = await fetch(VIVO.url+'/rpc/'+nombre, {method:'POST',
    headers:{'apikey':VIVO.clave,'Authorization':'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(args||{})});
  if(r.status===401) vivoGuardarSesion(null);
  if(r.status===401 || r.status===403){ const e = new Error('sin permiso'); e.permiso = true; throw e; }
  if(!r.ok) throw new Error(nombre+': '+r.status+' '+(await r.text()).slice(0,160));
  return r.json();
}
async function vivoCargar(){
  if(VIVO.cargando) return;
  const token = await vivoToken().catch(()=>null);
  if(!token){
    if(vivoSesion()) VIVO.error = 'Sin conexión con el Hub. Toca «Actualizar» en un momento.';
    else if(vivoEntrarSolo('vivo')) return;
    renderVivo(); return;
  }
  VIVO.cargando = true; VIVO.error=''; renderVivo();
  try{
    const hoy = new Date();
    const [ventas, pedidos, inventario, recom, ingestas, cobertura, efecto, fijos] = await Promise.all([
      vivoRpc('amz_panel_ventas_dia', {p_desde: vivoHace(hoy, 200)}, token),
      vivoRpc('amz_panel_pedidos_dia', {p_desde: vivoHace(hoy, 40)}, token),
      vivoRpc('amz_panel_inventario', {}, token),
      vivoRpc('amz_panel_recomendaciones', {p_limite: 400}, token),
      vivoRpc('amz_panel_ingestas', {}, token),
      vivoRpc('amz_panel_cobertura', {}, token),
      vivoRpc('amz_panel_efecto_decisiones', {}, token),
      vivoRpc('amz_panel_gastos_fijos', {}, token)]);
    /* El margen se pide para los 30 días que acaban en el último día con
       transacciones: después de ese día no hay comisiones medidas. */
    const corte = (ventas||[]).reduce((m,f)=> f.dia>m?f.dia:m, '');
    const desdeM = corte ? vivoDia(new Date(new Date(corte+'T12:00:00').getTime() - 29*86400000)) : vivoHace(hoy, 29);
    const margen = corte ? await vivoRpc('amz_panel_margen_sku', {p_desde: desdeM, p_hasta: corte}, token) : [];
    VIVO.datos = {ventas, pedidos, inventario, recom, ingestas, cobertura, efecto, fijos, margen, margenDesde:desdeM, margenHasta:corte};
    VIVO.cargado = new Date();
  }catch(e){
    if(e.permiso) VIVO.datos = null;
    VIVO.error = e.permiso ? (vivoSesion() ? 'Esta sesión no tiene permiso para leer los datos del negocio.' : 'Tu sesión ha caducado. Toca «Entrar».') : 'Error al leer Supabase: '+e.message;
  }
  VIVO.cargando = false; renderVivo();
}

/* ── Pintado ─────────────────────────────────────────────────────────────── */
function vivoEur(x){ return typeof fmt==='function' ? fmt(x) : (Math.round(x*100)/100)+' €'; }
function vivoFechaCorta(s){ if(!s) return '—'; const d=new Date(s); return isNaN(d)?String(s):d.toLocaleString('es-ES',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}); }

function vivoHtmlDatos(D, hoy){
  const st = vivoStock(D.inventario), pe = vivoPedidos(D.pedidos, hoy),
        me = vivoDineroPorMes(D.ventas), fr = vivoFrescura(D.ingestas, hoy);
  const corte = (D.ventas||[]).reduce((m,f)=> f.dia>m?f.dia:m, '');
  const k = (sku)=> st.clave[sku] ? st.clave[sku].disponibles+' disp. · '+st.clave[sku].reservadas+' res.' : 'sin dato';
  const kp = sku => { const s = pe.skus.filter(x=>x.sku===sku)[0]; return s ? s.u7+' / '+s.u30 : '0 / 0'; };
  let h = '<div class="kpis">'+
    kpi('Stock FBA (pool UE)', num(st.disponibles), 'medido · foto del '+esc(st.fecha||'—')+' · '+st.skus+' SKU')+
    kpi('FBA0500 paños', k('FBA0500'), 'medido · pedidos ES 7/30 días: '+kp('FBA0500'))+
    kpi('FBA0103 pulsera', k('FBA0103'), 'medido · pedidos ES 7/30 días: '+kp('FBA0103'))+
    kpi('Pedidos España 30 días', num(pe.total.u30)+' uds', 'medido · '+vivoEur(pe.total.importe30)+' con IVA'+(pe.total.sinPrecio30? ' (falta el precio de '+pe.total.sinPrecio30+' uds pendientes)':'')+' · 7 días: '+pe.total.u7+' uds')+
  '</div>';

  h += '<div class="panel"><h2>Dinero por mes y país</h2>'+
    '<p class="desc">Medido, del informe de transacciones de Seller Central, <strong>hasta el '+esc(corte||'—')+'</strong>. '+
    'Ingresos sin IVA (ventas menos reembolsos); «Amazon» son comisiones, logística y tarifas; publicidad son las facturas de anuncios cobradas por Amazon. '+
    '<strong>Neto antes de coste de producto</strong>: aún no resta lo que cuesta el producto (en Supabase solo hay 4 costes confirmados), así que no es beneficio.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Mes</th><th>País</th><th class="r">Uds netas</th><th class="r">Ingresos</th><th class="r">Amazon</th><th class="r">Publicidad</th><th class="r">Neto antes de coste</th></tr></thead><tbody>'+
    me.slice(0,40).map(a=>'<tr><td>'+esc(a.mes)+'</td><td>'+esc(a.pais)+'</td><td class="r">'+num(a.unidades)+'</td><td class="r">'+vivoEur(a.ingresos)+
      '</td><td class="r">'+vivoEur(a.amazon)+'</td><td class="r">'+vivoEur(a.publicidad)+'</td><td class="r"><strong>'+vivoEur(a.neto)+'</strong></td></tr>').join('')+
    '</tbody></table></div></div>';

  h += '<div class="panel"><h2>Pedidos de España por SKU · 30 días</h2>'+
    '<p class="desc">Medido por SP-API, sin cancelados, día en hora de Madrid. Solo España: Italia y Francia también venden y aquí no salen. Último pedido recogido: '+esc(pe.total.ultimoDia||'—')+'.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>SKU</th><th class="r">Uds 7 días</th><th class="r">Uds 30 días</th><th class="r">Importe 30 días (con IVA)</th></tr></thead><tbody>'+
    (pe.skus.length? pe.skus.map(s=>'<tr><td>'+esc(s.sku)+'</td><td class="r">'+num(s.u7)+'</td><td class="r">'+num(s.u30)+'</td><td class="r">'+vivoEur(s.importe30)+'</td></tr>').join('')
      : '<tr><td colspan="4">Sin pedidos en 30 días.</td></tr>')+
    '</tbody></table></div></div>';

  h += '<div class="panel"><h2>Decisiones de los agentes</h2>'+
    '<p class="desc">Las últimas 30 filas de la bandeja (<code>amz_recomendaciones</code>): lo que se ha propuesto o hecho, con su partida.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>#</th><th>Fecha</th><th>Módulo</th><th>SKU</th><th>País</th><th>Acción</th><th>Estado</th></tr></thead><tbody>'+
    (D.recom||[]).slice(0,30).map(r=>'<tr><td>'+r.id+'</td><td>'+esc(vivoFechaCorta(r.creada))+'</td><td>'+esc(r.modulo)+'</td><td>'+esc(r.sku||'')+'</td><td>'+esc(r.pais||'')+
      '</td><td>'+esc(r.accion)+'</td><td><span class="pill '+(r.estado==='ejecutada'?'go':r.estado==='propuesta'?'warn':'info')+'">'+esc(r.estado)+'</span></td></tr>').join('')+
    '</tbody></table></div></div>';

  h += '<div class="panel"><h2>Frescura de las fuentes</h2>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Fuente</th><th>Estado</th><th>Última</th><th class="r">Días</th></tr></thead><tbody>'+
    fr.map(f=>'<tr><td>'+esc(f.fuente)+'</td><td><span class="pill '+(f.vieja?'stop':'go')+'">'+esc(f.estado)+'</span></td><td>'+esc(vivoFechaCorta(f.cuando))+'</td><td class="r">'+f.dias+'</td></tr>').join('')+
    '</tbody></table></div>'+
    '<p class="desc" style="margin-top:10px">Inventario y pedidos se recogen cada día a las 06:17 (hora de Madrid). En rojo, una fuente con error o con más de un día de retraso.</p></div>';
  return h;
}

function renderVivo(){
  const el = document.getElementById('vivoCuerpo'); if(!el) return;
  const s = vivoSesion();
  let h = '';
  if(VIVO.error) h += '<div class="panel" style="border-left:4px solid var(--stop)"><strong>'+esc(VIVO.error)+'</strong></div>';
  if(VIVO.aviso) h += '<div class="panel"><strong>'+esc(VIVO.aviso)+'</strong></div>';
  if(!s){
    h += vivoHtmlEntrar('vivo');
    el.innerHTML = h; return;
  }
  h += '<div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">'+
    '<span>Datos leídos '+(VIVO.cargado? 'a las '+esc(vivoFechaCorta(VIVO.cargado)) : '—')+(VIVO.cargando?' · leyendo…':'')+'</span>'+
    '<button class="btn sm" onclick="VIVO.cargado=null;VIVO.error=\'\';vivoCargar()">Actualizar</button>'+
    '<button class="btn sm" onclick="vivoSalir()">Cerrar sesión</button></div>';
  if(VIVO.datos) h += vivoHtmlPortada(VIVO.datos, new Date()) + vivoHtmlDatos(VIVO.datos, new Date());
  el.innerHTML = h;
  const viejo = !VIVO.cargado || (Date.now()-VIVO.cargado.getTime() > 10*60*1000);
  if(viejo && !VIVO.cargando && !VIVO.error){
    const vista = document.getElementById('view-vivo');
    if(vista && vista.classList.contains('active')) vivoCargar();
  }
}

registrarVista({
  id:'vivo', etiqueta:'En vivo', icono:'●', grupo:'Visión general', crumb:'Visión general',
  render:renderVivo,
  html:
    '<div class="panel"><div class="panel-head"><div>'+
      '<h2>En vivo · lo que recogen los agentes</h2>'+
      '<p class="desc" style="margin:0">Lee Supabase con tu sesión: son los datos reales de la cuenta. Cada cifra dice si es medida y de qué fecha.</p>'+
    '</div></div></div>'+
    '<div id="vivoCuerpo"></div>'
});

/* La sesión antigua (contraseña o enlace por correo) ya no se usa. */
try{ localStorage.removeItem('aresstore_sb_sesion'); }catch(e){}
vivoLeerRetorno();
