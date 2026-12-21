
/* =========================================================================
   4b · LANZADOR DE APLICACIONES
   El Hub es el contenedor; «Gestión Seller» es la primera app que vive dentro.
   Añadir otra app en el futuro son dos pasos: una tarjeta en .apps y su vista.
   ========================================================================= */
function openApp(){
  document.getElementById('shellHome').style.display='none';
  document.getElementById('shellApp').style.display='grid';
  try{ location.hash='#gestion'; }catch(e){}
  refreshAll(); window.scrollTo(0,0);
}
function closeApp(){
  document.getElementById('shellApp').style.display='none';
  document.getElementById('shellHome').style.display='flex';
  document.getElementById('side').classList.remove('open');
  try{ location.hash=''; }catch(e){}
  renderHome(); window.scrollTo(0,0);
}
function renderHome(){
  const el=document.getElementById('homeStrip'); if(!el) return;
  let P={grossInc:0,profit:0,units:0}, nAlert=0;
  try{ P=pnl(); }catch(e){}
  const d = daysBetween(today(), new Date(PPWR_DATE));
  const act = COUNTRIES.filter(c=>(DB.compliance[c.code]||{}).active);
  const missing = act.filter(c=>!(DB.compliance[c.code]||{}).epr).length;
  const nRep = freshness().length;
  const chips=[];
  if(nRep===0){
    chips.push('<div class="hchip alert"><b>0</b> informes cargados · entra y suelta los de Seller Central</div>');
  } else {
    chips.push('<div class="hchip"><b>'+fmt(P.grossInc,0)+'</b> ventas '+(periodDays||'')+' d</div>');
    chips.push('<div class="hchip"><b>'+fmt(P.profit,0)+'</b> beneficio estimado</div>');
    chips.push('<div class="hchip"><b>'+num(nRep)+'</b> informes cargados</div>');
  }
  if(missing>0 && d>-400) chips.push('<div class="hchip alert"><b>'+(d>=0?d+' d':'vencido')+'</b> para el PPWR · '+missing+' mercado'+(missing===1?'':'s')+' sin EPR</div>');
  el.innerHTML=chips.join('');
}

/* =========================================================================
   5 · NAVEGACIÓN
   ========================================================================= */
const CRUMBS = {
  panel:'Estado del negocio', datos:'Informes de Seller Central',
  historico:'Lo que ya no se puede reconstruir',
  rentabilidad:'Devengo · qué has ganado', tesoreria:'Caja · qué has cobrado y qué debes',
  catalogo:'El objeto que atraviesa todo el hub', inventario:'Cobertura, reposición y riesgo de tarifas',
  compras:'Proveedores, pedidos y anticipos', publicidad:'Términos de búsqueda y desperdicio',
  calculadora:'Validación de producto · coste real por unidad',
  paises:'Decisión de expansión · beneficio anual tras cumplimiento',
  cumplimiento:'IVA y EPR por país', diagnostico:'Marco de referencia · Amazon Europa 2026',
  auditoria:'Qué cambió del modelo v0.1 y por qué', acerca:'Arquitectura y decisiones de diseño'
};
function go(v){
  const b = document.querySelector('.nav-item[data-view="'+v+'"]');
  if(b) b.click();
}
document.querySelectorAll('.nav-item[data-view]').forEach(b=>{
  b.addEventListener('click',()=>{
    document.querySelectorAll('.nav-item').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    const v=b.dataset.view;
    document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));
    const el=document.getElementById('view-'+v); if(el) el.classList.add('active');
    document.getElementById('viewTitle').textContent=b.textContent.replace(/\s*\d+\s*$/,'').replace('!','').trim();
    document.getElementById('viewCrumb').textContent=CRUMBS[v]||'';
    document.getElementById('side').classList.remove('open');
    refreshAll();
    window.scrollTo(0,0);
  });
});
function bindToc(sel,scope){
  const links=document.querySelectorAll(sel+' a');
  links.forEach(a=>a.addEventListener('click',e=>{
    e.preventDefault();
    const t=document.querySelector(a.getAttribute('href')); if(t) t.scrollIntoView({behavior:'smooth'});
  }));
  window.addEventListener('scroll',()=>{
    const sc=document.querySelector(scope);
    if(!sc||!sc.classList.contains('active'))return;
    let cur='';
    document.querySelectorAll(scope+' .doc h2[id], '+scope+' .doc h3[id]').forEach(h=>{
      if(h.getBoundingClientRect().top<140) cur='#'+h.id;
    });
    links.forEach(a=>a.classList.toggle('on',a.getAttribute('href')===cur));
  });
}
function setCountryFilter(v){ countryFilter=v; refreshAll(); }
function setPeriod(d){
  periodDays=d;
  document.querySelectorAll('#periodSeg button').forEach((b,i)=>b.classList.toggle('on', [30,90,365,0][i]===d));
  refreshAll();
}
function saveTargets(){
  TARGET = {net:n('tgNet'), contrib:n('tgContrib'), roi:n('tgRoi'),
            tacos:n('tgTacos'), cover:n('tgCover'), cash:n('tgCash')};
  saveDB(); refreshAll();
}
function saveCash(){
  DB.settings.cash = {start:n('cashStart'), cycle:n('cashCycle'), reserve:n('cashReserve'),
                      vat:n('cashVat'), ppcDaily:DB.settings.cash.ppcDaily||0};
  saveDB(); renderTesoreria();
}

/* =========================================================================
   6 · COMPONENTES
   ========================================================================= */
function kpi(name,val,sub,state){
  return '<div class="kpi '+(state||'')+'"><div class="k-name">'+name+'</div>'+
         '<div class="k-val">'+val+'</div><div class="k-sub">'+(sub||'')+'</div></div>';
}
function tbl(el,html){ const e=document.getElementById(el); if(e) e.innerHTML=html; }
function noData(msg,btn){
  return '<div class="empty"><strong>Todavía no hay datos para esto</strong>'+msg+
    (btn?'<div style="margin-top:12px"><button class="btn sm primary" onclick="go(\'datos\')">Ir a importar</button></div>':'')+'</div>';
}

/* =========================================================================
   7 · PANEL
   ========================================================================= */
function freshness(){
  const out=[];
  REPORTS.forEach(r=>{
    const i=DB.imports[r.id];
    if(!i) return;
    const age = daysBetween(new Date(i.loadedAt), today());
    out.push({r, age, count:i.count});
  });
  return out;
}
function renderPanel(){
  const P = pnl(), F = freshness();
  /* Red por si `25-metricas.js` no estuviera: la pantalla degrada a «—» y a
     sin insignia en vez de reventar y dejar el Panel entero en blanco. Un
     módulo ausente tiene que notarse en lo que falta, no en lo que se rompe. */
  const _pct  = (typeof pctSeguro==='function') ? pctSeguro
              : function(){ return {texto:'—', ok:false, razon:'falta el módulo de métricas'}; };
  const _pill = (typeof pillCalidad==='function') ? pillCalidad : function(){ return ''; };

  const stale = F.filter(f=>f.age>10);
  const nav=document.getElementById('navDatos'); if(nav) nav.textContent=F.length;
  /* 21-dic · con sesión el Panel enseña los datos reales del servidor (src/29-zpanel.js);
     sin sesión ni ficheros, ninguna cifra. Solo con ficheros importados sigue el Panel antiguo. */
  if(typeof panelVivoRender==='function' && panelVivoRender()) return;
  let fresh='';
  if(!F.length){
    fresh = '<div class="note-box warn" style="margin-top:0"><strong>Estás mirando una estimación, no tu negocio.</strong> '+
      'Sin informes importados el hub calcula con supuestos genéricos. Suelta los informes de Seller Central en la pestaña Datos '+
      'y todas estas cifras pasarán a ser las tuyas. <button class="btn sm primary" style="margin-left:8px" onclick="go(\'datos\')">Importar ahora</button></div>';
  } else if(stale.length){
    fresh = '<div class="note-box warn" style="margin-top:0"><strong>'+stale.length+' informe'+(stale.length===1?'':'s')+' con más de 10 días.</strong> '+
      'Un dato viejo es peor que ninguno porque te da confianza injustificada: '+stale.map(s=>esc(s.r.label)+' ('+s.age+' d)').join(', ')+'.</div>';
  }
  document.getElementById('panelFresh').innerHTML = fresh;

  /* El Panel es la pantalla que más se mira, y era la que peor lo contaba:
     `P.measured` solo dice «hay al menos una línea casada», no cuánto cubre.
     Con una liquidación de 14 días contra 90 de ventas —cobertura 15,6 %—
     Rentabilidad decía «comisiones 16 % reales» y aquí ponía «medido» a secas.
     La etiqueta la fija el eslabón más débil, igual que en el motor. */
  const covPFull = (P.feeCoverPct||0) >= 99.995;
  const covP = covPFull ? 100 : Math.min(99, Math.floor(P.feeCoverPct||0));
  const tag = (P.measured && covPFull) ? 'medido'
            : (covP>0 ? 'medido al '+covP+'%' : 'estimado');
  document.getElementById('panelKpis').innerHTML =
    kpi('Ventas '+(periodDays?periodDays+' d':'histórico'), fmt(P.grossInc,0), num(P.units)+' unidades','accent')+
    kpi('Beneficio neto', fmt(P.profit,0), tag+' · '+num(P.units?P.profit/P.units:0,2)+' €/ud', P.profit>0?'pos':'neg')+
    /* M1.2 · el margen del titular también necesita muestra. Con cuatro ventas
       un «38 %» no es el margen del negocio: es lo que dieron cuatro ventas, y
       este es el número que más se mira de todo el hub. */
    (function(){ const m = _pct(P.profit, P.net, P.units);
      return kpi('Margen neto', m.texto,
        m.ok ? 'objetivo ≥'+TARGET.net+'%' : m.razon,
        m.ok ? (P.margin>=TARGET.net?'pos':(P.margin>0?'warn':'neg')) : ''); })()+
    kpi('ROI', num(P.roi,0)+'%', 'sobre coste de producto', P.roi>=TARGET.roi?'pos':(P.roi>0?'warn':'neg'))+
    kpi('TACOS', num(P.tacos,1)+'%', 'objetivo <'+TARGET.tacos+'%', P.tacos<=TARGET.tacos?'pos':'warn')+
    /* M1.2 · E2 y E4 · la tasa de devoluciones ya no se imprime a secas.
       · Sin informe de devoluciones no es 0 %: es desconocida, y un 0 % ahí
         hace creer que no te devuelven nada.
       · Por encima del 100 % se explica en vez de recortarse: puede ser real
         —devoluciones de ventas de un periodo anterior, que el informe fecha
         por la devolución— pero enseñar «225 %» sin decir por qué es un número
         creíble y falso.
       · Y cuenta las MISMAS unidades que cobra la línea de devoluciones del
         P&L, que antes no. Ver el porqué largo en `pnl()`. */
    (function(){
      const d = P.retRate===null ? '—'
              : P.retRateCalidad==='desconocido' ? '—'
              : num(P.retRate,1)+'%';
      const sub = P.retRateCalidad==='desconocido'
          ? 'devoluciones — · sin informe de devoluciones no se sabe'
        : P.retRateExcede
          ? 'devoluciones '+d+' · MÁS devoluciones que ventas: son de ventas anteriores al periodo'
        : 'devoluciones '+d+(P.retRateCalidad==='estimado' ? ' (estimada)' : '');
      return kpi('Precio medio', fmt(P.avgPrice), sub,
                 P.retRateCalidad==='desconocido' || P.retRateExcede ? 'warn' : '');
    })();

  // ---- alertas ordenadas por coste de no actuar ----
  const A=[];
  const dPPWR = daysBetween(today(), new Date(PPWR_DATE));
  const noEpr = COUNTRIES.filter(c=>(DB.compliance[c.code]||{}).active && !(DB.compliance[c.code]||{}).epr);
  if(noEpr.length && dPPWR>-400){
    A.push({p:0,lvl:'stop',t:'Registro EPR pendiente en '+noEpr.map(c=>c.code).join(', '),
      s: dPPWR>=0 ? 'Quedan '+dPPWR+' días para el 12-ago-2026. A partir de esa fecha los marketplaces verifican el registro y «Pay on Behalf» deja de servir como cumplimiento.'
                  : 'El PPWR entró en vigor el 12-ago-2026, hace '+(-dPPWR)+' días. Sin plazo ya que agotar: riesgo abierto de bloqueo de listados y sanción, y «Pay on Behalf» no te cubre.', go:'cumplimiento'});
  }
  const cash = cashProjection();
  const low = cash.filter(c=>c.bal < TARGET.cash);
  if(low.length){
    A.push({p:1,lvl:'stop',t:'La caja baja del mínimo en '+low[0].k+' días',
      s:'Saldo proyectado de '+fmt(low[0].bal,0)+' el '+low[0].date.toLocaleDateString('es-ES')+', por debajo de tu colchón de '+fmt(TARGET.cash,0)+'.', go:'tesoreria'});
  }
  const I = invStats();
  /* Este aviso del Panel manda PEDIR, así que mira la cobertura contando lo
     que ya viene en camino. El riesgo de tarifa por inventario bajo es otra
     cosa y vive en Inventario: se sigue avisando, pero no como orden de compra. */
  const rupture = I.filter(r=>r.riskCompra==='low' && r.velocity>0);
  if(rupture.length) A.push({p:2,lvl:'warn',t:rupture.length+' producto'+(rupture.length===1?'':'s')+' bajo 28 días de cobertura',
    s:'Entras en tarifa por bajo inventario en Alemania, Francia, Italia y España: '+rupture.slice(0,3).map(r=>esc(r.sku)+' ('+num(r.cover,0)+' d)').join(', ')+'.', go:'inventario'});
  const over = I.filter(r=>r.cover>154 && r.qty>0);
  if(over.length) A.push({p:4,lvl:'warn',t:over.length+' producto'+(over.length===1?'':'s')+' con sobrestock',
    s:'Por encima de 22 semanas de cobertura empieza el recargo por utilización de almacén, y a 241 días el de inventario antiguo.', go:'inventario'});
  if(P.adWaste>0) A.push({p:3,lvl:'warn',t:fmt(P.adWaste,0)+' de publicidad sin una sola venta',
    s:P.adWasteTerms+' términos de búsqueda han gastado sin convertir. Negativizarlos es la palanca de mayor retorno por minuto del PPC.', go:'publicidad'});
  const sk = skuStats().filter(r=>r.profit<0);
  if(sk.length) A.push({p:5,lvl:'warn',t:sk.length+' SKU pierde dinero',
    s:sk.slice(0,3).map(r=>esc(r.sku)+' ('+fmt(r.profit,0)+')').join(', ')+'. Antes de optimizar campañas, arregla el precio o el coste.', go:'rentabilidad'});
  const nocost = DB.products.filter(p=>!toNum(p.cogs));
  if(P.units>0 && P.cogsKnown < P.units*0.9){
    const miss = P.units-P.cogsKnown;
    A.push({p:1.5,lvl:'stop',t:'El margen que estás viendo no incluye el coste de '+num(miss)+' unidades',
      s:'Solo '+num(P.cogsKnown)+' de '+num(P.units)+' unidades vendidas tienen coste de compra cargado, así que el beneficio de '+
        fmt(P.profit,0)+' y el margen del '+(P.margin===null?'—':num(P.margin,1)+'%')+' están inflados. Es el error más común y el más caro: da por bueno un producto que pierde dinero. '+
        'Crea los productos en Catálogo con su coste real.', go:'catalogo'});
  } else if(nocost.length) A.push({p:6,lvl:'info',t:nocost.length+' producto sin coste cargado',
    s:'Sin coste de compra el margen que ves está inflado. Carga el coste base en Catálogo y, si tienes las compras, sus lotes: el coste base es el que se aplica a las ventas anteriores a tu primer lote.', go:'catalogo'});
  /* M1.1 · un coste sin lote que lo respalde no es un error visible: es un
     número creíble. Por eso el aviso va aquí y no escondido en Catálogo. */
  try{
    const LC = lotCoverage();
    if(!LC.lots && P.units>0){
      A.push({p:4.5,lvl:'warn',t:'Todo tu coste sale de un precio único por SKU',
        s:'Ningún producto tiene lotes de compra cargados, así que una venta de hace un año se costea al mismo precio que la de ayer. Con el flete moviéndose eso desplaza el margen justo donde decides si escalar. Cargar las compras de tus cinco familias es una tarde.', go:'catalogo'});
    } else if(LC.lots && LC.units>0 && LC.pct < 75){
      const dudosas = Math.round(LC.units-LC.lot);
      A.push({p:3.5,lvl:'warn',t:num(100-LC.pct,0)+' % de las unidades se costea sin poder comprobar la compra',
        s: (LC.stale>0 && !LC.stockKnown
            ? num(Math.round(LC.stale))+' de esas unidades consumen lotes anteriores a tu informe de pedidos y no hay informe de inventario para cuadrar cantidades, así que no se puede saber si esos lotes seguían enteros. Importa el informe de inventario y el cálculo se corrige solo. '
            : '')+
           'En total '+num(dudosas)+' unidades del periodo no tienen detrás una compra con unidades suficientes: falta el lote de apertura o falta alguna compra por cargar.', go:'catalogo'});
    }
  }catch(e){}
  /* M0 · el histórico solo existe en este navegador. Perderlo es el único daño
     de este hub que no se arregla volviendo a descargar informes de Amazon. */
  try{
    const due = backupDue(), hs = historyStats();
    if(due>=999 && (hs.days||hs.months)) A.push({p:0.5,lvl:'stop',t:'El histórico no tiene ninguna copia de seguridad',
      s:'Llevas '+hs.span+' días archivados y viven solo en el almacenamiento de este navegador. Si se borran los datos de navegación o cambias de equipo, se pierden, y a diferencia de las ventas el stock de días pasados no se puede volver a pedir a Amazon.', go:'historico'});
    else if(due>0) A.push({p:2.5,lvl:'warn',t:'Han pasado '+due+' días sin copia de seguridad del histórico',
      s:'Un minuto de trabajo protege '+hs.span+' días de historia que no se pueden reconstruir.', go:'historico'});
    if(!hs.days && !hs.months && freshness().length) A.push({p:1.2,lvl:'warn',t:'El histórico está vacío pese a tener informes cargados',
      s:'Reconstrúyelo desde lo importado: el informe de pedidos trae su propio pasado y rellena hacia atrás.', go:'historico'});
  }catch(e){}
  if(!A.length) A.push({p:9,lvl:'go',t:'Nada urgente',
    s:'Ninguna alerta activa con los datos cargados. Aprovecha para trabajar en lo importante y no en lo urgente.', go:null});
  A.sort((a,b)=>a.p-b.p);
  document.getElementById('panelAlerts').innerHTML = A.map(a=>
    '<div class="alert-row"><span class="a-ic '+a.lvl+'">'+(a.lvl==='stop'?'!':a.lvl==='warn'?'▲':a.lvl==='go'?'✓':'i')+'</span>'+
    '<span class="a-body"><strong>'+esc(a.t)+'</strong><span>'+a.s+'</span></span>'+
    (a.go?'<span class="a-go"><button class="btn sm" onclick="go(\''+a.go+'\')">Ver</button></span>':'')+'</div>').join('');

  /* M1.2 · A2 · el grupo de ventas sin país asignado se pintaba aquí sin una
     sola marca, en verde, con el margen más alto de la tabla. Medido con una
     fixture de 10 ud a 100 € por un canal que el hub no reconoce: 82,0 % de
     margen y «aporta al año 9.971 €», porque a esas ventas no se les podía
     deducir el IVA —no se sabe de qué país son— y encima su coste de producto
     no llegaba a la fila. Las dos cosas están arregladas en `countryStats()`;
     lo que faltaba aquí era decirlo en pantalla, que es donde se decide.

     Ahora cada fila lleva su procedencia y el grupo sin país lleva además la
     suya propia, porque su problema no es que el dato sea flojo: es que el
     mercado es desconocido y con él todo lo que depende del mercado. */
  const CS = countryStats().filter(c=>c.units>0 || c.active);
  const hayCiego = CS.some(x=>x.sinPais && x.units>0);
  tbl('panelCountries','<tr><th>Mercado</th><th class="num">Unid.</th><th class="num">Ventas</th>'+
    '<th class="num">€/ud</th><th class="num">Margen</th><th class="num">Aporta al año</th><th>Procedencia</th></tr>'+
    (CS.length? CS.map(x=>{
      const p = _pct(x.profit, x.netRev, x.units);
      return '<tr class="'+(x.active?'':'dim')+'" data-calidad="'+x.calidad+'"><td class="name"><strong>'+x.c.code+'</strong> '+x.c.name+
      ' '+(x.c.storage?'<span class="pill core">stock</span>':'<span class="pill">EFN</span>')+
      (x.sinPais?' <span class="pill stop">incluye ventas sin país</span>':'')+'</td>'+
      '<td class="num">'+num(x.units)+'</td><td class="num">'+fmt(x.rev,0)+'</td>'+
      '<td class="num '+(x.perUnit>0?'pos':'neg')+'">'+fmt(x.perUnit)+'</td>'+
      '<td class="num '+(p.ok ? (x.margin>=TARGET.net?'pos':x.margin>0?'warn':'neg') : 'mut')+
        '" title="'+esc(p.ok?'':p.razon)+'">'+p.texto+'</td>'+
      '<td class="num '+(x.annual>0?'pos':'neg')+'" style="font-weight:600">'+fmt(x.annual,0)+'</td>'+
      '<td>'+_pill(x.calidad)+'</td></tr>';
    }).join('')
    : '<tr><td colspan="7" class="name mut">Importa el informe de pedidos para ver el desglose por país.</td></tr>'));
  // COSTURA → integración: el hueco de esta nota no existe en `src/02-views.html`,
  // que no es de este carril, así que se crea el nodo aquí una sola vez en vez
  // de abrir un fichero compartido que tocarían los diez. Al integrar, un
  // `<div id="panelCountriesNote">` bajo la tabla de mercados y esto sobra.
  /* Mismo criterio que las costuras de `19-registro.js`. */
  let notaPaises = document.getElementById('panelCountriesNote');
  if(!notaPaises){
    const t = document.getElementById('panelCountries');
    const caja = t && (t.closest ? t.closest('.tbl-wrap') || t.parentNode : t.parentNode);
    if(caja && caja.parentNode){
      notaPaises = document.createElement('div');
      notaPaises.id = 'panelCountriesNote';
      caja.parentNode.insertBefore(notaPaises, caja.nextSibling);
    }
  }
  if(notaPaises) notaPaises.innerHTML = !hayCiego ? '' :
    '<div class="note warn" style="margin-top:10px"><strong>Hay ventas cuyo mercado no se reconoce</strong>, agrupadas en «Otros mercados». '+
    'De ellas no se puede saber el tipo de IVA, así que su ingreso neto es el ingreso CON IVA y su margen sale más alto del real. '+
    'Suele ser un canal que el hub no tiene en el mapa (Reino Unido, ventas fuera de Amazon) o líneas sin canal ni país en el informe. '+
    'Su coste de producto sí está imputado: lo que falta es el IVA, y no se inventa.</div>';
}

/* =========================================================================
   8 · DATOS
   ========================================================================= */
function renderDatos(){
  document.getElementById('reportCatalog').innerHTML = REPORTS.map(r=>{
    const i = DB.imports[r.id];
    return '<div class="catcard '+(i?'has':'')+'"><div class="c-name">'+esc(r.label)+
      (r.onlyEn?' <span class="pill warn">solo inglés</span>':'')+'</div>'+
      '<div class="c-path">'+esc(r.path)+'</div>'+
      '<div class="c-path mut" style="font-style:italic">'+esc(r.en)+'</div>'+
      (r.warn?'<div class="c-path" style="color:var(--caution);margin-top:4px">⚠ '+esc(r.warn)+'</div>':'')+
      '<div class="c-state">'+(i? '<span class="pos">✓ '+num(i.count)+' filas</span>' : '<span class="mut">sin cargar</span>')+
      ' · <span class="mut">'+esc(r.feeds)+'</span></div>'+
      /* Un «✓ reconocido» sobre un informe que no llega a ningún número es la
         apariencia de que funciona. Estos tres se guardan enteros y todavía no
         alimentan nada, y eso se dice aquí. */
      (r.guardaSinUsar?'<div class="c-path" style="color:var(--caution);margin-top:4px">Se guarda entero, pero todavía no alimenta ningún cálculo del hub.</div>':'')+
      '</div>';
  }).join('');
  /* Aviso al pie del catálogo: el informe de pedidos está cargado y NO trae la
     columna de impuesto.

     `taxBasis()` deduce el IVA del tipo de cada país para que el margen y la
     comparación entre mercados no salgan del revés, pero deducir no es leer.
     El sitio donde esto se arregla de verdad no es Rentabilidad: es aquí,
     volviendo a descargar el informe con la columna. Decirlo solo junto al
     margen es decirlo donde ya no se puede hacer nada. */
  const avisoIva = document.getElementById('dataTaxWarn');
  if(avisoIva){
    const S = salesRows({from:null, country:'ALL'});
    const sinCol = S.filter(r=>!r.taxSeen), rev = S.reduce((a,r)=>a+r.revenue,0);
    const revSin = sinCol.reduce((a,r)=>a+r.revenue,0);
    avisoIva.innerHTML = !sinCol.length ? '' :
      '<div class="note warn" style="margin-top:12px"><strong>El informe de pedidos no trae la columna de impuesto</strong> en '+
      num(sinCol.length)+' de '+num(S.length)+' líneas ('+num(rev>0?revSin/rev*100:0,0)+' % del ingreso). '+
      'Sin ella no se puede leer el IVA, así que el hub lo <strong>deduce</strong> del tipo de cada país y marca todo lo que dependa de esa base como estimado. '+
      'Es utilizable, pero no es una medición: vuelve a descargar «Todos los pedidos» asegurándote de que incluye <em>item-tax</em> / <em>Impuesto del artículo</em>. '+
      'Con la columna, el margen y la comparación entre mercados dejan de depender de un supuesto.</div>';
  }
  const F = freshness();
  const nMap = Object.keys(DB.mappings||{}).length;
  const mapInfo = document.getElementById('mapInfo');
  if(mapInfo) mapInfo.innerHTML = nMap
    ? '<strong>'+nMap+' asignación'+(nMap===1?'':'es')+' de columnas guardada'+(nMap===1?'':'s')+'.</strong> '+
      'Cuando sueltes un informe con esas mismas columnas lo reconoceré sin preguntarte nada. '+
      'Si Amazon cambia el formato y algo deja de cuadrar, olvídalas y se vuelven a aprender.'
    : 'Todavía no hay asignaciones guardadas. Se crean solas la primera vez que asignas columnas a mano.';
  tbl('dataState','<tr><th>Informe</th><th class="num">Filas</th><th class="num">Columnas</th><th>Reconocido por</th><th>Archivo</th><th class="num">Antigüedad</th></tr>'+
    (F.length ? F.map(f=>{
      const i=DB.imports[f.r.id];
      const c = f.age<=3?'pos':(f.age<=10?'warn':'neg');
      return '<tr><td class="name">'+esc(f.r.label)+'</td><td class="num">'+num(f.count)+'</td>'+
        '<td class="num mut">'+(i.cols||'—')+'</td>'+
        '<td class="name mut" style="font-size:11.5px">'+esc(i.how||'—')+'</td>'+
        '<td class="name mut" style="font-size:11.5px">'+esc(i.file)+'</td>'+
        '<td class="num '+c+'">'+(f.age===0?'hoy':f.age+' d')+'</td></tr>';
    }).join('') : '<tr><td colspan="6" class="name mut">Nada importado todavía.</td></tr>'));

  renderDatosFicheros();
}


/* =========================================================================
   8b · HISTÓRICO (M0)
   ========================================================================= */
function renderHistorico(){
  const S = historyStats();
  const nav = document.getElementById('navHist'); if(nav) nav.textContent = S.span || 0;

  /* --- aviso de copia de seguridad y de arranque --- */
  const due = backupDue();
  let b = '';
  if(!S.days && !S.months){
    b = '<div class="note-box warn" style="margin-top:0"><strong>El histórico está vacío y el reloj corre.</strong> '+
        'Importa el informe de <em>Todos los pedidos</em> en la pestaña Datos: trae consigo entre 30 y 120 días de pasado, '+
        'así que la primera importación no empieza el histórico hoy, lo rellena hacia atrás. '+
        'El de inventario, en cambio, solo puede fecharse hoy: el stock de ayer ya no existe en ningún sitio. '+
        '<button class="btn sm primary" style="margin-left:8px" onclick="go(\'datos\')">Importar ahora</button></div>';
  } else if(due>=999){
    b = '<div class="note-box stop" style="margin-top:0"><strong>Nunca has descargado una copia de seguridad.</strong> '+
        'El histórico vive en el almacenamiento de este navegador y en ningún otro sitio: si borras datos de navegación, '+
        'cambias de equipo o el navegador decide liberar espacio, desaparece y no se puede volver a descargar de Amazon. '+
        '<button class="btn sm primary" style="margin-left:8px" onclick="exportData()">Descargar ahora</button></div>';
  } else if(due>0){
    b = '<div class="note-box warn" style="margin-top:0"><strong>Han pasado '+due+' días desde tu última copia.</strong> '+
        'Descárgala: es el minuto mejor invertido de la semana. '+
        '<button class="btn sm primary" style="margin-left:8px" onclick="exportData()">Descargar</button></div>';
  } else {
    b = '<div class="note-box info" style="margin-top:0"><strong>Copia de seguridad al día</strong> — la última es de hace '+
        (S.backupAge===0?'menos de un día':S.backupAge+' día'+(S.backupAge===1?'':'s'))+'. '+
        'Guárdala fuera de este equipo: el histórico no se puede volver a pedir a Amazon.</div>';
  }
  document.getElementById('histBanner').innerHTML = b;

  const kb = S.bytes/1024, pct = S.dbBytes/(5*1024*1024)*100;
  document.getElementById('histKpis').innerHTML =
    kpi('Historia acumulada', S.span ? num(S.span)+' d' : '—', S.first ? 'desde el '+S.first : 'sin empezar', S.span>0?'accent':'warn')+
    kpi('Días con detalle', num(S.days), S.months? num(S.months)+' mes'+(S.months===1?'':'es')+' compactado'+(S.months===1?'':'s') : 'se compacta a los 90 días','')+
    kpi('Fotos de stock', num(S.withStock), S.withStock? 'una por día importado' : 'importa el inventario FBA', S.withStock?'pos':'warn')+
    kpi('Unidades archivadas', num(S.units), fmt(S.rev,0)+' de ventas','')+
    kpi('Importaciones', num(S.log),'registradas con su fecha','')+
    kpi('Espacio ocupado', (kb<1024? num(kb,0)+' KB' : num(kb/1024,1)+' MB'), num(pct,1)+'% del límite del navegador', pct>70?'warn':'pos');

  /* --- serie diaria --- */
  const SER = historySeries(90);
  const max = Math.max.apply(null, SER.map(x=>x.units).concat([1]));
  document.getElementById('histChart').innerHTML = SER.map(x=>{
    const h = x.has ? Math.max(2, x.units/max*100) : 100;
    const col = !x.has ? 'var(--hair)' : (x.partial ? 'var(--caution)' : (x.units ? 'var(--brand)' : 'var(--muted-2)'));
    const t = x.has ? (x.d.toLocaleDateString('es-ES')+': '+num(x.units)+' ud · '+fmt(x.rev,0)+(x.stock?' · foto de stock':'')+(x.partial?' · día incompleto':''))
                    : (x.d.toLocaleDateString('es-ES')+': sin dato');
    return '<div class="cbar" style="height:'+h.toFixed(1)+'%;background:'+col+';opacity:'+(x.has?1:.45)+'" title="'+esc(t)+'"></div>';
  }).join('');
  document.getElementById('histAxis').innerHTML = '<span>-90 d</span><span>-60 d</span><span>-30 d</span><span>hoy</span>';

  const gaps = SER.filter(x=>!x.has).length;
  let v;
  if(!S.days && !S.months){
    v = 'Sin nada archivado todavía. Este módulo no se ve trabajar: su valor aparece a los tres meses, cuando puedas comparar '+
        'un mes con el anterior y saber si la caída de ventas es tuya o es la categoría.';
  } else {
    v = '<strong>'+num(S.span)+' días de historia propia</strong> desde el '+S.first+'. ';
    if(gaps>0) v += 'Quedan '+gaps+' días de los últimos 90 sin dato, que son los anteriores a tu primera importación o los que el informe no cubría. ';
    v += 'A partir de los 90 días el detalle diario se resume a mes: se conservan unidades, ingreso, impuesto y días sin stock, '+
         'y se suelta la línea a línea. Es lo que evita que el navegador se ahogue sin perder nada de lo que después se consulta.';
    if(S.cut) v += '<br><br><span class="mut">Compactado hasta el '+S.cut+'. Los días anteriores a esa fecha ya no se reescriben aunque vuelvas a importar un informe antiguo.</span>';
  }
  /* B3 · UN DÍA YA ARCHIVADO QUE CAMBIA SE DICE. Arreglar el huso horario mueve
     los pedidos de 22:00–24:00 UTC al día siguiente, y eso reescribe días de la
     serie que ya estaban guardados. El histórico es lo único que no se puede
     reconstruir descargando informes otra vez, así que cada reescritura queda
     registrada con su fecha, su antes y su después. Las fotos de stock no se
     reescriben nunca: ahí gana la que ya estaba y el choque también se anota. */
  const Hv = hist();
  const rev = (Hv.rev||[]).slice(0,12);
  if(rev.length){
    v += '<br><br><div class="note-box warn" style="margin:0"><strong>'+num((Hv.rev||[]).length)+
      ' cambio'+((Hv.rev||[]).length===1?'':'s')+' sobre días que ya estaban archivados.</strong> '+
      'No se han hecho en silencio: esto es lo que cambió y cuándo.<ul style="margin:8px 0 0 18px;padding:0">'+
      rev.map(x=>'<li style="margin-bottom:3px"><strong>'+esc(x.k)+'</strong> · '+esc(x.q)+' · '+
        (x.a===null||x.a===undefined ? 'no había nada' : esc(String(x.a)))+' → '+esc(String(x.b))+
        ' <span class="mut">('+esc(x.n||'')+')</span></li>').join('')+
      '</ul></div>';
  }
  /* D5 · de qué día es la foto de stock que hay archivada. */
  if(typeof stockSnapshotDate==='function'){
    /* INTEGRACIÓN · stockSnapshotDate() devuelve {k, src, why}, no un Date. */
    const snapF = stockSnapshotDate() || {};
    const snap = snapF.k || null;
    const spread = (typeof stockSnapshotSpread==='function') ? stockSnapshotSpread() : {mismoDia:true};
    v += '<br><br><span class="mut"><strong>La foto de stock se fecha el día en que se descargó el informe</strong>, no el día en que se pulsa «Reconstruir desde lo importado». '+
      (snap ? 'La foto de stock se fecha el '+esc(snap)+' ('+esc(snapF.why||'')+'). '
            : 'Ahora mismo no consta la fecha de ninguna importación de inventario, así que reconstruir no archivaría ninguna foto: nada entra en el histórico sin saber de qué día es. ')+
      (snap && !spread.mismoDia ? 'El inventario FBA y el multipaís se importaron en días distintos ('+spread.dias.join(' y ')+'): la foto fundida lleva la más reciente. ' : '')+
      'Refechar una foto vieja como de hoy borra los días que estuvo agotado y convierte la velocidad real en la media simple sin avisar.</span>';
  }
  document.getElementById('histVerdict').innerHTML = v;

  /* --- velocidad real --- */
  const V = velocityStats(30);
  const pm = prodBySku();
  tbl('histVelTable','<tr><th>SKU</th><th class="num">Días observados</th><th class="num">Sin stock</th>'+
    '<th class="num">Unidades</th><th class="num">Media simple</th><th class="num">Velocidad real</th><th class="num">Diferencia</th></tr>'+
    (V.length ? V.slice(0,40).map(r=>{
      const p = pm[String(r.sku).toLowerCase()];
      const dif = r.real - r.simple;
      return '<tr><td class="name"><strong>'+esc(r.sku)+'</strong>'+
        (p&&p.name&&p.name!==r.sku?'<br><span class="mut" style="font-size:11px">'+esc(p.name)+'</span>':'')+'</td>'+
        '<td class="num mut">'+num(r.observed)+'</td>'+
        '<td class="num '+(r.oos>0?'neg':'mut')+'">'+(r.oos?num(r.oos)+' d':'—')+'</td>'+
        '<td class="num">'+num(r.units)+'</td>'+
        '<td class="num mut">'+num(r.simple,2)+'</td>'+
        '<td class="num" style="font-weight:600">'+num(r.real,2)+'</td>'+
        '<td class="num '+(dif>0.05?'warn':'mut')+'">'+(dif>0.005? '+'+num(dif/Math.max(r.simple,0.0001)*100,0)+'%' : '—')+'</td></tr>';
    }).join('') : '<tr><td colspan="7" class="name mut">Todavía no hay días archivados con ventas. Importa el informe de pedidos.</td></tr>'));

  const withOos = V.filter(r=>r.oos>0);
  /* Cuántas fotos de stock hay DENTRO de la ventana. La rotura se detecta
     comparando stock cero con venta cero, así que sin fotos no se detecta
     nada, y decir «no se ha detectado ninguna rotura» sin haber mirado es
     presentar una ausencia de medición como una medición: justo lo que la
     norma del proyecto prohíbe. */
  const H0 = hist();
  const desde = iso(addDays(today(), -30));
  const conFoto = Object.keys(H0.d||{}).filter(k=>k>=desde && H0.d[k].k).length;
  let vn = '';
  if(!V.length){
    vn = 'Sin datos para calcular velocidad todavía.';
  } else {
    vn = 'Ventana de 30 días, excluyendo hoy porque el informe del día en curso siempre viene incompleto. ';
    if(withOos.length) vn += '<strong>'+withOos.length+' referencia'+(withOos.length===1?'':'s')+' con días sin stock detectados.</strong> '+
      'Su velocidad real está por encima de la media simple, así que si repones con la media simple te vuelves a quedar corto. ';
    else if(!conFoto) vn += '<strong>No puedo saber si hubo rotura de stock:</strong> no hay ninguna foto de inventario archivada dentro de esta ventana. '+
      'La velocidad real que ves es igual a la media simple porque no hay con qué corregirla, y eso la deja por debajo de la verdadera si algún día se agotó algo. '+
      'Importa el informe de inventario junto con el de pedidos, y cada vez que lo hagas. ';
    else if(conFoto<10) vn += 'No se ha detectado ningún día de rotura, pero solo hay <strong>'+conFoto+' foto'+(conFoto===1?'':'s')+' de inventario</strong> en los 30 días: los demás son interpolación, no medición. Con una foto semanal se conoce el stock de un día de cada siete. ';
    else vn += 'No se ha detectado ningún día de rotura en la ventana, sobre '+conFoto+' días con foto de inventario. ';
    vn += '<br><br><span class="mut">Cómo se detecta un día sin stock: se arrastra hacia delante la última foto de inventario conocida y '+
      'un día cuenta como roto solo si esa foto estaba a cero <em>y</em> además ese día no se vendió ni una unidad. Las dos condiciones juntas, '+
      'porque un stock a cero con ventas significa que la foto es vieja y un día sin ventas con stock es simplemente un día flojo. '+
      'La consecuencia práctica: la precisión de este número depende de cada cuánto importas el inventario. Importando una vez por semana '+
      'sabes el stock de un día de cada siete, y los seis restantes son una interpolación conservadora, no una medición.</span>';
  }
  document.getElementById('histVelNote').innerHTML = vn;

  /* --- registro de importaciones --- */
  const H = hist();
  tbl('histLogTable','<tr><th>Cuándo</th><th>Informe</th><th class="num">Filas</th><th>Archivo</th><th>Reconocido por</th></tr>'+
    (H.log.length ? H.log.slice(0,40).map(x=>{
      const d = new Date(x.t), age = daysBetween(d, today());
      return '<tr><td class="name">'+d.toLocaleDateString('es-ES')+' <span class="mut" style="font-size:11px">'+
        (age===0?'hoy':'hace '+age+' d')+'</span></td>'+
        '<td class="name">'+esc(x.l||x.r)+'</td><td class="num">'+num(x.n)+'</td>'+
        '<td class="name mut" style="font-size:11.5px">'+esc(x.f||'—')+'</td>'+
        '<td class="name mut" style="font-size:11.5px">'+esc(x.h||'—')+'</td></tr>';
    }).join('') : '<tr><td colspan="5" class="name mut">Ninguna importación registrada todavía.</td></tr>'));
}

/* =========================================================================
   9 · RENTABILIDAD
   ========================================================================= */
function renderRent(){
  const P = pnl();
  /* Red por si `25-metricas.js` no estuviera: la pantalla degrada a «—» y a
     sin insignia en vez de reventar y dejar el Panel entero en blanco. Un
     módulo ausente tiene que notarse en lo que falta, no en lo que se rompe. */
  const _pct  = (typeof pctSeguro==='function') ? pctSeguro
              : function(){ return {texto:'—', ok:false, razon:'falta el módulo de métricas'}; };
  const _pill = (typeof pillCalidad==='function') ? pillCalidad : function(){ return ''; };
  const _casc = (typeof cascada==='function') ? cascada
              : function(p){ return {lineas:[], resultado:{valor:p.profit, calidad:'desconocido'},
                                     calidad:'desconocido', hayFijos:DB.expenses.length>0,
                                     etiquetaResultado: DB.expenses.length>0 ? 'Beneficio neto' : 'Margen de contribución',
                                     avisoFijos:'', cuenta:{}, faltan:[], suma:p.profit}; };

  /* «Medido» solo cuando la liquidación cubre el periodo entero. Cubriendo una
     parte, el número es una mezcla y decirlo medido es justo lo que hace que
     alguien se lo crea sin mirarlo. */
  /* La decisión se toma sobre el valor SIN redondear: con una cobertura del
     99,97 % el redondeo la subía a 100 y la insignia saltaba a «medido», que
     es justamente la etiqueta que hace que alguien se crea el número.
     Y al enseñarlo se trunca en 99, para que «100 %» solo aparezca cuando de
     verdad lo es: un 100 redondeado dice lo mismo que la insignia que acabamos
     de quitar. */
  const covFull = (P.feeCoverPct||0) >= 99.995;
  const cov = covFull ? 100 : Math.min(99, Math.floor(P.feeCoverPct||0));
  const badge = (covFull && P.baseQuality==='medida' && !P.adSpanUnknown) ? '<span class="pill go">medido</span>'
              : cov>0    ? '<span class="pill warn">'+cov+'% medido</span>'
              :            '<span class="pill warn">estimado</span>';
  /* El tipo efectivo se enseña calculado, no como una constante: la comisión
     sale del % de cada producto y el catálogo puede mezclar categorías. */
  const tipoEf = P.grossInc>0 ? num(P.referral/P.grossInc*100,1)+'%' : '—';
  const cobTxt = covFull ? 'de la liquidación'
               : cov>0    ? cov+'% de la liquidación · el resto estimado al '+tipoEf
               :            'estimada al '+tipoEf+' · el % de cada producto';
  document.getElementById('pnlKpis').innerHTML =
    kpi('Ingresos', fmt(P.grossInc,0), 'con IVA · '+num(P.units)+' ud','accent')+
    kpi('Beneficio', fmt(P.profit,0), covFull?'comisiones reales':(cov>0?'comisiones '+cov+'% reales':'comisiones estimadas'), P.profit>0?'pos':'neg')+
    (function(){ const m = _pct(P.profit, P.net, P.units);
      return kpi('Margen neto', m.texto,
        !m.ok ? m.razon
        : (P.baseQuality==='medida' ? 'sobre ingreso sin IVA'
          : P.baseQuality==='estimada' ? 'sobre ingreso sin IVA · IVA DEDUCIDO del tipo de cada país, no leído del informe'
          : 'sobre ingreso sin IVA · hay ventas sin país: su IVA no se puede deducir'),
        m.ok ? (P.margin>=TARGET.net?'pos':(P.margin>0?'warn':'neg')) : ''); })()+
    kpi('Coste de producto', fmt(P.cogs,0),
        P.cogsKnown<P.units ? (num(P.units-P.cogsKnown)+' ud sin coste cargado')
                            : (costMethodInfo().name.toLowerCase()+' · '+num(P.costMeasuredPct||0,0)+' % con lote'),
        P.cogsKnown<P.units ? 'warn' : ((P.costMeasuredPct||0)>=90?'':'warn'))+
    kpi('Publicidad', fmt(P.ppc,0),'TACOS '+num(P.tacos,1)+'%', P.tacos<=TARGET.tacos?'pos':'warn')+
    (P.ship>0
      ? kpi('Reparto de canal', num(P.fbaUnits)+' / '+num(P.fbmUnits),'unidades FBA / FBM','')
      : kpi('Reembolsos', fmt(P.reimb,0),'recuperado de Amazon',''));

  /* M1.2 · la cuenta de resultados se PINTA desde `cascada()`, que es la misma
     descomposición que enseña la pantalla de Cascada. Antes esta tabla se
     construía a mano, línea por línea, con sus propias etiquetas de «estimado»
     decididas aquí: dos sitios calculando lo mismo acaban siempre divergiendo,
     que es la lección de `iso()` y la de `refPctOf()`. Ahora hay una sola
     descomposición y dos pantallas que la enseñan.

     Y las líneas ya no desaparecen cuando valen cero. Una línea que no está es
     invisible; una línea que pone «—» y «desconocido» se ve, y es lo que
     distingue «no tuve devoluciones» de «no tengo el informe de devoluciones».
     El importe que se suma sigue siendo el de `pnl()`: el desglose y el total
     no pueden separarse ni un céntimo. */
  const K = _casc(P);
  const filaK = x => {
    const vacia = x.calidad==='desconocido' && Math.abs(x.valor) < 0.005;
    return '<tr'+(x.total?' class="tot"':'')+' data-linea="'+x.id+'" data-calidad="'+x.calidad+'">'+
      '<td class="name">'+esc(x.etiqueta)+' '+_pill(x.calidad)+
        (x.nota?'<br><span class="mut" style="font-size:11px">'+x.nota+'</span>':'')+'</td>'+
      '<td class="num '+(x.total ? (x.valor>0?'pos':'neg') : (x.valor<0?'neg':''))+'">'+
        (vacia ? '—' : fmt(x.valor,0))+'</td></tr>';
  };
  tbl('pnlTable','<tr><th>Concepto '+badge+'</th><th class="num">Importe</th></tr>'+
    K.lineas.map(filaK).join('')+
    (K.hayFijos ? '' :
      '<tr><td colspan="2" class="name" style="padding-top:10px">'+
      '<span class="mut" style="font-size:11.5px">'+K.avisoFijos+'</span></td></tr>'));

  const rows=[['IVA'+(P.baseQuality==='medida'?'':' (deducido)'),P.tax,'#9aa8ac'],['Comisión Amazon',P.referral,'#c2410c'],['Tarifas FBA',P.fba,'#ea580c'],
    ['Envío propio (FBM)',P.ship,'#b45309'],
    ['Almacenaje y otras',P.storage+P.otherFee,'#64748b'],['Coste de producto',P.cogs,'#7c3aed'],
    ['Publicidad',P.ppc,'#0284c7'],['Gastos fijos',P.fixed,'#475569'],
    /* Regla 4 · la barra de abajo se llama como la llama la cascada: sin gastos
       fijos cargados, lo que queda no es beneficio. */
    [K.etiquetaResultado,P.profit,P.profit>0?'#15803D':'#B91C1C']];
  const max = Math.max.apply(null,rows.map(r=>Math.abs(r[1])).concat([1]));
  document.getElementById('pnlWaterfall').innerHTML = rows.map(r=>
    '<div class="wrow"><span class="wname">'+r[0]+'</span><span class="wbar"><i style="width:'+
    Math.min(100,Math.abs(r[1])/max*100).toFixed(1)+'%;background:'+r[2]+'"></i></span>'+
    '<span class="wval" style="color:'+(r[0]===K.etiquetaResultado?r[2]:'#516066')+'">'+fmt(r[1],0)+'</span></div>').join('');

  const S = skuStats();
  tbl('skuTable','<tr><th>ABC</th><th>SKU</th><th class="num">Unid.</th><th class="num">Ventas</th>'+
    '<th class="num">Coste</th><th class="num">Margen</th><th class="num">Beneficio</th><th style="width:90px">% acum.</th></tr>'+
    (S.length? S.map(r=>
      '<tr><td><span class="pill '+(r.abc==='A'?'go':r.abc==='B'?'core':r.abc==='C'?'warn':'stop')+'">'+r.abc+'</span></td>'+
      '<td class="name"><strong>'+esc(r.sku)+'</strong>'+(r.hasCost?'':' <span class="pill warn">sin coste</span>')+'</td>'+
      '<td class="num">'+num(r.units)+'</td><td class="num">'+fmt(r.revenue,0)+'</td>'+
      '<td class="num mut">'+fmt(r.cogs,0)+'</td>'+
      /* M1.2 · con menos de diez unidades el porcentaje no se enseña: un margen
         del 38 % sacado de cuatro ventas no es información, es ruido con forma
         de dato, y es sobre esta columna sobre la que se decide qué producto se
         empuja y cuál se retira. El motivo va en el `title`, para que el hueco
         no parezca un fallo de la pantalla. */
      (function(){ const p = _pct(r.profit, r.netRev, r.units);
        return '<td class="num '+(p.ok ? (r.margin>=TARGET.net?'pos':r.margin>0?'warn':'neg') : 'mut')+
               '" title="'+esc(p.ok?'':p.razon)+'">'+p.texto+'</td>'; })()+
      '<td class="num '+(r.profit>0?'pos':'neg')+'" style="font-weight:600">'+fmt(r.profit,0)+'</td>'+
      '<td><div class="bar"><i style="width:'+Math.min(100,r.cum).toFixed(0)+'%"></i></div></td></tr>').join('')
      : '<tr><td colspan="8" class="name mut">Importa el informe de pedidos para ver la rentabilidad por SKU.</td></tr>'));

  const A=S.filter(r=>r.abc==='A'), D=S.filter(r=>r.profit<=0);
  let v='';
  if(S.length){
    v='<strong>'+A.length+' de '+S.length+' productos generan el 80% de tu beneficio.</strong> ';
    if(A.length<=2 && S.length>3) v+='Es una concentración alta: si Amazon suspende uno de esos listados o entra un competidor agresivo, el negocio se para. Diversificar no es una aspiración, es gestión de riesgo. ';
    if(D.length) v+='<span style="color:var(--stop)">'+D.length+' producto'+(D.length===1?'':'s')+' pierde'+(D.length===1?'':'n')+' dinero y consume atención, stock y caja que deberían ir a los de categoría A. La decisión no es optimizarlos: es subirles el precio, renegociar el coste o retirarlos.</span> ';
    /* El informe de términos de búsqueda no trae fecha por fila pero sí su
       propio rango. Cargar su gasto entero contra cualquier periodo hacía que
       el margen fuese de −58,6 % a 30 días y de −13,6 % con «Todo», con las
       mismas ventas todos los días. Se prorratea, y se dice que se prorratea. */
    /* El aviso de solape vivía detrás de `adDays>0`, así que el caso peor —el
       informe que no dice qué periodo cubre— era justo el único mudo. */
    if(P.adSpanUnknown)
      v+='<br><br><strong>El informe de publicidad no trae su rango de fechas</strong>, así que no se puede '+
         'prorratear: los '+fmt(P.ppc,0)+' de gasto se están cargando ENTEROS al periodo que estés mirando, '+
         'sea de una semana o de un año. Mirando un periodo largo, el beneficio que ves está por encima del real. '+
         'Descarga el informe de términos de búsqueda con las columnas de fecha de inicio y fin.';
    if(P.adDays>0 && Math.round(P.adSolapePct)<100)
      v+='<br><br>El informe de publicidad cubre '+num(P.adDays)+' días'+
         (P.adDesde?' ('+P.adDesde.toLocaleDateString('es-ES')+' a '+P.adHasta.toLocaleDateString('es-ES')+')':'')+
         ' y solapa el <strong>'+num(P.adSolapePct,0)+'%</strong> del periodo que estás mirando. '+
         'El gasto que ves está prorrateado suponiendo que inviertes parejo: es una cifra ajustada, no medida. '+
         (Math.round(P.adSolapePct)===0 ? 'Con cero solape, descárgate el informe del periodo que quieres analizar antes de fiarte del TACOS.' : '');
    if(P.retUnits>0){
      v+='<br><br>Las '+num(P.retUnits)+' devoluciones del periodo cuestan '+fmt(P.returnsCost,0)+': se devuelve el ingreso, Amazon reintegra la comisión menos la tasa de gestión del reembolso, y la tarifa de logística no vuelve.';
      if(P.retDescartadas>0)
        v+=' De ellas, '+num(P.retDescartadas)+' son de referencias que no han vendido nada en este periodo, así que no se les puede poner precio y no se cobran: el coste real de las devoluciones es mayor que este.';
      if(P.retRepartidas)
        v+=' <strong>El informe de devoluciones no trae país.</strong> Estás mirando un solo mercado, así que las devoluciones se reparten por la cuota de ventas de ese mercado en cada referencia. Es un reparto, no una medición: si este país devuelve más o menos que la media, el número se desvía.';
      if(P.retSinEstado>0)
        v+=' De ellas, '+num(P.retSinEstado)+' vienen sin estado en el informe, así que doy por perdido su coste de producto: si volvieron vendibles, tu beneficio real es algo mayor que este.';
      v+=' <span class="mut">No está incluida la tasa de procesamiento de devolución, que depende de la categoría y del porcentaje de devoluciones de cada referencia: si Amazon te la cobra, tu beneficio es menor que este.</span>';
    }
    /* Solo cuando es verdad: desde la tarde del 3-10-2026, con un informe que
       trae país, la publicidad ya es la de este mercado. */
    if(countryFilter!=='ALL' && P.ppc>0 && P.ppcPaisSinDato)
      v+='<br><br>Estás filtrando por un solo mercado y '+(P.ppcSource==='diario' ? 'el gasto de publicidad sale del gasto diario de ajustes, que es de toda la cuenta'
        : P.ppcPaisSinPositivos ? 'en el informe de publicidad ningún país tiene gasto positivo (lo único con país son abonos), así que no hay proporción con la que repartirlo'
        : 'el informe de publicidad no trae país')+': el gasto que ves es el de <strong>todos</strong> los mercados. El margen de este país sale más bajo de lo real.';
    else if(countryFilter!=='ALL' && P.ppcPaisAbono>0.005)
      v+='<br><br>La publicidad es la de este mercado, con un ajuste: en algún país un abono supera el gasto, así que ese país queda en cero y los '+fmt(P.ppcPaisAbono,2)+
        ' que sobran del abono se descuentan del resto de países en proporción a su gasto. La suma de los países es el total. Es un reparto, no una medición.'+
        (Math.abs(P.ppcPaisRepartido||0)>0.005 ? ' Además, '+fmt(P.ppcPaisRepartido,2)+' vienen de filas sin país, repartidas en proporción.' : '');
    else if(countryFilter!=='ALL' && Math.abs(P.ppcPaisRepartido||0)>0.005)
      v+='<br><br>La publicidad es la de este mercado. '+fmt(P.ppcPaisRepartido,2)+' vienen de filas del informe que no dicen país, repartidas en la misma proporción que las que sí lo dicen: es un reparto, no una medición.';
    /* Pedir «12 meses» con un informe de cuatro no convierte los otros ocho en
       meses de venta cero: convierte el informe en insuficiente. Los gastos
       fijos sí se cuentan por los días pedidos, así que el margen sale más bajo
       de lo real, y eso hay que decirlo en vez de dejar que parezca un dato. */
    if(P.dataDays>0 && P.dataDays < P.periodDaysReal)
      v+='<br><br><strong>El informe de pedidos cubre '+num(P.dataDays)+' días de los '+num(P.periodDaysReal)+' que estás mirando.</strong> Las ventas son las que hay; los gastos fijos, en cambio, se cuentan por los '+num(P.periodDaysReal)+' días completos, así que el margen que ves está por debajo del real. Descarga un informe más largo o mira un periodo más corto.';
    /* Qué se ha podido leer del informe de tarifas y qué no. Sin esto, un
       fichero de nueve tiendas y tres divisas del que solo sirven las filas en
       euros se presentaba como si hubiera alimentado el catálogo entero. */
    /* Divisa · una sola línea en zlotys de 238 sobrestimaba el ingreso un
       1,19 %. Excluirla y decirlo es más honesto que convertirla con un tipo
       que no tenemos. */
    /* El detector de tipo reducido. Va el primero del veredicto porque es, con
       diferencia, el que más dinero mueve de todo lo que enseña esta pantalla. */
    if(P.vatVentasReducidas>0){
      const V = P.vat||{};
      const paises = Object.keys(V.porPais||{}).filter(k=>V.porPais[k].dif>0)
        .sort((a,b)=>V.porPais[b].dif-V.porPais[a].dif)
        .map(k=>k+' '+fmt(V.porPais[k].dif,0)).join(' · ');
      const cods = Object.keys(V.porCodigo||{});
      v += '<br><br><strong style="color:var(--stop)">'+num(P.vatVentasReducidas)+
        ' ventas con un tipo de IVA inferior al general · diferencia '+fmt(V.diferencia,2)+'</strong>'+
        (paises?'<br>'+paises:'')+
        (cods.length?'<br>Código fiscal de producto en el informe: <strong>'+cods.join(', ')+'</strong>. '+
          'Si tus productos no son lo que dice ese código, el tipo reducido no les toca y la diferencia es una deuda, no un ahorro.':'')+
        (V.difDelMercado>0?'<br>De esa diferencia, '+fmt(V.difDelMercado,2)+' responde Amazon como sujeto pasivo y no te la van a reclamar a ti.':'')+
        (V.diferenciaIvaIncluido>0?'<br>Esa cifra supone que la base de cada venta era la correcta. Si la gestoría '+
          'aplica el criterio de que el precio pagado ya incluía el IVA, la diferencia sería '+
          '<strong>'+fmt(V.diferenciaIvaIncluido,2)+'</strong>. Cuál toca lo decide ella: el hub resta la primera, que es la prudente.':'')+
        (V.reembolsosReducidos>0?'<br>Ya descontados '+num(V.reembolsosReducidos)+' reembolso'+(V.reembolsosReducidos===1?'':'s')+
          ' de ventas a tipo reducido: rectifican la base de la venta que anulan y restan '+fmt(-V.difReembolsos,2)+
          ' de la diferencia.':'')+
        (V.ventasB2BCero>0?'<br>'+num(V.ventasB2BCero)+' venta'+(V.ventasB2BCero===1?'':'s')+' a tipo cero a empresas con NIF-IVA '+
          '(entrega intracomunitaria o inversión del sujeto pasivo) no cuenta'+(V.ventasB2BCero===1?'':'n')+' como deuda.':'')+
        (V.sinResponsable>0?'<br>En '+num(V.sinResponsable)+' ventas el informe no dice quién responde, así que las cargo a tu cuenta: equivocarme por ahí es más barato que enseñarte un margen que no tienes.':'')+
        (P.vatSinVentas && P.vatSinVentas.meses.length?'<br><strong>'+fmt(P.vatSinVentas.difTuya,2)+' de esa deuda son de '+
          P.vatSinVentas.meses.join(', ')+', y de '+(P.vatSinVentas.meses.length===1?'ese mes':'esos meses')+
          ' no hay ni un pedido cargado.</strong> No se restan al beneficio de esta pantalla, porque no hay ingresos con los '+
          'que compararlos; la deuda sigue entera en IVA y en el dossier. Carga los pedidos de '+
          (P.vatSinVentas.meses.length===1?'ese mes':'esos meses')+' y entrará sola.':'')+
        '<br>Esto no es un fallo de cálculo del hub. Es una deuda fiscal real que el hub no veía, y por eso los márgenes de antes eran optimistas.';
    }
    if(P.ventasFueraDivisa>0){
      const d = Object.keys(P.ventasOtraDivisa).map(k=>num(P.ventasOtraDivisa[k])+' en '+k).join(', ');
      v += '<br><br><strong>'+num(P.ventasFueraDivisa)+' línea'+(P.ventasFueraDivisa===1?'':'s')+
           ' del informe de pedidos no está'+(P.ventasFueraDivisa===1?'':'n')+' en euros y queda'+
           (P.ventasFueraDivisa===1?'':'n')+' fuera del total</strong> ('+d+'). '+
           'Sumarla como si fueran euros inflaría el ingreso; convertirla haría falta un tipo de cambio que el hub no tiene.';
    }
    if(P.feeFilas>0){
      const divs = Object.keys(P.feeDivisas||{});
      let t = '<br><br>Informe de tarifas: <strong>'+num(P.feeFilas)+' filas</strong>';
      if((P.feeTiendas||[]).length>1) t += ' de <strong>'+P.feeTiendas.length+' tiendas</strong>';
      if(divs.length>1) t += ' en '+divs.length+' divisas ('+divs.join(', ')+')';
      t += '.';
      if(P.feeOtraDivisa>0) t += ' <strong>'+num(P.feeOtraDivisa)+' filas no están en euros y quedan fuera</strong>: '+
        'mezclar una tarifa en otra divisa con un ingreso en euros no da un número aproximado, da uno inventado. '+
        'Cuando haya tipos de cambio se podrán convertir; hasta entonces prefiero decírtelo.';
      if(P.feeSinFba>0) t += ' En '+num(P.feeSinFba)+' filas la tarifa de logística viene como «--», que es ausencia y no un cero: esas caen al valor por defecto.';
      if(P.feeSinTarifaPais>0) t += ' <strong>'+num(P.feeSinTarifaPais)+' unidades vendidas no tienen tarifa de su propio mercado</strong> en este informe, así que van con el valor por defecto del producto. No les pongo la de otro país: la comisión del mismo SKU no es la misma en las nueve tiendas.';
      v += t;
    }
    const cv = Math.round(P.feeCoverPct||0);
    if(cv<=0 && P.settleRows>0 && !P.settleMatched)
      v+='<br><br><strong>Hay una liquidación cargada y no reconozco sus columnas de tarifas.</strong> El fichero plano de Amazon tiene dos formatos y este lector entiende el que trae «item-related-fee-type». Las comisiones siguen estimadas al 15%: prefiero decírtelo a enseñarte 0 € de comisión y llamarlo medido.';
    else if(cv<=0) v+='<br><br>Estas cifras usan la comisión que tienes puesta en cada producto, no la que Amazon te cobró: no hay informe de liquidación cargado. Impórtalo y pasarán a ser dinero real contado. Y revisa ese porcentaje en Catálogo, porque el valor por defecto es 15% y en muchas categorías no lo es.';
    else if(cv<100) v+='<br><br>La liquidación cargada cubre el <strong>'+cv+'%</strong> de lo facturado en este periodo. Ese trozo son comisiones reales; el resto sigue estimado al 15%. Amazon liquida cada 14 días, así que para cubrir un trimestre hacen falta unas seis liquidaciones.';
  } else v='Sin datos de ventas todavía.';
  document.getElementById('abcVerdict').innerHTML=v;
}

/* =========================================================================
   10 · TESORERÍA
   ========================================================================= */
function renderTesoreria(){
  const cs=DB.settings.cash;
  ['cashStart','cashCycle','cashReserve','cashVat'].forEach((id,i)=>{
    const el=document.getElementById(id);
    if(el && document.activeElement!==el) el.value=[cs.start,cs.cycle,cs.reserve,cs.vat][i];
  });
  const C = cashProjection();
  const min = C.reduce((a,b)=>b.bal<a.bal?b:a, C[0]||{bal:0,k:0});
  const end = C[C.length-1]||{bal:0};
  const outPO = DB.pos.filter(p=>p.status!=='closed').reduce((a,p)=>a+
    (p.payments||[]).filter(x=>!x.paid).reduce((s,x)=>s+poAmount(p)*toNum(x.pct)/100,0),0);
  /* «En curso» es lo que todavía no ha llegado. Un pedido en estado `received`
     ya está en el almacén y ya lo valora Inventario: contarlo también aquí
     declaraba 10.000 € de capital para 5.000 € de género. */
  const tied = DB.pos.filter(p=>p.status!=='closed' && p.status!=='received')
                     .reduce((a,p)=>a+poAmount(p),0);
  document.getElementById('cashKpis').innerHTML =
    kpi('Caja hoy', fmt(toNum(cs.start),0),'saldo de partida','accent')+
    kpi('Caja mínima a 90 d', fmt(min.bal,0), 'día '+min.k+' · '+min.date.toLocaleDateString('es-ES'), min.bal<TARGET.cash?'neg':'pos')+
    kpi('Caja a 90 días', fmt(end.bal,0), end.bal>toNum(cs.start)?'genera caja':'consume caja', end.bal>toNum(cs.start)?'pos':'warn')+
    kpi('Pagos comprometidos', fmt(outPO,0),'anticipos y saldos pendientes', outPO>0?'warn':'')+
    kpi('Capital en mercancía', fmt(tied,0),'pedidos en curso','')+
    kpi('Colchón objetivo', fmt(TARGET.cash,0),'ajustable en el Panel','');

  const maxA = Math.max.apply(null, C.map(c=>Math.abs(c.bal)).concat([1]));
  const minB = Math.min.apply(null, C.map(c=>c.bal).concat([0]));
  const range = maxA - Math.min(0,minB) || 1;
  const zeroPct = (maxA/range)*100;
  document.getElementById('cashChart').innerHTML =
    '<div class="zeroline" style="top:'+zeroPct.toFixed(1)+'%"></div>' +
    C.map(c=>{
      const h = Math.max(0.8, Math.abs(c.bal)/range*100);
      const col = c.bal<0 ? 'var(--stop)' : (c.bal<TARGET.cash ? 'var(--caution)' : 'var(--brand)');
      /* Positivo crece hacia arriba desde la línea de cero; negativo cuelga
         hacia abajo. El signo tiene que verse en la forma, no solo en el color:
         un descubierto no puede parecer un día con caja de sobra. */
      const pos = c.bal>=0
        ? 'bottom:'+(100-zeroPct).toFixed(1)+'%;height:'+h.toFixed(1)+'%'
        : 'top:'+zeroPct.toFixed(1)+'%;height:'+h.toFixed(1)+'%';
      return '<div class="cbar" title="'+
        c.date.toLocaleDateString('es-ES')+': '+fmt(c.bal,0)+(c.po?' · pago de pedido '+fmt(c.po,0):'')+'">'+
        '<div class="cfill'+(c.bal<0?' neg':'')+'" style="'+pos+';background:'+col+'"></div></div>';
    }).join('');
  document.getElementById('cashAxis').innerHTML =
    '<span>hoy</span><span>+30 d</span><span>+60 d</span><span>+90 d</span>';

  const neg = C.filter(c=>c.bal<TARGET.cash);
  let v;
  /* El aviso rojo va PRIMERO. Estaba detrás de «no hay pedidos ni gastos», así
     que un usuario nuevo podía pasar noventa días por debajo del colchón, o
     directamente en negativo, sin ver una sola línea roja aquí — mientras el
     Panel, con los mismos datos, sí avisaba. Dos pantallas y dos veredictos
     opuestos es peor que no tener veredicto. */
  if(neg.length){
    v='<strong style="color:var(--stop)">Te quedas por debajo del colchón durante '+neg.length+' día'+(neg.length===1?'':'s')+', empezando el '+neg[0].date.toLocaleDateString('es-ES')+'.</strong> '+
      'Tres salidas por orden de preferencia: retrasar o fraccionar el próximo pedido de compra, negociar un plazo mayor con el proveedor, o buscar financiación. '+
      'La cuarta —reducir stock— parece la más fácil y es la más cara, porque romper cobertura activa la tarifa por bajo inventario y hunde el posicionamiento.';
  } else {
    v='<strong>La caja aguanta los 90 días por encima del colchón.</strong> Con '+fmt(end.bal-toNum(cs.start),0)+' de generación neta en el periodo, '+
      'tienes margen para un pedido adicional de hasta '+fmt(Math.max(0,min.bal-TARGET.cash),0)+' sin comprometer el mínimo de seguridad.';
  }
  if(!DB.pos.length && !DB.expenses.length){
    v+='<br><br>Y todavía le falta la mitad del cuadro: no has cargado ningún pedido de compra ni gastos fijos. '+
       'Cárgalos en Compras y aquí al lado y verás el hueco real entre pagar la fábrica y cobrar de Amazon, '+
       'que es donde se rompe la mayoría de vendedores en crecimiento.';
  }
  const M = C.meta||{};
  if(M.fueraDeVentana>0)
    v+='<br><br>Hay '+fmt(M.fueraDeVentana,0)+' de vencimientos que caen más allá de los 90 días: cuentan en «pagos comprometidos» y no en esta curva.';
  /* M3 · los tres agujeros por los que un pedido real deja la curva plausible y
     equivocada. Van en el veredicto, no en un console.warn: quien decide si
     cabe el pedido siguiente mira esta caja de texto. */
  if(M.sinCalendario>0.5)
    v+='<br><br><strong style="color:var(--stop)">Hay '+fmt(M.sinCalendario,0)+' de pedidos abiertos sin ningún vencimiento escrito.</strong> '+
       'Esta curva NO los gasta, porque no hay fecha en la que ponerlos, así que enseña más caja de la que vas a tener. '+
       'Repártelos en vencimientos dentro del pedido y vuelve a mirarla.';
  else if(M.sinCalendario < -0.5)
    v+='<br><br><strong style="color:var(--stop)">Hay pedidos cuyos vencimientos suman más del 100%:</strong> '+fmt(-M.sinCalendario,0)+' de más que esta curva sí está gastando.';
  if(M.sinFecha>0.5)
    v+='<br><br><strong style="color:var(--stop)">'+fmt(M.sinFecha,0)+' en vencimientos sin fecha resoluble</strong> (ancla en producción sin plazo de fabricación declarado, o fecha ilegible). '+
       'Cuentan en «pagos comprometidos» y no en la curva. Declara el plazo de fabricación del proveedor o pon fecha fija.';
  if(M.enDivisaSinTipo>0.5)
    v+='<br><br><strong style="color:var(--stop)">'+num(M.posSinTipo)+' pedido(s) en divisa sin tipo de cambio.</strong> '+
       'Sus importes entran en esta curva SIN convertir, o sea en su divisa leída como euros. Escribe el tipo a mano en cada pedido: el hub no consulta ninguno automático.';
  if(M.planPasados>0.5)
    v+='<br><br>Hay '+fmt(M.planPasados,0)+' en movimientos programados con fecha ya pasada. No se arrastran al día de hoy —a diferencia de un vencimiento de pedido, que es una deuda viva— así que si siguen pendientes, cámbiales la fecha.';
  if(M.planFuera>0.5)
    v+='<br><br>Y '+fmt(M.planFuera,0)+' en movimientos programados más allá de los 90 días, fuera de esta ventana.';
  v+='<br><br><span class="mut">Supuestos: las ventas se proyectan con la media del periodo seleccionado y sin estacionalidad, '+
     'el cobro de Amazon se libera cada ciclo reteniendo la reserva, y el IVA se paga el día 20 de cada mes. '+
     'La reposición de lo que vendes se descuenta a diario ('+fmt(M.dayCogsFlow||0)+'/día a coste puesto)'+
     (M.diasCubiertos>=1 ? ', salvo los primeros '+num(M.diasCubiertos,0)+' días, que ya los cubre la mercancía que tienes pedida' : '')+'. '+
     'El primer cobro de Amazon se sitúa a un ciclo completo desde hoy, que es el supuesto más prudente: si tu ciclo va por otro sitio, el mínimo cambia. '+
     'La estacionalidad de Q4 puede desviar esto sustancialmente: úsalo para detectar el problema, no para fijar el importe exacto.</span>';
  document.getElementById('cashVerdict').innerHTML=v;

  tbl('expenseTable','<tr><th>Concepto</th><th class="num">€/mes</th><th style="width:36px"></th></tr>'+
    (DB.expenses.length? DB.expenses.map(e=>
      '<tr><td class="name"><input type="text" value="'+esc(e.concept)+'" oninput="updExpense(\''+e.id+'\',\'concept\',this.value)"></td>'+
      '<td class="num" style="width:110px"><input type="number" step="10" value="'+toNum(e.amount)+'" oninput="updExpense(\''+e.id+'\',\'amount\',this.value)"></td>'+
      '<td><button class="icon-btn" onclick="delExpense(\''+e.id+'\')">✕</button></td></tr>').join('')+
      '<tr class="tot"><td class="name">Total mensual</td><td class="num">'+fmt(DB.expenses.reduce((a,e)=>a+toNum(e.amount),0),0)+'</td><td></td></tr>'
      : '<tr><td colspan="3" class="name mut">Sin gastos fijos. Añade gestoría, herramientas, almacén y cuota de Amazon.</td></tr>'));

  /* M3 · las cinco categorías y los movimientos programados. Viven en un panel
     que este render cuelga de la sección, porque `src/02-views.html` no es de
     este carril y la tabla de propiedad no le da vista nueva. */
  renderCashPlan(C);
}
function addExpense(){ DB.expenses.push({id:uid(),concept:'Nuevo gasto',amount:0}); saveDB(); renderTesoreria(); }
function updExpense(id,f,v){ const e=DB.expenses.find(x=>x.id===id); if(e){e[f]=v; saveDB(); if(f==='amount') renderTesoreria();} }
function delExpense(id){ DB.expenses=DB.expenses.filter(x=>x.id!==id); saveDB(); renderTesoreria(); }

/* =========================================================================
   11 · CATÁLOGO
   ========================================================================= */
function renderCatalogo(){
  const S = skuStats(), I = invStats();
  const sm={}; S.forEach(r=>sm[r.sku]=r);
  const im={}; I.forEach(r=>im[r.sku]=r);
  /* CARRIL 2 · la primera columna es la selección para el coste base en
     bloque, y la columna «Coste hoy» ya no imprime «0,00 € base» cuando no hay
     coste ninguno. Un cero ahí se lee como «cuesta cero euros», y con un coste
     de cero el margen de ese SKU sale entero e inventado. Lo que hay que decir
     es que NO SE SABE. La marca la pone costeConocido(), en src/21-catalogo.js. */
  tbl('productTable','<tr><th style="width:28px"><input type="checkbox" class="cat-sel-all" onchange="catSelTodos(this.checked)"></th>'+
    '<th>SKU</th><th>Producto</th><th>Canal</th><th>Proveedor</th><th class="num">Coste hoy</th>'+
    '<th class="num">Lotes</th><th class="num">Logística</th><th class="num">Stock</th><th class="num">Cobertura</th><th class="num">Beneficio</th><th style="width:70px"></th></tr>'+
    (DB.products.length? DB.products.map(p=>{
      const s=sm[String(p.sku)]||{}, i=im[String(p.sku)]||{};
      const sup=DB.suppliers.find(x=>x.id===p.supplierId);
      const fbm = p.channel==='FBM';
      const nl = prodLots(p).length;
      const c = unitCostAt(p, iso(today()));
      const conocido = (typeof costeConocido==='function') ? costeConocido(p) : (c.cost>0);
      const celdaCoste = !conocido
        ? '<td class="num" title="Este producto no tiene ni coste base ni ningún lote de compra. No vale cero: no se sabe lo que vale.">'+
            '<span class="cat-desconocido">coste desconocido</span></td>'
        : '<td class="num" title="'+(c.src==='lot'?'del último lote comprado':
            esc('coste base del producto, sin lote que lo respalde'+(p.costSource?' · '+p.costSource:'')))+'">'+
            fmt(c.cost)+(c.src==='lot'?'':' <span class="mut" style="font-size:10px">'+
              (p.costSource ? 'base · deducido' : 'base')+'</span>')+'</td>';
      return '<tr><td><input type="checkbox" class="cat-sel" data-id="'+p.id+'"'+
        ((typeof catSelMarcado==='function' && catSelMarcado(p.id)) ? ' checked' : '')+' onchange="catSelCuenta()"></td>'+
        '<td><strong>'+esc(p.sku)+'</strong></td><td class="name">'+esc(p.name)+'</td>'+
        '<td><span class="pill '+(fbm?'info':'core')+'">'+(fbm?'FBM':'FBA')+'</span></td>'+
        '<td class="name mut">'+(sup?esc(sup.name):'<span class="pill warn">sin asignar</span>')+'</td>'+
        celdaCoste+
        '<td class="num">'+(nl? '<a href="#" onclick="editProduct(\''+p.id+'\');return false">'+nl+'</a>'
                              : '<span class="pill warn">0</span>')+'</td>'+
        '<td class="num mut">'+fmt(fbm?toNum(p.fbmShip):toNum(p.fba))+'</td>'+
        '<td class="num">'+(i.qty!=null?num(i.qty):'—')+'</td>'+
        '<td class="num '+(i.cover<28?'neg':i.cover>154?'warn':'pos')+'">'+(i.cover?num(i.cover,0)+' d':'—')+'</td>'+
        '<td class="num '+((s.profit||0)>0?'pos':'neg')+'">'+(s.profit!=null?fmt(s.profit,0):'—')+'</td>'+
        '<td><button class="icon-btn" onclick="editProduct(\''+p.id+'\')">✎</button></td></tr>';
    }).join('')
    : '<tr><td colspan="12" class="name mut">Sin productos. Añade uno, o crea los que faltan desde el informe de listings activos, aquí abajo.</td></tr>'));
  /* CARRIL 2 · listings, coste en bloque, familias y SKU sin coste. Vive en
     src/21-catalogo.js para no abrir src/02-views.html, que es de todos. */
  try{ if(typeof renderCatalogoExtra==='function') renderCatalogoExtra(); }catch(e){ console.warn('catalogo extra',e); }
  try{ renderLotes(); }catch(e){ console.warn('lotes',e); }
}

/* =========================================================================
   11b · M1.1 · LOTES DE COSTE
   La pantalla tiene un trabajo por encima de listar lotes: decir qué parte del
   coste que estás viendo está respaldada por una compra real y qué parte es
   relleno. Un margen del 33 % calculado con la mitad de las unidades sin lote
   no es un margen del 33 %, es una estimación disfrazada de medición.
   ========================================================================= */
function renderLotes(){
  const box = document.getElementById('lotMethodBox'); if(!box) return;
  const m = costMethod();
  box.innerHTML =
    '<div style="display:flex;gap:9px;flex-wrap:wrap;align-items:center">'+
      '<span class="mut" style="font-size:12.5px">Cómo se costea cada venta:</span>'+
      COST_METHODS.map(x=>'<button class="btn sm'+(x.id===m?' primary':'')+'" onclick="setCostMethod(\''+x.id+'\')" title="'+esc(x.short)+'">'+x.name+'</button>').join('')+
    '</div>'+
    '<div class="note-box info" style="margin:10px 0 0;font-size:12.5px">'+esc(costMethodInfo().long)+'</div>';

  const C = lotCoverage();
  const relleno = C.stale + C.open + C.tail + C.base + C.none;
  document.getElementById('lotCoverage').innerHTML =
    '<div class="kpis">'+
    kpi('Unidades con lote', num(Math.round(C.lot))+' de '+num(C.units),
        C.units? num(C.pct,0)+' % del periodo respaldado por una compra real' : 'sin ventas en el periodo',
        C.units===0?'':(C.pct>=90?'pos':(C.pct>=50?'warn':'neg')))+
    kpi('Coste del periodo', fmt(C.cogs,0), 'método: '+costMethodInfo().name, '')+
    kpi('Productos con lotes', num(C.withLots)+' de '+num(C.products),
        C.lots+' lote'+(C.lots===1?'':'s')+' cargado'+(C.lots===1?'':'s'), C.withLots<C.products?'warn':'pos')+
    kpi('Unidades sin cuadrar', num(Math.round(relleno)),
        relleno? 'sin una compra con unidades detrás' : 'ninguna', relleno?'warn':'pos')+
    '</div>'+
    (C.lots && !C.stockKnown
      ? '<div class="note-box warn" style="margin:12px 0 0;font-size:12.5px"><strong>Falta el stock de algún SKU con ventas.</strong> '+
        'Sin saber cuántas unidades te quedan hoy no se puede hacer la única cuenta que cierra esto: '+
        '<em>comprado − vendido en el informe − stock de hoy</em>. Lo que sobre de esa resta se vendió antes de que empezara tu informe de pedidos, '+
        'y hasta que no se pueda restar, cualquier lote anterior al informe es una suposición. Se hace SKU a SKU: mira la columna «Stock hoy» del cuadre de abajo para ver cuáles faltan. Importa «Inventario de Logística de Amazon» y el cálculo se corrige solo.</div>'
      : '');

  /* Todos los lotes de todos los productos en una sola tabla: cargarlos es un
     trabajo de una tarde y hacerlo saltando entre cinco fichas es lo que hace
     que esa tarde no llegue nunca. */
  const all = [];
  DB.products.forEach(p=>(p.lots||[]).forEach(l=>all.push({p, l})));
  all.sort((a,b)=> String(b.l.date||'').localeCompare(String(a.l.date||'')) || String(a.p.sku).localeCompare(String(b.p.sku)));
  tbl('lotTable','<tr><th>Fecha</th><th>SKU</th><th class="num">Unidades</th><th class="num">Fábrica</th>'+
    '<th class="num">Flete/ud</th><th class="num">Coste puesto</th><th>Origen</th><th style="width:36px"></th></tr>'+
    (all.length ? all.map(({p,l})=>{
      const malo = !l.date || lotCost(l)<=0;
      return '<tr'+(malo?' style="opacity:.75"':'')+'>'+
        '<td class="name">'+(l.date? esc(l.date) : '<span class="pill warn">sin fecha</span>')+'</td>'+
        '<td><strong>'+esc(p.sku)+'</strong></td>'+
        '<td class="num">'+(toNum(l.qty)? num(l.qty) : '<span class="mut">—</span>')+'</td>'+
        '<td class="num">'+fmt(toNum(l.unit))+'</td>'+
        '<td class="num mut">'+fmt(toNum(l.freight))+'</td>'+
        '<td class="num"><strong>'+fmt(lotCost(l))+'</strong></td>'+
        '<td class="name mut">'+esc(l.ref||(l.poId?'pedido de compra':'manual'))+'</td>'+
        '<td><button class="icon-btn" onclick="lotEditModal(\''+p.id+'\',\''+l.id+'\')">✎</button></td></tr>';
    }).join('')
    : '<tr><td colspan="8" class="name mut">Todavía no hay lotes. Mientras no los haya, todo se costea con el coste base de cada producto, que es exactamente lo que hacía la versión anterior.</td></tr>'));

  /* Cuadre por SKU: comprado contra vendido más lo que queda. Es la cuenta que
     convierte «hay un lote» en «había unidades», y la que dice si falta cargar
     una compra o si sobra porque se vendió antes de que empezara el informe. */
  const B = (function(){ try{ return costOfSales(salesRows({from:null, country:'ALL'})).bal || {}; }catch(e){ return {}; } })();
  const ks = Object.keys(B);
  if(ks.length){
    tbl('lotBalTable','<tr><th>SKU</th><th class="num">Comprado</th><th class="num">Vendido neto</th>'+
      '<th class="num">Stock hoy</th><th class="num">Cuadre</th><th>Qué significa</th></tr>'+
      ks.sort().map(sk=>{
        const b = B[sk];
        const p = DB.products.filter(x=>String(x.sku).toLowerCase()===sk)[0];
        /* El cuadre se LEE del motor, no se recalcula aquí. Recalcularlo con
           b.sold (ventas brutas) daba un número distinto del que el motor usa
           para recortar la cola, y distinto del texto de al lado: exactamente
           las devoluciones de diferencia. Un SKU que cuadraba perfecto llegaba
           a mostrar «−12» junto a «cuadra exactamente». */
        const dif = b.sobra - b.falta;
        let txt, cls;
        if(b.falta>0){ txt=num(b.falta)+' vendidas que ningún lote explica · van al coste base como stock de apertura'; cls='neg'; }
        else if(!b.stockKnown){ txt='no se ha visto el stock de este SKU: no se puede cuadrar'; cls='warn'; }
        else if(b.sobra>0){ txt=num(b.sobra)+' se vendieron antes de tu informe · descontadas de la cola'; cls='mut'; }
        else { txt='cuadra exactamente'; cls='pos'; }
        return '<tr><td><strong>'+esc(p?p.sku:sk)+'</strong></td>'+
          '<td class="num">'+num(b.bought)+'</td>'+
          '<td class="num">'+num(b.neto)+(b.devuelto?' <span class="mut" style="font-size:10px">−'+num(b.devuelto)+' dev</span>':'')+'</td>'+
          '<td class="num'+(b.stockKnown?'':' warn')+'">'+(b.stockKnown?num(b.stock):'sin ver')+'</td>'+
          '<td class="num '+(cls==='neg'?'neg':(cls==='pos'?'pos':''))+'">'+(b.stockKnown?(dif>0?'+':'')+num(dif):'—')+'</td>'+
          '<td class="name '+cls+'">'+txt+'</td></tr>';
      }).join(''));
  } else {
    tbl('lotBalTable','<tr><td class="name mut">Sin lotes que cuadrar todavía.</td></tr>');
  }

  /* Veredicto: qué significa lo que se está viendo, sin adornarlo. */
  let v;
  if(!C.lots){
    v = '<strong>Sin lotes cargados, esto no cambia nada todavía.</strong> Cada venta se sigue costeando con el coste base del producto, '+
        'igual que antes. El módulo empieza a valer en cuanto cargues las compras reales de tus cinco familias: fecha, unidades, coste de fábrica y flete. '+
        'Es una tarde de trabajo y es lo que separa un margen calculado de un margen inventado.';
  } else if(relleno > C.units*0.25){
    v = '<strong style="color:var(--stop)">'+num(Math.round(relleno))+' unidades del periodo ('+num(100-C.pct,0)+' %) no se costean con una compra que se pueda comprobar.</strong> '+
        (C.stale>0 ? '<br><br><strong>'+num(Math.round(C.stale))+' consumen lotes anteriores al primer pedido de tu informe y no hay stock con el que cuadrarlas.</strong> Lo más probable es que esos lotes ya te los hubieras vendido en parte: darlos por intactos abarata el coste y engorda el margen sin que nada avise. Importa el informe de inventario y esto se cierra solo. ' : '')+
        (C.tail>0 ? '<br><br><strong>'+num(Math.round(C.tail))+' agotaron lo comprado</strong> y se han costeado prolongando el último precio conocido: falta cargar alguna compra posterior. ' : '')+
        (C.open>0 ? '<br><br><strong>'+num(Math.round(C.open))+' son anteriores a tu primer lote</strong> y van al coste base del producto. Falta el lote de apertura: el stock que ya tenías el día que empezaste a registrar compras. ' : '')+
        (C.base>0 ? '<br><br><strong>'+num(Math.round(C.base))+' son de productos sin ningún lote.</strong> ' : '')+
        '<br><br>Mientras esto sea así, el margen es una estimación razonable, no una medición.';
  } else {
    v = '<strong>El '+num(C.pct,0)+' % de las unidades vendidas está respaldado por una compra que se puede comprobar.</strong> '+
        'A partir de aquí el margen que ves en Rentabilidad es medido, no supuesto, y el capital inmovilizado de Inventario está valorado al coste de reposición.'+
        (relleno>0 ? ' Quedan '+num(Math.round(relleno))+' unidades rellenadas, poco peso pero conviene saber que están ahí.' : '');
  }
  if(C.bad) v += '<br><br><span style="color:var(--caution)">'+C.bad+' lote'+(C.bad===1?'':'s')+' sin fecha o sin coste: no entran en ningún cálculo hasta que se corrijan.</span>';
  v += '<br><br><span class="mut">Cómo leer los tres métodos: <strong>por periodo</strong> no necesita saber cuántas unidades quedaban de cada lote, así que aguanta un registro incompleto y es el único inmune al agujero de arriba; '+
       '<strong>FIFO</strong> es el que refleja lo que pagaste por lo que vendiste, y el que exige tener todas las compras Y un informe de pedidos que las cubra; '+
       '<strong>promedio ponderado</strong> es el más estable y el que más tarda en enseñar un lote caro. '+
       'Cambiar de método cambia el beneficio del periodo sin que hayas vendido nada distinto: es un cambio de criterio contable, no un dato nuevo.</span>';
  document.getElementById('lotVerdict').innerHTML = v;
}

function lotFields(l){
  return '<div class="row-3">'+
      '<div class="field"><label>Fecha de la compra</label><input type="date" id="ml_date" value="'+esc(l.date||iso(today()))+'"></div>'+
      fld('ml_qty','Unidades','number',l.qty,'ud')+
      fld('ml_unit','Coste de fábrica','number',l.unit,'€/ud')+
    '</div><div class="row-2">'+
      fld('ml_freight','Flete + aranceles','number',l.freight,'€/ud')+
      fld('ml_ref','Referencia','text',l.ref||'')+
    '</div>';
}
function lotAddModal(prodId){
  if(!DB.products.length){ toast('Añade antes algún producto al catálogo'); return; }
  const pid = prodId || DB.products[0].id;
  openModal('Nuevo lote de compra',
    'La fecha es la que manda: es la que decide qué ventas se costean con este lote. Pon la de recepción del stock, no la del pedido, si lo que quieres es que cuadre con lo que estabas vendiendo.',
    '<div class="field"><label>Producto</label><select id="ml_prod">'+
      DB.products.map(p=>'<option value="'+p.id+'"'+(p.id===pid?' selected':'')+'>'+esc(p.sku)+' · '+esc(p.name)+'</option>').join('')+
    '</select></div>'+
    lotFields({date:iso(today()), qty:0, unit:0, freight:0, ref:''})+
    '<div class="note-box info" style="margin:6px 0 0;font-size:12.5px">El flete va <strong>por unidad</strong>, ya repartido. Si solo tienes el total del envío, divídelo entre las unidades del lote — o carga el pedido en Compras y deja que el reparto lo haga el hub, que además lo deja auditable.</div>',
    ()=>{
      const l = {date:val('ml_date'), qty:n('ml_qty'), unit:n('ml_unit'), freight:n('ml_freight'), ref:val('ml_ref')||'manual'};
      if(!l.date || l.unit<=0){ toast('Un lote sin fecha o sin coste de fábrica no sirve para nada'); return; }
      /* En FIFO un lote sin unidades no se puede consumir: existiría en la
         lista sin costear nada, y todas las ventas caerían en el relleno. */
      if(l.qty<=0 && costMethod()==='fifo' &&
         !confirm('Este lote no lleva unidades. Con FIFO no se puede consumir, así que no costeará ninguna venta y todo caerá en el relleno.\n\n¿Guardarlo igualmente?')) return;
      addLot(val('ml_prod'), l);
      saveDB(); refreshAll(); toast('Lote añadido');
    });
}
function lotEditModal(prodId, lotId){
  const p = DB.products.find(x=>x.id===prodId); if(!p) return;
  const l = (p.lots||[]).filter(x=>x.id===lotId)[0]; if(!l) return;
  openModal('Lote de '+p.sku,
    l.poId ? 'Este lote lo creó un pedido de compra. Si lo editas a mano, volver a aplicar los costes del pedido lo sobrescribirá.'
           : 'Cambiar la fecha o el coste mueve el margen de todas las ventas que este lote cubre, hacia atrás incluidas.',
    lotFields(l),
    ()=>{
      l.date=val('ml_date'); l.qty=n('ml_qty'); l.unit=n('ml_unit');
      l.freight=n('ml_freight'); l.ref=val('ml_ref');
      saveDB(); refreshAll(); toast('Lote guardado');
    },
    ()=>{ delLot(prodId, lotId); saveDB(); refreshAll(); toast('Lote eliminado'); });
}
/* Pegar desde una hoja de cálculo. Cargar cinco familias con dos años de
   compras a mano son cien formularios; pegando es un minuto. */
function lotPasteModal(){
  openModal('Pegar lotes desde una hoja',
    'Cinco columnas por posición: SKU, fecha, unidades, coste de fábrica y flete. Separadas por tabulador (que es lo que sale al copiar de Excel), punto y coma o coma.',
    '<div class="field"><label>Pega aquí</label>'+
      '<textarea id="ml_paste" rows="9" style="width:100%;font-family:ui-monospace,monospace;font-size:12px" '+
      'placeholder="ARS-ROD-01&#9;2026-02-14&#9;600&#9;4,35&#9;1,07&#10;ARS-BAN-02&#9;2026-02-14&#9;900&#9;2,70&#9;0,71"></textarea></div>'+
    '<div class="field"><label>La quinta columna es…</label><select id="ml_ftype">'+
      '<option value="unit">flete POR UNIDAD</option>'+
      '<option value="total">flete TOTAL del lote</option>'+
    '</select></div>'+
    '<div class="note-box warn" style="margin:6px 0 0;font-size:12.5px">Confundir el flete total con el flete por unidad mete un factor de cientos en el margen y el número sigue pareciendo creíble. Comprueba la vista previa antes de guardar.</div>'+
    '<div id="ml_prev" style="margin-top:12px"></div>',
    ()=>{
      const r = parseLotPaste(val('ml_paste'), val('ml_ftype')==='total');
      if(!r.lots.length){ toast('No se ha podido leer ninguna línea válida'); return; }
      const n2 = applyLotPaste(r.lots);
      toast(n2+' lote'+(n2===1?'':'s')+' añadido'+(n2===1?'':'s')+(r.errs.length?' · '+r.errs.length+' línea(s) descartada(s)':''));
    });
  const prev = ()=>{
    const t = val('ml_paste')||'';
    const el = document.getElementById('ml_prev');
    if(!t.trim()){ el.innerHTML=''; return; }
    const r = parseLotPaste(t, val('ml_ftype')==='total');
    el.innerHTML = '<div class="tbl-wrap"><table class="grid"><tr><th>SKU</th><th>Fecha</th><th class="num">Ud</th><th class="num">Fábrica</th><th class="num">Flete/ud</th><th class="num">Puesto</th></tr>'+
      r.lots.slice(0,12).map(l=>'<tr><td><strong>'+esc(l.sku)+'</strong></td><td class="name">'+esc(l.date)+'</td>'+
        '<td class="num">'+num(l.qty)+'</td><td class="num">'+fmt(l.unit)+'</td><td class="num mut">'+fmt(l.freight)+'</td>'+
        '<td class="num"><strong>'+fmt(l.unit+l.freight)+'</strong></td></tr>').join('')+
      '</table></div>'+
      '<div class="mut" style="font-size:12px;margin-top:8px">'+r.lots.length+' línea(s) válida(s)'+
      (r.lots.length>12?' · se muestran las 12 primeras':'')+'</div>'+
      (r.errs.length? '<div class="note-box warn" style="margin-top:10px;font-size:12.5px"><strong>Descartadas:</strong><br>'+r.errs.slice(0,8).map(esc).join('<br>')+'</div>' : '');
  };
  document.getElementById('ml_paste').addEventListener('input', prev);
  document.getElementById('ml_ftype').addEventListener('change', prev);
}
/* Resumen de lotes dentro de la ficha del producto. Se muestra, no se edita:
   abrir un modal encima de otro perdería lo que estuvieras escribiendo aquí,
   y los lotes se gestionan en su propia tabla, que es donde se cargan en tanda. */
function lotSummary(p){
  const L = prodLots(p), bad = badLots(p).length;
  if(!L.length){
    return '<div class="note-box warn" style="margin:6px 0 0;font-size:12.5px">'+
      '<strong>Sin lotes de compra.</strong> Todas las ventas de este producto se costean con el coste base de arriba, el mismo para una venta de hace un año que para la de ayer. '+
      'Carga sus compras en «Lotes de coste», al final de esta pantalla, y el margen pasa de estimado a medido.'+
      (bad? ' Hay '+bad+' lote(s) sin fecha o sin coste que no cuentan.' : '')+'</div>';
  }
  const last = L[L.length-1], first = L[0];
  const q = L.reduce((a,l)=>a+Math.max(0,toNum(l.qty)),0);
  return '<div class="note-box info" style="margin:6px 0 0;font-size:12.5px">'+
    '<strong>'+L.length+' lote'+(L.length===1?'':'s')+' de compra</strong> · desde el '+esc(first.date)+' hasta el '+esc(last.date)+
    (q? ' · '+num(q)+' unidades compradas' : '')+'. Último coste puesto: <strong>'+fmt(lotCost(last))+'</strong>'+
    (Math.abs(lotCost(last)-baseCost(p))>0.005 ? ' (el coste base dice '+fmt(baseCost(p))+')' : '')+'. '+
    'El coste base solo se usa para las ventas que ningún lote cubra.'+
    (bad? ' <span style="color:var(--caution)">'+bad+' lote(s) sin fecha o sin coste no cuentan.</span>' : '')+'</div>';
}
function addProduct(){ editProduct(null); }
function editProduct(id){
  const p = id ? DB.products.find(x=>x.id===id) : {id:uid(),sku:'',name:'',supplierId:'',cogs:0,freight:0,fba:3.2,
    litres:1.5,referral:15,price:24.99,channel:'FBA',fbmShip:0,fbmStock:0};
  if(!p.channel) p.channel='FBA';
  openModal(id?'Editar producto':'Nuevo producto',
    'Este objeto lo comparten todos los módulos: cambiar el coste aquí mueve el margen en Rentabilidad, el punto de reposición en Inventario y la curva de Tesorería. El coste base es el que se aplica a las ventas anteriores a tu primer lote de compra.',
    '<div class="row-2">'+
      fld('mp_sku','SKU','text',p.sku)+fld('mp_name','Nombre','text',p.name)+
    '</div><div class="row-2">'+
      '<div class="field"><label>Proveedor</label><select id="mp_sup">'+
        '<option value="">— sin asignar —</option>'+
        DB.suppliers.map(s=>'<option value="'+s.id+'"'+(s.id===p.supplierId?' selected':'')+'>'+esc(s.name)+'</option>').join('')+
      '</select></div>'+
      fld('mp_price','PVP con IVA','number',p.price,'€')+
    '</div><div class="row-3">'+
      '<div class="field"><label>Canal logístico</label><select id="mp_ch" onchange="mpChannel()">'+
        '<option value="FBA"'+(p.channel==='FBA'?' selected':'')+'>FBA · lo envía Amazon</option>'+
        '<option value="FBM"'+(p.channel==='FBM'?' selected':'')+'>FBM · lo envías tú</option>'+
      '</select></div>'+
      fld('mp_cogs','Coste base de fábrica','number',p.cogs,'€')+
      fld('mp_freight','Transporte + aranceles','number',p.freight,'€')+
    '</div>'+ lotSummary(p) +
    '<div class="row-3" id="mp_fbaBox" style="display:'+(p.channel==='FBM'?'none':'grid')+'">'+
      fld('mp_fba','Tarifa FBA','number',p.fba,'€')+
      fld('mp_litres','Volumen','number',p.litres,'L')+
      fld('mp_ref','Comisión referral','number',p.referral,'%')+
    '</div><div class="row-3" id="mp_fbmBox" style="display:'+(p.channel==='FBM'?'grid':'none')+'">'+
      fld('mp_ship','Coste de envío propio','number',p.fbmShip,'€')+
      fld('mp_stock','Stock propio','number',p.fbmStock,'ud')+
      fld('mp_ref2','Comisión referral','number',p.referral,'%')+
    '</div>'+
    '<div class="note-box info" style="margin:6px 0 0;font-size:12.5px" id="mp_note">'+
      (p.channel==='FBM'
        ? 'En FBM no pagas tarifa de gestión ni almacenaje, pero el envío, el embalaje y la atención al cliente los pagas tú, y el coste real por pedido casi siempre es mayor de lo que la gente estima. Tampoco entras en tarifa por bajo inventario, así que la banda de cobertura es más ancha. La comisión de referencia sí se paga igual.'
        : 'En FBA pagas tarifa de gestión, almacenaje y los recargos por sobrestock, pero ganas la Buy Box con más facilidad, Prime y la atención al cliente en idioma local. Es el canal por defecto para marca propia.')+
    '</div>',
    ()=>{
      p.sku=val('mp_sku'); p.name=val('mp_name'); p.supplierId=val('mp_sup');
      p.price=n('mp_price'); p.cogs=n('mp_cogs'); p.freight=n('mp_freight');
      p.channel=val('mp_ch')||'FBA';
      if(p.channel==='FBM'){ p.fbmShip=n('mp_ship'); p.fbmStock=n('mp_stock'); p.referral=n('mp_ref2'); }
      else { p.fba=n('mp_fba'); p.litres=n('mp_litres'); p.referral=n('mp_ref'); }
      if(!id) DB.products.push(p);
      saveDB(); refreshAll(); toast('Producto guardado');
    }, id?()=>{ DB.products=DB.products.filter(x=>x.id!==id); saveDB(); refreshAll(); toast('Producto eliminado'); }:null);
}

/* =========================================================================
   12 · INVENTARIO
   ========================================================================= */
function renderInv(){
  const I = invStats();
  const value = I.reduce((a,r)=>a+r.value,0);
  const rupture = I.filter(r=>r.risk==='low'&&r.velocity>0), over = I.filter(r=>r.risk==='over'&&r.qty>0);
  const porPedir = I.filter(r=>r.riskCompra==='low'&&r.velocity>0);
  /* Cobertura de la cartera: stock total entre venta diaria total. No se
     promedian porcentajes ni ratios por SKU; se dividen los totales. */
  /* D3 · las referencias sin foto de inventario no entran en ninguna suma. Su
     stock no es cero, es desconocido; meterlas con un cero hunde la cobertura
     de la cartera y engorda el recuento de rotura con referencias que podrían
     estar llenas. Se cuentan aparte y se dicen. */
  const desconocido = I.filter(r=>r.stockDesconocido);
  const medidas     = I.filter(r=>!r.stockDesconocido);
  const sinVenta    = I.filter(r=>r.risk==='sinventa' && r.qty>0);
  const stockTotal = medidas.reduce((a,r)=>a+r.qty, 0);
  const ventaDia   = medidas.reduce((a,r)=>a+r.velocity, 0);
  const coberturaCartera = ventaDia>0 ? stockTotal/ventaDia : 0;
  /* INTEGRACIÓN · B2 (entrega) y D3 (carril 6) dicen cosas distintas y las dos
     son verdad. B2: `qty` es lo DISPONIBLE, y hay unidades que existen en el
     almacén y no se pueden vender —reservadas, en investigación, en
     transferencia—; presentar una como si fuera la otra es presentar un número
     como si fuera otro. D3: lo que NO se ha medido no suma como cero; se
     cuenta aparte y se dice. El KPI dice las dos. */
  const sp = salesSpan({country:'ALL'});
  const metaVentas = (salesRows({country:'ALL'}).meta)||{};
  const noDispTotal = medidas.reduce((a,r)=>a+(r.qtyNoDisp||0),0);
  const partes = [];
  partes.push(desconocido.length
    ? num(medidas.length)+' referencias medidas · '+num(desconocido.length)+' sin foto'
    : I.length+' referencias');
  if(noDispTotal>0) partes.push(num(noDispTotal)+' más en almacén sin poder venderse');
  document.getElementById('invKpis').innerHTML =
    kpi('Unidades disponibles', num(stockTotal), partes.join(' · '),
        desconocido.length?'warn':'accent')+
    kpi('Capital inmovilizado', fmt(value,0),'a coste puesto en almacén','')+
    kpi('Bajo cobertura', num(rupture.length),
        rupture.length===porPedir.length ? 'riesgo de tarifa por bajo inventario'
        : 'riesgo de tarifa · '+num(porPedir.length)+' sin cubrir con lo que viene en camino',
        porPedir.length?'neg':(rupture.length?'warn':'pos'))+
    /* D4 · el centinela 999 se colaba en `cover>154` y pintaba SOBRESTOCK a
       cualquier referencia con stock y sin ventas. Una referencia sin historia
       de venta no es sobrestock: es una referencia sin historia de venta, y
       liquidarla con descuento por un KPI equivocado cuesta margen de verdad. */
    kpi('Sobrestock', num(over.length),
        sinVenta.length ? 'recargo por antigüedad · '+num(sinVenta.length)+' sin venta, aparte'
                        : 'riesgo de recargo por antigüedad', over.length?'warn':'pos')+
    /* Cobertura de la CARTERA: unidades totales entre venta diaria total. La
       media aritmética de las coberturas por SKU decía 119 d con cuatro
       referencias entre 26 y 113 días y una en 429, y además metía en la media
       el centinela de «venta cero» como si fueran 365 días de cobertura: una
       sola referencia muerta subía el titular un 34 %. Un titular de 119 días
       frente a un objetivo de 35 se lee «voy sobrado» con una referencia a 26
       días y pidiendo 421 unidades en la fila de abajo. */
    kpi('Cobertura de la cartera', num(coberturaCartera,0)+' d',
        'stock total entre venta diaria · objetivo ~'+TARGET.cover+' d','')+
    kpi('Hay que reponer', num(I.filter(r=>r.need>0).length),'referencias por debajo del punto de pedido', I.filter(r=>r.need>0).length?'warn':'pos');

  const estado = r=>{
    if(r.stockDesconocido) return '<span class="pill warn">stock sin medir</span>';
    if(r.risk==='sinventa') return '<span class="pill">sin venta en el periodo</span>';
    if(r.risk==='low') return r.fbm ? '<span class="pill stop">rotura próxima</span>'
      : (r.riskCompra!=='low'
         ? '<span class="pill warn">tarifa bajo inv. · '+num(r.enCamino)+' en camino'+
           (r.etaConocida ? (r.llegaATiempo?', llegan a tiempo':', llegan tarde') : ', sin fecha prevista')+'</span>'
         : '<span class="pill stop">tarifa bajo inv.</span>');
    if(r.risk==='over') return '<span class="pill warn">sobrestock</span>';
    return '<span class="pill go">en banda</span>';
  };
  tbl('invTable','<tr><th>SKU</th><th class="num">Stock</th><th class="num">Venta/día</th><th class="num">Cobertura</th>'+
    '<th class="num">Plazo</th><th class="num">Punto de pedido</th><th class="num">En camino</th><th class="num">Pedir</th><th>Estado</th><th></th></tr>'+
    (I.length? I.map(r=>
      '<tr><td class="name"><strong>'+esc(r.sku)+'</strong> <span class="pill '+(r.fbm?'info':'core')+'">'+(r.fbm?'FBM':'FBA')+'</span>'+
      (r.name && r.name!==r.sku ? '<br><span class="mut" style="font-size:11px">'+esc(r.name)+'</span>' : '')+'</td>'+
      '<td class="num '+(r.stockDesconocido?'mut':'')+'">'+(r.stockDesconocido?'sin medir':num(r.qty))+'</td>'+
      '<td class="num">'+num(r.velocity,1)+
        (r.velocidadEstimada ? '<br><span class="mut" style="font-size:10px">estimada · '+num(r.diasObservados)+' d</span>' : '')+'</td>'+
      '<td class="num '+(r.cover===null?'mut':(r.cover<28?'neg':r.cover>154?'warn':'pos'))+'" style="font-weight:600">'+
        (r.cover===null?'—':(r.cover>900?'∞':num(r.cover,0)+' d'))+'</td>'+
      '<td class="num mut">'+num(r.lead)+' d</td><td class="num mut">'+num(r.reorderPoint)+'</td>'+
      '<td class="num '+(r.enCamino>0?'info':'mut')+'">'+(r.enCamino>0?num(r.enCamino):'—')+'</td>'+
      '<td class="num '+(r.need>0?'warn':'')+'" style="font-weight:600">'+(r.need>0?num(r.need):'—')+'</td>'+
      '<td>'+estado(r)+'</td>'+
      /* Los parámetros de reposición se editan desde AQUÍ, no desde Catálogo:
         Catálogo es del carril 2 y la decisión de cuánto pedir es de esta
         pantalla. El editor vive en src/26-reposicion.js. */
      '<td>'+(typeof repoEditModal==='function'
        ? '<button class="btn sm" onclick="repoEditModal(\''+esc(String(r.sku)).replace(/'/g,"\\'")+'\')">Reposición</button>' : '')+'</td></tr>').join('')
      : '<tr><td colspan="10" class="name mut">Importa el informe de inventario FBA y el de pedidos para calcular cobertura.</td></tr>'));

  let v='';
  /* B3 · el cruce de los tres informes, dicho en pantalla. Un cero por «este
     informe no trae el SKU» es indistinguible de un cero por «no queda stock»,
     y ese cero se archiva en el histórico de forma irreversible. */
  const C = (typeof stockCruce==='function') ? stockCruce() : null;
  if(C && C.hayGestion && C.hayMulti){
    const paises = Object.keys(C.porPais).sort((a,b)=>C.porPais[b]-C.porPais[a])
                     .map(k=>k+' '+num(C.porPais[k])).join(' · ');
    v += '<div class="note-box'+(C.soloMulti.length?' warn':'')+'" style="margin:0 0 12px">'+
      '<strong>Los tres informes de inventario no dicen lo mismo, y no se promedian.</strong><br>'+
      'Gestión de inventario FBA: <strong>'+num(C.skusGestion)+'</strong> referencias · '+
      num(C.totDisp)+' disponibles + '+num(C.totNoDisp)+' presentes sin poder venderse = <strong>'+
      num(C.totGestion)+'</strong> en almacén.<br>'+
      'Inventario multipaís: <strong>'+num(C.skusMulti)+'</strong> referencias · <strong>'+
      num(C.totMulti)+'</strong> unidades' + (paises? ' · '+paises : '') + '.<br>' +
      (C.soloMulti.length
        ? '<strong style="color:var(--caution)">'+C.soloMulti.length+' referencia'+
          (C.soloMulti.length===1?'':'s')+' ('+num(C.ausentes)+' unidades, '+
          (C.totMulti>0?num(C.ausentes/C.totMulti*100,0):'0')+' % del stock) NO vienen en el informe de gestión</strong>: '+
          C.soloMulti.map(f=>esc(f.sku)).join(', ')+'. '+
          'No es que no tengan stock: es que ese informe no las trae. El hub las cuenta con lo que declara el multipaís '+
          'y NO archiva un cero para ellas, porque en el histórico un cero significa rotura y eso no se corrige reimportando. '+
          'Mira en Seller Central por qué faltan antes de dar por buena ninguna cifra de inventario.'
        : 'Las mismas referencias en los dos informes.') +
      (Math.abs(C.descuadre)>0.5
        ? '<br><span class="mut">Quedan '+num(Math.abs(C.descuadre))+' unidades sin explicar entre los dos informes.</span>'
        : '') +
      '</div>';
  }
  if(countryFilter!=='ALL')
    v+='<strong>Esta pantalla ignora el filtro de país.</strong> El stock de FBA es europeo y no se puede trocear por país, así que las ventas tampoco: lo que ves es la cobertura del conjunto. Si dividiera las ventas y no el stock, la cobertura saldría cuatro veces mayor de lo que es.<br><br>';
  /* B1 · el extremo derecho del periodo, escrito. Si el informe no llega hasta
     hoy, la velocidad se ha medido sobre los días que cubre y no sobre los que
     se han pedido, y quien mira la pantalla tiene derecho a saberlo. */
  if(sp.days){
    v += '<strong>La velocidad está medida sobre '+num(sp.days)+' día'+(sp.days===1?'':'s')+'</strong>, del '+
         (sp.from?iso(sp.from):'—')+' al '+(sp.to?iso(sp.to):'—')+'. ';
    if(sp.diasSinCubrir>0)
      v += '<strong style="color:var(--caution)">El informe de pedidos se corta el '+iso(sp.cubreHasta)+
           ', hace '+num(sp.diasSinCubrir)+' día'+(sp.diasSinCubrir===1?'':'s')+'.</strong> '+
           'Esos días no son días de venta cero: son días sin medir, y contarlos en el divisor diluiría la velocidad de '+
           'todo el catálogo a la vez. Descarga el informe otra vez para incluirlos. ';
    /* E5 · el aviso de pocos datos no lo apaga ningún botón. Con «Todo», el
       periodo pedido y los días cubiertos coinciden por construcción, así que
       compararlos no avisa de nada: lo que importa es si los días medidos dan
       para proyectar un plazo de reposición entero. */
    const proyecta = 45 + TARGET.cover;
    if(sp.days < INV_DIAS_MIN_VELOCIDAD)
      v += '<strong style="color:var(--stop)">Son muy pocos días para decidir una compra.</strong> El punto de pedido proyecta '+
           'del orden de '+num(proyecta)+' días hacia delante desde '+num(sp.days)+' día'+(sp.days===1?'':'s')+' observado'+
           (sp.days===1?'':'s')+': eso multiplica por '+num(proyecta/sp.days,1)+' el ruido de una racha corta. Las cifras de '+
           'esta pantalla son estimaciones, no mediciones. ';
    v += '<br><br>';
  }
  /* B2 · las fechas descartadas se cuentan y se enseñan. */
  if(metaVentas.fueraPorFecha){
    v += '<strong style="color:var(--caution)">'+num(metaVentas.fueraPorFecha)+' línea'+(metaVentas.fueraPorFecha===1?'':'s')+
         ' del informe de pedidos se han descartado por la fecha</strong>'+
         ((metaVentas.fechas||{}).futuras ? ' · '+num(metaVentas.fechas.futuras)+' con fecha posterior a hoy' : '')+
         ((metaVentas.fechas||{}).ilegibles ? ' · '+num(metaVentas.fechas.ilegibles)+' con una fecha que no existe (mes 13, día 45, un serial de hoja de cálculo)' : '')+
         '. No se han contado en ninguna velocidad ni se han archivado en el histórico.<br><br>';
  }
  if(I.length){
    if(desconocido.length) v+='<strong style="color:var(--caution)">'+desconocido.length+' referencia'+
      (desconocido.length===1?'':'s')+' sin foto de inventario.</strong> Su stock no es cero: es desconocido, y por eso no '+
      'aparece en las sumas ni dispara ninguna orden de pedir. Importa el informe de inventario FBA para medirlas. ';
    if(sinVenta.length) v+='<strong>'+sinVenta.length+' con stock y sin ninguna venta en el periodo.</strong> '+
      'No se cuentan como sobrestock porque no hay cobertura que medir: sin ventas, la cobertura no es larga, es indefinida. ';
    if(rupture.length) v+='<strong style="color:var(--stop)">'+rupture.length+' referencia'+(rupture.length===1?'':'s')+' por debajo de 28 días.</strong> '+
      'La tarifa por bajo inventario son entre 0,16 y 0,67 € por unidad en Alemania, Francia, Italia y España, y solo salta si la cobertura a 30 <em>y</em> a 90 días caen ambas bajo el umbral. Pero el coste real no es la tarifa: es perder posición en la página de resultados mientras estás sin stock, que tarda semanas en recuperarse. ';
    if(over.length) v+='<strong style="color:var(--caution)">'+over.length+' con más de 22 semanas de cobertura.</strong> '+
      'Ahí empieza el recargo por utilización de almacén, que escala hasta 76,87 €/m³/mes. Antes de liquidar con descuento, compara ese coste con el margen que perderías bajando el precio. ';
    if(!rupture.length&&!over.length) v+='<strong>Todo el catálogo está dentro de la banda razonable de cobertura.</strong> Es el estado que quieres: ni tarifa por bajo inventario ni recargo por sobrestock. ';
    v+='<br><br><span class="mut">El punto de pedido es la venta diaria multiplicada por el plazo del proveedor más tu colchón objetivo de '+TARGET.cover+' días. Si el plazo no está cargado en la ficha del proveedor, se asumen 45 días. '+
      (typeof TARIFA_BAJO_INV==='object'
        ? 'La cobertura de esta columna es la instantánea: stock de hoy entre venta media. Amazon no cobra por eso, cobra por dos medias históricas —30 y 90 días— que se calculan en <strong>Reposición</strong>, con la regla comprobada contra su tarifario el '+esc(TARIFA_BAJO_INV.consultado)+'. '
        : '')+
      'Los seis parámetros de reposición de cada referencia se editan con el botón de su fila.</span>';
  } else v='Sin datos de inventario.';
  document.getElementById('invVerdict').innerHTML=v;

  const codes = COUNTRIES.map(c=>c.code);
  const anyC = I.some(r=>Object.keys(r.byCountry).length);
  tbl('invCountryTable','<tr><th>SKU</th>'+codes.map(c=>'<th class="num">'+c+'</th>').join('')+'<th class="num">Total</th></tr>'+
    (anyC ? I.filter(r=>Object.keys(r.byCountry).length).map(r=>
      '<tr><td class="name"><strong>'+esc(r.sku)+'</strong></td>'+
      codes.map(c=>{const q=r.byCountry[c]||0;
        return '<td class="num '+(q===0?'mut':'')+'">'+(q||'·')+'</td>';}).join('')+
      '<td class="num" style="font-weight:600">'+num(Object.values(r.byCountry).reduce((a,b)=>a+b,0))+'</td></tr>').join('')
      : '<tr><td colspan="'+(codes.length+2)+'" class="name mut">Importa el <strong>Inventario multipaís</strong> para ver dónde está físicamente cada unidad. Es el informe que revela si estás rompiendo stock en un país mientras te sobra en otro.</td></tr>'));
}

/* =========================================================================
   13 · COMPRAS
   ========================================================================= */
const PO_STATES=[['draft','Borrador'],['ordered','Pedido'],['production','Producción'],
                 ['transit','En tránsito'],['received','Recibido'],['closed','Cerrado']];
function renderCompras(){
  const open = DB.pos.filter(p=>p.status!=='closed');
  const committed = open.reduce((a,p)=>a+(p.payments||[]).filter(x=>!x.paid).reduce((s,x)=>s+poAmount(p)*toNum(x.pct)/100,0),0);
  /* Plazo medio real: el de los proveedores a los que compras, pesado por lo
     que les compras. Sin pedidos no hay plazo medio que dar, y decirlo con un
     «—» es más honesto que un cero que parece un dato. */
  let plazoNum=0, plazoDen=0;
  DB.pos.forEach(po=>{
    const sup = DB.suppliers.filter(x=>x.id===po.supplierId)[0];
    if(!sup) return;
    const u = poUnits(po);
    plazoNum += toNum(sup.lead)*u; plazoDen += u;
  });
  const plazoMedio = plazoDen>0 ? plazoNum/plazoDen : null;
  const sinCal = open.reduce((a,p)=>a+Math.max(0, poSinCalendario(p)), 0);
  document.getElementById('poKpis').innerHTML =
    kpi('Pedidos abiertos', num(open.length), DB.pos.length+' en total','accent')+
    kpi('Valor en curso', fmt(open.reduce((a,p)=>a+poAmount(p),0),0),'mercancía comprometida','')+
    kpi('Pendiente de pagar', fmt(committed,0),'anticipos y saldos', committed>0?'warn':'pos')+
    kpi('Unidades entrantes', num(open.reduce((a,p)=>a+poUnits(p),0)),'llegando al almacén','')+
    kpi('Proveedores', num(DB.suppliers.length),'con ficha creada','')+
    /* Ponderado por las unidades que de verdad has comprado a cada uno. La
       media simple de las fichas hacía que crear un proveedor rápido al que no
       le has pedido nada bajara tu plazo de 33 a 23 días en pantalla, y con
       cero proveedores enseñaba «0 d» como si fuera una medición. */
    kpi('Plazo medio', plazoMedio===null ? '—' : num(plazoMedio,0)+' d',
        plazoMedio===null ? 'sin pedidos que ponderar' : 'ponderado por unidades compradas','')+
    /* M3 · el trozo de los pedidos abiertos que NO tiene ningún vencimiento
       escrito. La curva de caja no lo gasta —no hay fecha que inventar— y sin
       este número la proyección sale plausible y sobrada. */
    kpi('Sin calendario de pago', fmt(sinCal,0),
        sinCal>0 ? 'no está en la curva de caja' : 'todos los pedidos cuadran al 100%',
        sinCal>0?'neg':'pos');

  document.getElementById('poList').innerHTML = DB.pos.length ? DB.pos.map(po=>{
    const sup=DB.suppliers.find(s=>s.id===po.supplierId);
    const si = PO_STATES.findIndex(s=>s[0]===po.status);
    const paid=(po.payments||[]).filter(x=>x.paid).reduce((a,x)=>a+toNum(x.pct),0);
    return '<div class="fileitem" style="align-items:flex-start;padding:15px 17px;margin-bottom:10px;display:block">'+
      '<div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap">'+
        '<div style="flex:1;min-width:190px"><div class="s-name" style="font-size:14px">'+esc(po.ref||'Pedido')+
          ' <span class="pill '+(po.status==='closed'?'go':'core')+'">'+(PO_STATES.find(s=>s[0]===po.status)||['','?'])[1]+'</span></div>'+
          '<div class="mut" style="font-size:12px;margin-top:2px">'+(sup?esc(sup.name):'sin proveedor')+
          ' · '+num(poUnits(po))+' ud'+(poReceipts(po).length?' ('+num(poReceivedUnits(po))+' recibidas)':'')+
          ' · '+(po.eta?'llega '+esc(po.eta):'sin fecha')+'</div></div>'+
        '<div style="text-align:right"><div style="font-family:var(--mono);font-weight:600;font-size:16px">'+
            (poFxMissing(po) ? num(poAmount(po),0)+' '+poCur(po) : fmt(poAmount(po),0))+'</div>'+
          '<div class="mut" style="font-size:11.5px">pagado '+num(paid)+'%'+
            (poCur(po)!=='EUR' ? ' · '+esc(poCur(po)) : '')+'</div></div>'+
        '<div style="display:flex;gap:6px"><button class="btn sm" onclick="editPO(\''+po.id+'\')">Editar</button>'+
        '<button class="btn sm" onclick="applyPOCosts(DB.pos.find(x=>x.id===\''+po.id+'\'))" title="'+
          (poReceipts(po).length
            ? esc('Un lote por entrega, cada uno con su fecha y sus unidades. Flete repartido '+poFreightBasis(po).nombreUsado+' sobre el pedido completo.')
            : (po.received ? 'Reparte el flete y crea un lote de coste por línea, fechado el '+esc(po.received)
                           : 'Necesita fecha de recepción: sin ella el lote se aplicaría a ventas servidas con stock anterior'))+
          '">Crear lote de coste'+((poReceipts(po).length ? poReceiptAudit(po).sinFecha.length===0 : !!po.received) ? '' : ' ⚠')+'</button></div>'+
      '</div>'+
      '<div class="po-status">'+PO_STATES.map((s,i)=>'<span class="st '+(i<=si?'on':'')+'" title="'+s[1]+'"></span>').join('')+'</div>'+
      /* M3 · la base del reparto del flete, la recepción y la divisa, a la
         vista. Un flete repartido sin decir cómo cambia el coste unitario y por
         tanto el margen: no puede vivir solo dentro de una función. */
      poAuditHTML(po)+
      '</div>';
  }).join('') : '<div class="empty"><strong>Sin pedidos de compra</strong>Aquí es donde el hub se diferencia de una hoja de cálculo: cada pedido reparte su flete al coste unitario de cada producto y coloca sus vencimientos en la curva de tesorería. El clásico 30% de anticipo y 70% contra documentos deja de vivir en un correo.<div style="margin-top:12px"><button class="btn sm primary" onclick="addPO()">Crear el primero</button></div></div>';

  tbl('supplierTable','<tr><th>Proveedor</th><th>País</th><th class="num">Plazo</th><th class="num">Pedido mínimo</th>'+
    '<th class="num">Fabricación</th><th>Condiciones</th><th>Incoterm</th><th style="width:70px"></th></tr>'+
    (DB.suppliers.length? DB.suppliers.map(s=>
      '<tr><td class="name"><strong>'+esc(s.name)+'</strong></td><td>'+esc(s.country||'—')+'</td>'+
      '<td class="num">'+num(toNum(s.lead))+' d</td><td class="num">'+num(toNum(s.moq))+'</td>'+
      '<td class="num">'+(toNum(s.prod)>0 ? num(toNum(s.prod))+' d' : '—')+'</td>'+
      '<td class="name mut">'+esc(s.terms||'—')+'</td><td class="mut">'+esc(s.incoterm||'—')+'</td>'+
      '<td><button class="icon-btn" onclick="editSupplier(\''+s.id+'\')">✎</button></td></tr>').join('')
      : '<tr><td colspan="8" class="name mut">Sin proveedores. El plazo de entrega que guardes aquí es lo que calcula tu punto de pedido en Inventario, y el de fabricación es el que sitúa el depósito de producción en la curva de caja.</td></tr>'));
}
function addSupplier(){ editSupplier(null); }
function editSupplier(id){
  const s = id ? DB.suppliers.find(x=>x.id===id) : {id:uid(),name:'',country:'CN',lead:45,prod:30,moq:500,terms:'30% anticipo / 70% contra documentos',incoterm:'FOB',notes:''};
  openModal(id?'Editar proveedor':'Nuevo proveedor',
    'El plazo de entrega es el dato que más trabaja: define tu punto de pedido y, con las condiciones de pago, la forma de la curva de caja.',
    '<div class="row-2">'+fld('ms_name','Nombre','text',s.name)+fld('ms_country','País','text',s.country)+'</div>'+
    '<div class="row-3">'+fld('ms_lead','Plazo total','number',s.lead,'d')+
      /* M3 · el plazo de FABRICACIÓN, que no es el plazo total puerta a puerta.
         Es el que sitúa el segundo depósito: el que se paga al cerrar
         producción, semanas antes de que el barco salga. */
      fld('ms_prod','Plazo de fabricación','number',s.prod,'d')+
      fld('ms_moq','Pedido mínimo','number',s.moq,'ud')+'</div>'+
    '<div class="row-2">'+fld('ms_inco','Incoterm','text',s.incoterm)+'</div>'+
    fld('ms_terms','Condiciones de pago','text',s.terms)+
    '<div class="field"><label>Notas <span class="hint">incidencias de calidad, precios negociados, contacto</span></label>'+
    '<textarea id="ms_notes" rows="3">'+esc(s.notes)+'</textarea></div>',
    ()=>{
      s.name=val('ms_name'); s.country=val('ms_country'); s.lead=n('ms_lead'); s.prod=n('ms_prod'); s.moq=n('ms_moq');
      s.incoterm=val('ms_inco'); s.terms=val('ms_terms'); s.notes=val('ms_notes');
      if(!id) DB.suppliers.push(s);
      saveDB(); refreshAll(); toast('Proveedor guardado');
    }, id?()=>{ DB.suppliers=DB.suppliers.filter(x=>x.id!==id); saveDB(); refreshAll(); }:null);
}
function addPO(){ editPO(null); }
function editPO(id){
  const po = id ? DB.pos.find(x=>x.id===id) : {id:uid(),ref:'PO-'+iso(today()).slice(2).replace(/-/g,''),
    supplierId:(DB.suppliers[0]||{}).id||'', status:'draft', items:[], freight:0, alloc:'units',
    cur:'EUR', fx:1, fxDate:'', prodDays:0, receipts:[],
    ordered:iso(today()), eta:iso(addDays(today(),45)),
    payments:[{label:'Depósito de producción',pct:30,basis:'order',offset:0,dueDate:iso(today()),paid:false},
              {label:'Saldo contra documentos',pct:70,basis:'production',offset:7,dueDate:iso(addDays(today(),40)),paid:false}]};
  if(!Array.isArray(po.receipts)) po.receipts = [];
  const cur = ()=> poCur(po);
  const itemRows = ()=> (po.items.length?po.items:[{sku:'',qty:0,unitCost:0,weight:0}]).map((it,i)=>
    '<tr><td><select onchange="poItem('+i+',\'sku\',this.value)">'+
      '<option value="">— SKU —</option>'+
      DB.products.map(p=>'<option value="'+esc(p.sku)+'"'+(String(p.sku)===String(it.sku)?' selected':'')+'>'+esc(p.sku)+' · '+esc(p.name)+'</option>').join('')+
      '</select></td>'+
    '<td class="num" style="width:90px"><input type="number" value="'+toNum(it.qty)+'" onchange="poItem('+i+',\'qty\',this.value)"></td>'+
    '<td class="num" style="width:100px"><input type="number" step="0.01" value="'+toNum(it.unitCost)+'" onchange="poItem('+i+',\'unitCost\',this.value)"></td>'+
    /* M3 · el peso por unidad. Es lo único que le falta al reparto por peso, y
       sin él ese reparto no se puede hacer: se dice, no se sustituye por otro. */
    '<td class="num" style="width:95px"><input type="number" step="0.01" value="'+poLineWeight(it)+'" onchange="poItem('+i+',\'weight\',this.value)"></td>'+
    '<td class="num mut">'+num(poUnitCostOf(po,it),4)+' '+cur()+'</td>'+
    '<td class="num mut">'+num(poReceivedUnitsOf(po,i))+'</td>'+
    '<td><button class="icon-btn" onclick="poDelItem('+i+')">✕</button></td></tr>').join('');
  window.__po = po;
  window.poItem=(i,f,v)=>{ if(!po.items[i]) po.items[i]={sku:'',qty:0,unitCost:0,weight:0};
    po.items[i][f]= f==='sku'?v:toNum(v); renderPOModal(); };
  window.poDelItem=(i)=>{ po.items.splice(i,1); renderPOModal(); };
  window.poAddItem=()=>{ po.items.push({sku:'',qty:0,unitCost:0,weight:0}); renderPOModal(); };
  window.poPay=(i,f,v)=>{ po.payments[i][f]= (f==='paid')?v:((f==='pct'||f==='offset')?toNum(v):v); renderPOModal(); };
  window.poAddPay=()=>{ po.payments.push({label:'Pago',pct:0,basis:'fixed',offset:0,dueDate:iso(today()),paid:false}); renderPOModal(); };
  window.poDelPay=(i)=>{ po.payments.splice(i,1); renderPOModal(); };
  /* M3 · entregas parciales */
  window.poRec=(i,f,v)=>{ if(po.receipts[i]){ po.receipts[i][f]=v; renderPOModal(); } };
  window.poRecQty=(i,idx,v)=>{ if(!po.receipts[i]) return;
    if(!po.receipts[i].lines) po.receipts[i].lines={};
    po.receipts[i].lines[idx]=toNum(v); renderPOModal(); };
  window.poAddRec=()=>{
    /* Por defecto, lo que falta por recibir: es lo que se teclea el 90 % de las
       veces y así la entrega no nace con ceros que hay que rellenar a mano. */
    const lines={};
    (po.items||[]).forEach((it,idx)=>{ lines[idx]=Math.max(0, toNum(it.qty)-poReceivedUnitsOf(po,idx)); });
    po.receipts.push({id:uid(), ref:'Entrega '+(po.receipts.length+1), date:iso(today()), lines});
    renderPOModal(); };
  window.poDelRec=(i)=>{ po.receipts.splice(i,1); renderPOModal(); };

  function body(){
    const pctTot=(po.payments||[]).reduce((a,p)=>a+toNum(p.pct),0);
    const B = poFreightBasis(po);
    const A = poReceiptAudit(po);
    const fx = poFxRate(po);
    return '<div class="row-3">'+fld('mo_ref','Referencia','text',po.ref)+
      '<div class="field"><label>Proveedor</label><select id="mo_sup">'+
        DB.suppliers.map(s=>'<option value="'+s.id+'"'+(s.id===po.supplierId?' selected':'')+'>'+esc(s.name)+'</option>').join('')+
        (DB.suppliers.length?'':'<option value="">Crea un proveedor primero</option>')+'</select></div>'+
      '<div class="field"><label>Estado</label><select id="mo_st">'+
        PO_STATES.map(s=>'<option value="'+s[0]+'"'+(s[0]===po.status?' selected':'')+'>'+s[1]+'</option>').join('')+'</select></div>'+
      '</div><div class="row-3">'+
        fld('mo_ord','Fecha de pedido','date',po.ordered)+fld('mo_eta','Llegada prevista','date',po.eta)+
        fld('mo_rec','Recibido el','date',po.received)+
      '</div>'+
      /* ── Divisa · SOLO REGISTRO ──────────────────────────────────────── */
      '<div class="fieldset"><legend>Divisa del pedido <span class="note">tipo de cambio a mano · el hub no consulta ninguno automático</span></legend>'+
      '<div class="row-3">'+
        '<div class="field"><label>Divisa</label><select id="mo_cur">'+
          PO_CURRENCIES.map(c=>'<option value="'+c[0]+'"'+(c[0]===cur()?' selected':'')+'>'+c[1]+'</option>').join('')+
        '</select></div>'+
        fld('mo_fx','Tipo de cambio','number',toNum(po.fx)||(cur()==='EUR'?1:0),'€ por 1 '+cur())+
        fld('mo_fxd','Fecha del tipo','date',po.fxDate)+
      '</div>'+
      '<div class="note-box '+(poFxMissing(po)?'warn':'info')+'" style="margin-bottom:0">'+esc(poFxNota(po))+
        (cur()!=='EUR' && fx!==null
          ? ' · Total en euros: <strong>'+fmt(poAmount(po),2)+'</strong>'
          : '')+
        '<br><span class="mut">La multidivisa está despriorizada a propósito: en el reparto que se traspasó pesaba un 1,19 % de las ventas — cifra HEREDADA, no medida contra esta base. '+
        'Lo que el hub hace es registrar lo que tú has pactado, no adivinar un tipo.</span></div></div>'+
      /* ── Flete y su base de reparto ──────────────────────────────────── */
      '<div class="fieldset"><legend>Flete y reparto <span class="note">de aquí sale el coste unitario, y del coste unitario el margen</span></legend>'+
      '<div class="row-3">'+
        fld('mo_fre','Flete + aranceles total','number',po.freight,cur())+
        '<div class="field"><label>Reparto del flete</label><select id="mo_alloc">'+
          '<option value="units"'+(po.alloc==='units'?' selected':'')+'>Por unidades (simple)</option>'+
          '<option value="value"'+(po.alloc==='value'?' selected':'')+'>Proporcional al valor</option>'+
          '<option value="weight"'+(po.alloc==='weight'?' selected':'')+'>Por peso (lo que de verdad factura el transportista)</option>'+
        '</select></div>'+
        fld('mo_prod','Plazo de fabricación','number',po.prodDays,'d')+
      '</div>'+
      '<div class="note-box '+(B.degradado?'warn':'info')+'" style="margin-bottom:0"><strong>Base del reparto:</strong> '+esc(B.texto)+
        (B.degradado?'<br>Se está repartiendo por un criterio distinto del que has elegido. Rellena la columna de peso, o cambia el criterio.':'')+'</div></div>'+
      '<div class="fieldset"><legend>Líneas <span class="note">«coste puesto» = fábrica + flete repartido, en '+esc(cur())+'</span></legend>'+
      '<div class="tbl-wrap"><table class="grid"><tr><th>Producto</th><th class="num">Unid.</th><th class="num">'+esc(cur())+'/ud fábrica</th>'+
        '<th class="num">kg/ud</th><th class="num">coste puesto</th><th class="num">recibidas</th><th></th></tr>'+
      itemRows()+'</table></div>'+
      '<button class="btn sm" style="margin-top:9px" onclick="poAddItem()">+ Línea</button>'+
      '<div style="margin-top:10px;font-family:var(--mono);font-size:13px">Total del pedido: <strong>'+
        (poFxMissing(po) ? num(poAmount(po),2)+' '+esc(cur()) : fmt(poAmount(po),2))+'</strong> · '+num(poUnits(po))+' unidades'+
        (poWeight(po)>0 ? ' · '+num(poWeight(po),2)+' kg' : '')+'</div></div>'+
      /* ── Entregas parciales ──────────────────────────────────────────── */
      '<div class="fieldset"><legend>Entregas <span class="note">'+
        (A.entregas ? num(A.recibidas)+' de '+num(A.pedidas)+' ud recibidas · cada entrega es un lote con su fecha'
                    : 'un contenedor que llega en dos veces son dos lotes, no uno')+'</span></legend>'+
      poReceiptRowsHTML(po)+
      '<button class="btn sm" style="margin-top:9px" onclick="poAddRec()">+ Entrega</button>'+
      (A.entregas ? '<div class="note-box info" style="margin:10px 0 0">En cuanto hay una entrega declarada, «Recibido el» deja de crear lotes: '+
        'mandan las entregas, o el mismo contenedor entraría dos veces en el stock. El flete por unidad se reparte sobre el pedido COMPLETO, '+
        'así que partir el envío no cambia el coste unitario.</div>' : '')+
      (A.excedidas.length ? '<div class="note-box warn" style="margin:10px 0 0">Hay '+A.excedidas.length+' línea(s) con más unidades recibidas que pedidas. '+
        'No se recorta solo: si es un error, corrígelo; si de verdad llegó de más, sube las unidades pedidas, porque el flete se reparte sobre lo pedido.</div>' : '')+
      '</div>'+
      /* ── Vencimientos ────────────────────────────────────────────────── */
      '<div class="fieldset"><legend>Vencimientos de pago <span class="note">'+(Math.abs(pctTot-100)>0.5?'⚠ suman '+num(pctTot,1)+'%, no 100%':'suman 100%')+'</span></legend>'+
      '<div class="tbl-wrap"><table class="grid"><tr><th>Concepto</th><th class="num">%</th><th class="num">Importe</th>'+
        '<th>Se cuenta desde</th><th class="num">± d</th><th>Vence</th><th>Pagado</th><th></th></tr>'+
      (po.payments||[]).map((p,i)=>{
        const base = String(p.basis||'fixed');
        return '<tr><td><input type="text" value="'+esc(p.label)+'" onchange="poPay('+i+',\'label\',this.value)"></td>'+
        '<td class="num" style="width:70px"><input type="number" value="'+toNum(p.pct)+'" onchange="poPay('+i+',\'pct\',this.value)"></td>'+
        '<td class="num mut">'+(poFxMissing(po)?num(poAmount(po)*toNum(p.pct)/100,2)+' '+esc(cur()):fmt(poAmount(po)*toNum(p.pct)/100))+'</td>'+
        '<td style="width:170px"><select onchange="poPay('+i+',\'basis\',this.value)">'+
          PAY_ANCLAS.map(a=>'<option value="'+a[0]+'"'+(a[0]===base?' selected':'')+'>'+a[1]+'</option>').join('')+
        '</select></td>'+
        '<td class="num" style="width:70px">'+(base==='fixed' ? '<span class="mut">—</span>'
          : '<input type="number" value="'+toNum(p.offset)+'" onchange="poPay('+i+',\'offset\',this.value)">')+'</td>'+
        '<td style="width:150px">'+(base==='fixed'
          ? '<input type="date" value="'+esc(p.dueDate)+'" onchange="poPay('+i+',\'dueDate\',this.value)">'
          : '<span class="mut" style="font-size:12px">'+esc(poPayDateTexto(po,p))+'</span>')+'</td>'+
        '<td><input type="checkbox" style="width:auto" '+(p.paid?'checked':'')+' onchange="poPay('+i+',\'paid\',this.checked)"></td>'+
        '<td><button class="icon-btn" onclick="poDelPay('+i+')">✕</button></td></tr>';
      }).join('')+
      '</table></div><button class="btn sm" style="margin-top:9px" onclick="poAddPay()">+ Vencimiento</button>'+
      (Math.abs(pctTot-100)>0.5
        ? '<div class="note-box warn" style="margin:10px 0 0"><strong>El calendario no cubre el pedido.</strong> Los vencimientos suman '+num(pctTot,1)+'%: '+
          (pctTot<100 ? fmt(poAmount(po)*(100-pctTot)/100,0)+' de este pedido no aparecen en la proyección de caja, porque no hay ninguna fecha en la que ponerlos. La curva sale mejor de lo que es.'
                      : fmt(poAmount(po)*(pctTot-100)/100,0)+' de más, que la curva sí gasta.')+'</div>'
        : '')+
      ((po.payments||[]).some(p=>!p.paid && !poPayDate(po,p))
        ? '<div class="note-box warn" style="margin:10px 0 0">Hay vencimientos sin fecha resoluble (ancla en producción sin plazo de fabricación declarado, o fecha ilegible). '+
          'Esos importes NO entran en la curva de caja y Tesorería los cuenta aparte.</div>'
        : '')+
      '</div>';
  }
  window.renderPOModal=()=>{
    const c=document.getElementById('modalBody'); if(!c) return;
    const keep={ref:val('mo_ref'),sup:val('mo_sup'),st:val('mo_st'),ord:val('mo_ord'),eta:val('mo_eta'),
                rec:val('mo_rec'),fre:val('mo_fre'),alloc:val('mo_alloc'),
                cur:val('mo_cur'),fx:val('mo_fx'),fxd:val('mo_fxd'),prod:val('mo_prod')};
    if(keep.ref!=null){ po.ref=keep.ref; po.supplierId=keep.sup; po.status=keep.st;
      po.ordered=keep.ord; po.eta=keep.eta; po.received=keep.rec; po.freight=toNum(keep.fre); po.alloc=keep.alloc;
      po.cur=keep.cur; po.fx=toNum(keep.fx); po.fxDate=keep.fxd; po.prodDays=toNum(keep.prod); }
    c.innerHTML=body();
  };
  openModal(id?'Editar pedido de compra':'Nuevo pedido de compra',
    'Los vencimientos que pongas aquí aparecen directamente en la proyección de caja, y pueden colgar de la fecha de pedido o del cierre de producción en vez de ser fechas fijas que se quedan viejas. «Crear lote de coste» reparte el flete con la base que elijas y crea un lote por ENTREGA, fechado el día en que llegó de verdad: la mercancía que sigue en un barco no ha surtido ninguna venta.',
    body(),
    ()=>{
      po.ref=val('mo_ref'); po.supplierId=val('mo_sup'); po.status=val('mo_st');
      po.ordered=val('mo_ord'); po.eta=val('mo_eta'); po.received=val('mo_rec');
      po.freight=n('mo_fre'); po.alloc=val('mo_alloc');
      po.cur=val('mo_cur'); po.fx=n('mo_fx'); po.fxDate=val('mo_fxd'); po.prodDays=n('mo_prod');
      po.items=(po.items||[]).filter(i=>i.sku&&toNum(i.qty)>0);
      if(!id) DB.pos.push(po);
      saveDB(); refreshAll(); toast('Pedido guardado');
    }, id?()=>{ DB.pos=DB.pos.filter(x=>x.id!==id); saveDB(); refreshAll(); }:null);
}

/* =========================================================================
   14 · PUBLICIDAD
   ========================================================================= */
function renderPub(){
  /* CARRIL 4 · El cuerpo vive en `src/24-publicidad.js`. Aquí queda el nombre
     que llaman `refreshAll()` y `go('publicidad')`. La pantalla mantiene sus
     tres huecos de siempre —#adKpis, #stTable, #stVerdict— y el carril añade
     los suyos por DOM, sin abrir `src/02-views.html`, que comparten todos. */
  return pubRenderPublicidad();
}
/* =========================================================================
   15 · CUMPLIMIENTO
   ========================================================================= */
function renderComp(){
  /* Todo el contenido de esta pantalla vive en src/28-cumplimiento.js, que es
     el fichero de este carril. Aquí solo queda el reparto, para no engordar un
     fichero de mil setecientas líneas que leen otros nueve carriles.

     El cambio de fondo respecto a la versión anterior: esta pantalla ya no
     tiene ningún estado que signifique «cumples». Tenía uno —«Tienes marcados
     los registros EPR de todos tus mercados activos»— y se apoyaba en una
     casilla que se marca sin comprobar nada. Un hub de gestión no falla dando
     un error: falla dando un número creíble y falso, y ese era el número
     creíble y falso de este módulo. */
  try{ cumplBannerPPWR(); }catch(e){ console.warn('ppwr', e); }

  /* El contador del menú cuenta PAÍSES EN RIESGO ABIERTO, no casillas sin
     marcar: un país con la casilla puesta y sin número de registro sigue
     estando sin comprobar y tiene que seguir contando. */
  let riesgo = [];
  try{ riesgo = cumplEstados().filter(s=>s.estado==='riesgo'); }catch(e){}
  const navC = document.getElementById('navCump');
  if(navC){
    navC.textContent = riesgo.length || '·';
    navC.title = riesgo.length
      ? riesgo.length+' mercado(s) sin número de registro EPR anotado'
      : 'Ningún mercado en riesgo abierto. Anotado no es comprobado.';
  }

  const act = COUNTRIES.filter(c=>(DB.compliance[c.code]||{}).active);

  tbl('compTable','<tr><th style="width:26px"></th><th>País</th><th class="num">IVA</th><th>NIF-IVA local</th><th>OSS</th>'+
    '<th>EPR</th><th>Registrado el</th><th class="num">Gestoría €/año</th><th class="num">€/ud</th></tr>'+
    COUNTRIES.map(c=>{
      const x = DB.compliance[c.code]||{};
      const st = countryStats().find(s=>s.c.code===c.code)||{units:0};
      const annualUnits = st.units*(365/daysInPeriod());
      const perUnit = annualUnits>0 ? toNum(x.vatCost)/annualUnits : 0;
      const cb=(f,label)=>'<input type="checkbox" style="width:auto" '+(x[f]?'checked':'')+
        ' onchange="setComp(\''+c.code+'\',\''+f+'\',this.checked)" title="'+label+'">';
      /* De dónde salió el país. Un país que está en la lista porque lo dijo un
         documento, y no porque aparezca en un informe, tiene que ir marcado:
         si no, a los tres meses nadie distingue lo medido de lo heredado. */
      const orig = c.origen==='medido'
          ? ' <span class="pill" title="Aparece en los informes reales">medido</span>'
          : (c.origen==='heredado'
              ? ' <span class="pill stop" title="No aparece en ningún informe real; entra porque lo dice el encargo">sin confirmar</span>' : '');
      return '<tr class="'+(x.active?'':'dim')+'">'+
        '<td>'+cb('active','Vendo aquí')+'</td>'+
        '<td class="name"><strong>'+c.code+'</strong> '+c.name+' '+(c.storage?'<span class="pill core">stock</span>':'<span class="pill">EFN</span>')+orig+'</td>'+
        '<td class="num mut">'+c.vat+'%</td>'+
        '<td>'+cb('vatReg','Registro de IVA local')+'</td><td>'+cb('oss','Declarado vía OSS')+'</td>'+
        '<td>'+cb('epr','Registro EPR')+(x.active&&!x.epr?' <span class="pill stop">falta</span>':'')+'</td>'+
        '<td style="width:140px"><input type="date" value="'+esc(x.eprDate||'')+'" onchange="setComp(\''+c.code+'\',\'eprDate\',this.value)"></td>'+
        '<td class="num" style="width:110px"><input type="number" step="50" value="'+toNum(x.vatCost)+'" onchange="setComp(\''+c.code+'\',\'vatCost\',this.value)"></td>'+
        '<td class="num '+(perUnit>0.5?'warn':'mut')+'">'+(perUnit?fmt(perUnit):'—')+'</td></tr>';
    }).join(''));

  const totalVat = act.reduce((a,c)=>a+toNum((DB.compliance[c.code]||{}).vatCost),0);
  let v='<strong>Coste anual de cumplimiento con '+act.length+' mercado'+(act.length===1?'':'s')+' activo'+(act.length===1?'':'s')+': '+fmt(totalVat,0)+'.</strong> ';
  v+='La referencia del sector son entre 960 y 2.400 € por país y año —registro más declaraciones recurrentes—, bastante más que los 400 a 1.000 € que circulan en guías desactualizadas. ';
  const stock = act.filter(c=>c.storage), efn = act.filter(c=>!c.storage);
  if(efn.length) v+='<br><br>Tienes activos '+efn.map(c=>c.code).join(', ')+', que se sirven por EFN transfronterizo: <strong>no necesitan NIF-IVA local</strong> mientras no muevas mercancía allí físicamente, por eso su gestoría figura a cero. Países Bajos es obligatorio como marketplace de listado desde junio de 2025, pero eso no lo convierte en país de almacenamiento. ';
  if(stock.length) v+='<br><br>En '+stock.map(c=>c.code).join(', ')+' sí guardas stock, así que el registro de IVA local es obligatorio y el OSS no lo sustituye: la ventanilla única declara ventas a distancia, y tener mercancía en un Estado miembro no elimina por sí solo la obligación de registro allí <span class="mut">(portal OSS de la Comisión, consultado el '+CUMPL_CONSULTA+').</span> ';
  /* Chequia ya no se justifica con «las fuentes se contradicen»: se dice lo que
     se ha hecho, que es mirar los once informes reales y no encontrarla. */
  v+='<br><br><span class="mut">Chequia figura en la lista porque el encargo la da como país de almacenaje PanEU, pero <strong>no aparece en ninguno de los informes reales</strong> —ni venta, ni jurisdicción, ni traslado—, así que el hub no puede confirmarlo y la marca «sin confirmar». Eslovaquia, en cambio, sí aparece: como país de salida de traslados entre centros logísticos, que es la huella que deja el stock almacenado. Este módulo lleva el control de qué tienes anotado y cuánto cuesta; no presenta declaraciones, no valida ningún número de registro y no sustituye a una gestoría.</span>';
  document.getElementById('compVerdict').innerHTML=v;

  try{ cumplPintarEstados(); }catch(e){ console.warn('cumpl', e); }
}
function setComp(code,f,v){
  if(!DB.compliance[code]) DB.compliance[code]={};
  /* Los números de registro se guardan sin espacios de sobra: un NIF con un
     espacio delante es un NIF distinto para cualquier comparación posterior,
     y aquí lo que importa de un número es que esté o no esté. */
  DB.compliance[code][f] = (f==='vatCost') ? toNum(v)
                         : (typeof v==='string' ? v.trim() : v);
  saveDB(); renderComp(); renderPanel();
}

/* =========================================================================
   16 · MODAL
   ========================================================================= */
function fld(id,label,type,v,unit){
  const inp = type==='number'
    ? '<div class="input-wrap"><input type="number" step="0.01" id="'+id+'" value="'+toNum(v)+'">'+(unit?'<span class="unit">'+unit+'</span>':'')+'</div>'
    : '<input type="'+type+'" id="'+id+'" value="'+esc(v==null?'':v)+'">';
  return '<div class="field"><label>'+label+(unit&&type!=='number'?' <span class="hint">'+unit+'</span>':'')+'</label>'+inp+'</div>';
}
function val(id){ const e=document.getElementById(id); return e?e.value:null; }
function mpChannel(){
  const fbm = val('mp_ch')==='FBM';
  document.getElementById('mp_fbaBox').style.display = fbm?'none':'grid';
  document.getElementById('mp_fbmBox').style.display = fbm?'grid':'none';
  document.getElementById('mp_note').innerHTML = fbm
    ? 'En FBM no pagas tarifa de gestión ni almacenaje, pero el envío, el embalaje y la atención al cliente los pagas tú, y el coste real por pedido casi siempre es mayor de lo que la gente estima. Tampoco entras en tarifa por bajo inventario, así que la banda de cobertura es más ancha. La comisión de referencia sí se paga igual.'
    : 'En FBA pagas tarifa de gestión, almacenaje y los recargos por sobrestock, pero ganas la Buy Box con más facilidad, Prime y la atención al cliente en idioma local. Es el canal por defecto para marca propia.';
}
function openModal(title,desc,body,onSave,onDelete){
  const bg=document.getElementById('modalBg');
  document.getElementById('modalTitle').textContent=title;
  document.getElementById('modalDesc').textContent=desc;
  document.getElementById('modalBody').innerHTML=body;
  const foot=document.getElementById('modalFoot');
  foot.innerHTML = (onDelete?'<button class="btn danger" id="mDel">Eliminar</button>':'')+
    '<button class="btn" id="mCancel">Cancelar</button><button class="btn primary" id="mSave">Guardar</button>';
  document.getElementById('mCancel').onclick=closeModal;
  document.getElementById('mSave').onclick=()=>{ onSave(); closeModal(); };
  if(onDelete) document.getElementById('mDel').onclick=()=>{ if(confirm('¿Eliminar?')){ onDelete(); closeModal(); } };
  bg.classList.add('open');
}
function closeModal(){ document.getElementById('modalBg').classList.remove('open'); }

/* =========================================================================
   17 · EXPORT / IMPORT / DEMO
   ========================================================================= */
/* =========================================================================
   EXPORTACIÓN · una por módulo

   La copia de seguridad es un JSON pensado para volver al hub. Esto es otra
   cosa: la tabla que estás viendo, tal cual, para abrirla en una hoja de
   cálculo. Se exporta lo CALCULADO, no lo importado, porque lo importado ya lo
   tienes en el fichero de Amazon.

   Separador de punto y coma y coma decimal, que es lo que espera un Excel en
   español; con coma de separador y coma decimal, las columnas se desplazan —el
   mismo fallo del que se protege el importador.
   ========================================================================= */
function csvCell(v){
  if(v==null) return '';
  if(typeof v==='number') return String(v).replace('.', ',');
  const s=String(v);
  return /[";\n]/.test(s) ? '"'+s.split('"').join('""')+'"' : s;
}
function descargarCSV(nombre, cabeceras, filas){
  if(!filas.length){ toast('No hay nada que exportar todavía en esta pantalla.'); return; }
  const txt = [cabeceras.join(';')].concat(filas.map(f=>f.map(csvCell).join(';'))).join('\r\n');
  /* BOM para que Excel reconozca el UTF-8 y no parta los acentos. */
  const blob = new Blob(['\ufeff'+txt], {type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='aresstore-'+nombre+'-'+iso(today())+'.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  toast(filas.length+' filas exportadas a '+a.download);
}
function exportRentabilidad(){
  const S = skuStats();
  /* M1.2 · el CSV lleva las mismas reservas que la pantalla: un margen que no
     se enseña porque la muestra no da no puede salir aquí como un número
     limpio, o el hueco se pierde en cuanto alguien abre el fichero en Excel y
     ordena por esa columna. Se escribe vacío, con la razón al lado, y se añade
     el IVA imputado y su procedencia para que el ingreso neto sea auditable. */
  descargarCSV('rentabilidad',
    ['SKU','Producto','Clase ABC','Unidades','Ventas con IVA','IVA imputado','Procedencia del IVA',
     'Ingreso neto','Coste de producto','Coste unitario','Beneficio','Margen %',
     'Por qué no hay margen','% del beneficio','% acumulado'],
    S.map(r=>{
      const p = (typeof pctSeguro==='function') ? pctSeguro(r.profit, r.netRev, r.units)
                                                 : {ok:false, razon:'falta el módulo de métricas'};
      return [r.sku, r.name, r.abc, r.units, r2(r.revenue), r2(r.iva), r.ivaCalidad,
              r2(r.netRev), r2(r.cogs), r2(r.unitCost), r2(r.profit),
              p.ok ? r2(r.margin) : '', p.ok ? '' : p.razon, r2(r.share), r2(r.cum)];
    }));
}
function exportInventario(){
  const I = invStats();
  const paises = COUNTRIES.map(c=>c.code);
  descargarCSV('inventario',
    ['SKU','Producto','Canal','Stock','Stock medido','Venta diaria','Velocidad estimada',
     'Días observados','Cobertura (días)','Plazo (días)',
     'Punto de pedido','En camino','Pedir','Estado','Coste unitario','Valor'].concat(paises),
    /* Una celda VACÍA para lo que no se ha medido, nunca un cero: un cero en un
       CSV es un número que alguien va a sumar. */
    I.map(r=>[r.sku, r.name, r.fbm?'FBM':'FBA',
              r.stockDesconocido?'':r.qty, r.stockDesconocido?'no':'sí',
              r2(r.velocity), r.velocidadEstimada?'sí':'no', r.diasObservados,
              (r.cover===null||r.cover>900)?'':r2(r.cover), r.lead, r.reorderPoint, r.enCamino,
              r.need===null?'':r.need,
              {low:'bajo inventario', over:'sobrestock', ok:'en banda',
               nd:'stock sin medir', sinventa:'sin venta en el periodo'}[r.risk]||r.risk,
              r2(r.unitCost), r2(r.value)]
             .concat(paises.map(c=>(r.byCountry||{})[c]||0))));
}
function exportCatalogo(){
  const filas=[];
  /* Los lotes EN CRUDO, no los fundidos por día: al exportar interesa la
     compra tal y como se cargó, con su fábrica, su flete y de qué pedido vino.
     `mergedLots` es una vista para calcular y no lleva esos campos. */
  DB.products.forEach(p=>{
    (prodLots(p)||[]).forEach(l=>filas.push([p.sku, p.name, l.date, toNum(l.qty),
      r2(toNum(l.unit)), r2(toNum(l.freight)), r2(lotCost(l)), l.ref||'']));
  });
  descargarCSV('lotes-de-coste',
    ['SKU','Producto','Fecha','Unidades','Coste de fábrica','Flete por unidad','Coste puesto','Origen'],
    filas);
}
function exportPublicidad(){
  /* CARRIL 4 · cuerpo en `src/24-publicidad.js`. */
  return pubExportPublicidad();
}
/* M3 · la exportación lleva la BASE del reparto del flete, no solo el flete.
   Un CSV con una columna «flete por unidad» y sin decir de dónde sale es el
   mismo número creíble y falso que en pantalla, pero además circulando por
   correo. Y lleva la divisa y el tipo, dicho como introducido a mano. */
function exportCompras(){
  const filas=[];
  DB.pos.forEach(po=>{
    const sup=(DB.suppliers.filter(s=>s.id===po.supplierId)[0]||{});
    const B = poFreightBasis(po);
    const fx = poFxRate(po);
    (po.items||[]).forEach((i,idx)=>{
      const fleteUd = poFreightShareOf(po, i);
      filas.push([po.ref||po.id, sup.name||'', po.status||'', po.eta||'',
        po.received||'', i.sku, i.qty, poReceivedUnitsOf(po, idx),
        Math.max(0, toNum(i.qty)-poReceivedUnitsOf(po, idx)), poReceipts(po).length,
        r2(i.unitCost), poLineWeight(i), r2(toNum(i.qty)*toNum(i.unitCost)), r2(po.freight),
        B.nombrePedido, B.nombreUsado, r2(B.total), B.unidad,
        r2(fleteUd), r2(toNum(i.unitCost)+fleteUd),
        poCur(po), fx===null ? 'SIN TIPO' : r2(fx), poCur(po)==='EUR' ? 'no' : 'sí, a mano',
        r2(poSinCalendario(po))]);
    });
  });
  descargarCSV('compras',
    ['Pedido','Proveedor','Estado','Llegada prevista','Recibido','SKU','Unidades pedidas',
     'Unidades recibidas','Pendientes','Entregas',
     'Coste de fábrica','kg por unidad','Importe','Flete del pedido',
     'Reparto pedido','Reparto aplicado','Total de la base','Unidad de la base',
     'Flete por unidad','Coste puesto por unidad',
     'Divisa','Tipo de cambio','Tipo introducido a mano','Importe sin calendario de pago'], filas);
}
/* M3 · la exportación abre cada día por las cinco categorías. Las cinco suman
   la variación del saldo por construcción, así que el CSV se puede cuadrar
   contra el extracto sin tener que fiarse de la pantalla. */
function exportTesoreria(){
  const C = cashProjection();
  descargarCSV('caja-90-dias',
    ['Día','Fecha','Cobros','Pagos','Pago de pedido','Saldo',
     'Cat. cobros','Cat. mercancía','Cat. gastos','Cat. inversiones','Cat. dividendos','Suma de categorías'],
    C.map(c=>{
      const k = c.cat||{};
      const suma = toNum(k.cobros)-toNum(k.mercancia)-toNum(k.gastos)-toNum(k.inversiones)-toNum(k.dividendos);
      return [c.k, iso(c.date), r2(c.inflow), r2(c.outflow), r2(c.po), r2(c.bal),
              r2(k.cobros), r2(k.mercancia), r2(k.gastos), r2(k.inversiones), r2(k.dividendos), r2(suma)];
    }));
}
function exportHistorico(){
  const H = hist(), filas=[];
  Object.keys(H.d).sort().forEach(k=>{
    const s=H.d[k].s||{};
    Object.keys(s).forEach(sk=>filas.push([k,'día',sk, s[sk][0], r2(s[sk][1]), r2(s[sk][2]||0)]));
  });
  Object.keys(H.m).sort().forEach(mk=>{
    const s=H.m[mk].s||{};
    Object.keys(s).forEach(sk=>filas.push([mk,'mes compactado',sk, s[sk][0], r2(s[sk][1]), r2(s[sk][2]||0)]));
  });
  descargarCSV('historico', ['Fecha','Detalle','SKU','Unidades','Ingreso','Impuesto'], filas);
}
function exportData(){
  const payload = Object.assign({}, DB, {app:'Aresstore Seller Hub', exported:new Date().toISOString()});
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='aresstore-hub-'+iso(today())+'.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  /* La copia lleva el histórico dentro, así que descargarla es lo que apaga el
     aviso semanal. Se anota la fecha para poder avisar si vuelves a olvidarlo. */
  try{ markBackup(); renderHistorico(); renderPanel(); }catch(e){}
  toast('Copia descargada, con el histórico dentro. Guárdala fuera de este equipo.');
}
function importData(ev){
  const f=ev.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=()=>{
    try{
      const d=JSON.parse(r.result);
      if(!d || typeof d!=='object'){ toast('El archivo no tiene el formato esperado'); return; }
      /* Antes valía cualquier JSON. Un objeto cualquiera pasaba el filtro,
         reemplazaba la base entera y `saveDB()` lo dejaba escrito sin
         preguntar: el histórico —lo único que no se puede reconstruir
         descargando informes otra vez— desaparecía por soltar el fichero
         equivocado. */
      const esCopia = d.app==='Aresstore Seller Hub' ||
                      (Array.isArray(d.products) && d.settings && d.imports);
      if(!esCopia){
        toast('Ese archivo no es una copia de seguridad del hub. No lo cargo: reemplazaría tus datos y tu histórico.');
        ev.target.value=''; return;
      }
      /* Y una copia con la FORMA correcta y el contenido vacío también pasaba:
         `{"products":[],"settings":{},"imports":{}}` se llevaba el histórico
         por delante. El diálogo enseñaba lo que pierdes y nunca lo que trae el
         fichero entrante, que es la mitad que permite decidir. */
      const hs = (function(){ try{ return historyStats(); }catch(e){ return {span:0}; } })();
      const trae = {
        prod: (d.products||[]).length,
        dias: d.history && d.history.d ? Object.keys(d.history.d).length : 0,
        meses: d.history && d.history.m ? Object.keys(d.history.m).length : 0,
        fecha: d.exported ? String(d.exported).slice(0,10) : null
      };
      if(!trae.prod && !trae.dias && !trae.meses && (hs.span>0 || DB.products.length)){
        toast('Esa copia viene vacía: ni productos ni histórico. No la cargo, porque borraría lo que tienes.');
        ev.target.value=''; return;
      }
      if((hs.span>0 || DB.products.length) && !confirm(
          'Restaurar reemplaza TODO lo que tienes ahora.\n\n'+
          'PIERDES: '+DB.products.length+' productos'+(hs.span>0?' y '+hs.span+' días de histórico desde el '+hs.first:' y ningún histórico')+'.\n'+
          'RECIBES: '+trae.prod+' productos y '+(trae.dias||trae.meses?trae.dias+' días'+(trae.meses?' + '+trae.meses+' meses compactados':''):'ningún histórico')+
          (trae.fecha?' · copia del '+trae.fecha:'')+'.\n\n'+
          'El histórico no se puede reconstruir descargando informes otra vez. ¿Continuar?')){
        ev.target.value=''; return;
      }
      /* `app` y `exported` son del sobre, no del contenido: si se quedan
         dentro, se guardan en la base y vuelven a salir en la copia siguiente. */
      delete d.app; delete d.exported;
      /* Fusión superficial con una excepción: `settings`. Una copia con
         `settings:{}` sustituía el objeto entero y dejaba la base sin `cash`,
         así que Tesorería y el P&L reventaban DESPUÉS, lejos del sitio donde
         se causó el daño. Los ajustes que la copia no traiga se quedan con su
         valor por defecto. */
      const base = blankDB();
      const settings = Object.assign({}, base.settings, d.settings||{});
      Object.keys(base.settings||{}).forEach(k=>{
        if(base.settings[k] && typeof base.settings[k]==='object' && !Array.isArray(base.settings[k]))
          settings[k] = Object.assign({}, base.settings[k], (d.settings&&d.settings[k])||{});
      });
      DB = Object.assign(base, d, {settings});
      TARGET = Object.assign(TARGET, (DB.settings&&DB.settings.targets)||{});
      saveDB(); bootValues(); refreshAll(); toast('Datos restaurados');
    }catch(e){ toast('No se pudo leer el archivo'); }
    ev.target.value='';
  };
  r.readAsText(f);
}
function loadDemo(){
  const hs = (function(){ try{ return historyStats(); }catch(e){ return {span:0}; } })();
  if(hs.span>0 && !confirm('ATENCIÓN: esto borra también tu HISTÓRICO ('+hs.span+' días archivados desde el '+hs.first+').\n\n'+
      'El histórico no se puede reconstruir descargando informes otra vez, porque Amazon no guarda el stock de días pasados. '+
      'Descarga primero una copia de seguridad.\n\n¿Cargar los datos de ejemplo de todas formas?')) return;
  if(!hs.span && DB.products.length && !confirm('Se reemplazan los datos actuales por un juego de ejemplo. ¿Continuar?')) return;
  DB = blankDB();
  DB.suppliers=[
    {id:'s1',name:'Ningbo Handa Ltd.',country:'CN',lead:52,moq:500,terms:'30% anticipo / 70% contra B/L',incoterm:'FOB Ningbo',notes:'Buen acabado. Dos incidencias de etiquetado en 2025.'},
    {id:'s2',name:'Poliplast Ibérica',country:'ES',lead:14,moq:200,terms:'60 días fecha factura',incoterm:'EXW Valencia',notes:'Más caro pero permite lotes cortos.'}
  ];
  /* M1.1 · los lotes del ejemplo suben de precio con el tiempo, que es lo que
     pasa de verdad. Sirven para ver de un vistazo que cambiar de método mueve
     el beneficio del periodo sin que se haya vendido nada distinto. */
  const L = (d,qty,unit,freight,ref)=>({id:uid(), date:iso(addDays(today(),-d)), qty, unit, freight, ref});
  DB.products=[
    {id:'p1',sku:'ARS-ROD-01',name:'Rodillo de masaje muscular',supplierId:'s1',cogs:4.5,freight:1.2,fba:3.2,litres:1.5,referral:15,price:24.99,
     lots:[L(300,500,3.95,0.92,'PO-251020'), L(140,600,4.30,1.05,'PO-260328'), L(45,700,4.50,1.20,'PO-260703')]},
    {id:'p2',sku:'ARS-BAN-02',name:'Set de bandas elásticas',supplierId:'s1',cogs:2.8,freight:0.7,fba:2.9,litres:0.9,referral:15,price:17.99,
     lots:[L(300,800,2.40,0.55,'PO-251020'), L(140,900,2.70,0.66,'PO-260328'), L(45,1000,2.80,0.70,'PO-260703')]},
    {id:'p3',sku:'ARS-EST-03',name:'Esterilla plegable',supplierId:'s2',cogs:8.4,freight:2.6,fba:5.1,litres:6.2,referral:15,price:39.99,
     lots:[L(210,200,7.90,2.35,'PO-260118'), L(60,250,8.40,2.60,'PO-260618')]},
    {id:'p4',sku:'ARS-PEL-04',name:'Pelota de liberación miofascial',supplierId:'s1',cogs:1.6,freight:0.4,fba:2.6,litres:0.6,referral:15,price:11.99,
     lots:[L(300,1500,1.42,0.31,'PO-251020'), L(100,2000,1.60,0.40,'PO-260508')]},
    {id:'p5',sku:'ARS-KIT-05',name:'Kit voluminoso de recuperación',supplierId:'s2',cogs:19.5,freight:6.2,fba:0,litres:24,referral:15,price:89.99,
     channel:'FBM',fbmShip:7.4,fbmStock:60,
     lots:[L(180,120,18.20,5.60,'PO-260219'), L(40,100,19.50,6.20,'PO-260708')]}
  ];
  DB.expenses=[{id:'e1',concept:'Gestoría y contabilidad',amount:280},{id:'e2',concept:'Herramientas (Helium 10, etc.)',amount:99},
               {id:'e3',concept:'Cuota Amazon Professional',amount:39},{id:'e4',concept:'Almacén y prep',amount:150}];
  DB.pos=[{id:'o1',ref:'PO-260715',supplierId:'s1',status:'transit',alloc:'units',freight:640,
    ordered:iso(addDays(today(),-38)), eta:iso(addDays(today(),14)),
    items:[{sku:'ARS-ROD-01',qty:600,unitCost:4.35},{sku:'ARS-BAN-02',qty:900,unitCost:2.70}],
    payments:[{label:'Anticipo 30%',pct:30,dueDate:iso(addDays(today(),-38)),paid:true},
              {label:'Saldo contra B/L',pct:70,dueDate:iso(addDays(today(),9)),paid:false}]}];
  ['DE','FR','IT','ES'].forEach(c=>{ DB.compliance[c].active=true; DB.compliance[c].vatReg=true; });
  DB.compliance.ES.epr=true; DB.compliance.DE.epr=true;

  // --- informes sintéticos con las cabeceras reales de Amazon ---
  const chans=['Amazon.de','Amazon.fr','Amazon.it','Amazon.es'];
  const orders=[];
  for(let d=0; d<120; d++){
    const date = iso(addDays(today(), -d));
    DB.products.forEach((p,pi)=>{
      const base=[7,5,2,4,1.2][pi]||1;
      const q = Math.max(0, Math.round(base + Math.sin((d+pi*7)/9)*2 + (d%11===0?3:0)));
      for(let k=0;k<Math.min(q,4);k++){
        const units = Math.max(1, Math.round(q/4));
        orders.push({amazonorderid:'171-'+(1000000+d*17+pi*3+k), purchasedate:date+'T10:00:00+00:00',
          fulfillmentchannel: p.channel==='FBM' ? 'Merchant' : 'Amazon',
          saleschannel:chans[(d+k+pi)%4], sku:p.sku, asin:'B0'+(pi+1)+'XXXXXX', itemstatus:'Shipped',
          quantity:String(units), itemprice:(p.price*units).toFixed(2), itemtax:(p.price*units*0.21/1.21).toFixed(2),
          shipcountry:['DE','FR','IT','ES'][(d+k+pi)%4]});
      }
    });
  }
  DB.imports.orders={rows:orders,count:orders.length,file:'demo-all-orders.csv',loadedAt:new Date().toISOString(),cols:33};

  const inv=[], mc=[];
  const stocks={'ARS-ROD-01':420,'ARS-BAN-02':180,'ARS-EST-03':95,'ARS-PEL-04':1400};
  DB.products.filter(p=>p.channel!=='FBM').forEach(p=>{
    inv.push({sku:p.sku, fnsku:'X00'+p.sku, asin:'B0X', afnfulfillablequantity:String(stocks[p.sku]),
              afntotalquantity:String(stocks[p.sku]), productname:p.name});
    ['DE','FR','IT','ES'].forEach((c,i)=>mc.push({sellersku:p.sku, country:c,
      quantityforlocalfulfillment:String(Math.round(stocks[p.sku]*[0.42,0.24,0.16,0.18][i]))}));
  });
  DB.imports.inventory={rows:inv,count:inv.length,file:'demo-fba-inventory.csv',loadedAt:new Date().toISOString(),cols:21};
  DB.imports.multicountry={rows:mc,count:mc.length,file:'demo-multicountry.csv',loadedAt:new Date().toISOString(),cols:6};

  const st=[];
  const terms=[['rodillo masaje muscular',0],['foam roller',0],['rodillo fitness',0],['masajeador espalda',1],
    ['banda elastica fitness',0],['gomas entrenamiento',1],['esterilla yoga plegable',0],['pelota lacrosse masaje',1],
    ['rodillo de espuma barato',2],['masaje piernas maquina',2],['rodillo pilates',0],['fitness accesorios',2]];
  terms.forEach((t,i)=>{
    const clicks = 30+i*11, spend=(clicks*0.62).toFixed(2);
    const orders_ = t[1]===0? Math.round(clicks*0.09) : (t[1]===1? Math.round(clicks*0.03) : 0);
    st.push({customersearchterm:t[0], campaignname:'SP · '+(i<4?'Rodillo':i<7?'Bandas':'Genérico')+' · exacta',
      impressions:String(clicks*38), clicks:String(clicks), spend:spend,
      sales:(orders_*23.4).toFixed(2), orders:String(orders_)});
  });
  DB.imports.searchterm={rows:st,count:st.length,file:'demo-search-terms.csv',loadedAt:new Date().toISOString(),cols:12};

  const ret=[];
  for(let i=0;i<46;i++){
    const p=DB.products[i%4];
    ret.push({returndate:iso(addDays(today(),-(i*2))), sku:p.sku, quantity:'1',
      detaileddisposition:i%3?'SELLABLE':'CUSTOMER_DAMAGED', reason:'NO_LONGER_NEEDED', orderid:'171-x'+i});
  }
  DB.imports.returns={rows:ret,count:ret.length,file:'demo-returns.csv',loadedAt:new Date().toISOString(),cols:13};

  DB.settings.cash={start:8400,cycle:14,reserve:15,vat:21,ppcDaily:0};
  /* El ejemplo también alimenta el histórico: si no, M0 parecería vacío justo
     cuando alguien está recorriendo los módulos para entender qué hace cada uno. */
  /* B1 · la foto de stock ya no se sella con el día de hoy por defecto: sin
     fecha del informe, `captureStock()` se niega a archivar. Los datos de
     ejemplo se generan AHORA MISMO, así que su foto sí es de hoy, y eso se
     dice aquí explícitamente en vez de que el motor lo suponga. */
  DB.settings.stockDate = iso(today());
  try{ logImport('orders','Todos los pedidos',orders.length,'demo-all-orders.csv','datos de ejemplo'); captureAll(); }catch(e){}
  saveDB(); bootValues(); refreshAll();
  toast('Datos de ejemplo cargados. Recorre los módulos y luego vacíalos para meter los tuyos.');
}

/* =========================================================================
   17b · VALIDACIONES GUARDADAS (módulo Validar producto)
   ========================================================================= */
function currentSnapshot(){
  const ids=['country','vat','price','cogs','freight','referral','fba','ppc','returnRate','unsellable',
             'retProcMode','retProcEur','litres','stockMonths','storageRate','lowInv','epr','vatAnnual','units','monthly'];
  const d={}; ids.forEach(k=>{const el=document.getElementById(k); if(el) d[k]=el.value;});
  d.fuel=chk('fuel'); d.ppcMode=ppcMode;
  d.countryState=JSON.parse(JSON.stringify(countryState));
  return d;
}
function saveProduct(){
  const name=(val('saveName')||'').trim();
  if(!name){ toast('Ponle un nombre al producto'); return; }
  const i=inputs(), e=unitEconomics(i), s=stressTest(i);
  const failed=[e.profit>0, e.marginNet>=TARGET.net, e.marginContrib>=TARGET.contrib,
                e.roi>=TARGET.roi, s[s.length-1].profit>0].filter(x=>!x).length;
  DB.saved.unshift({id:Date.now(), name, marginNet:e.marginNet, profit:e.profit, roi:e.roi,
                    failed, state:e.profit<=0?'stop':(failed?'caution':'go'), snapshot:currentSnapshot()});
  document.getElementById('saveName').value='';
  const ok=saveDB(); renderSaved();
  toast(ok? ('Guardado: '+name) : ('Guardado solo en memoria: '+name+' — descarga una copia'));
}
function renderSaved(){
  const list=document.getElementById('savedList'); if(!list) return;
  if(!DB.saved.length){
    list.innerHTML='<div class="empty">Aún no has validado ningún producto. Evalúa uno y guárdalo para construir tu histórico de decisiones y comparar candidatos entre sí.</div>';
    return;
  }
  list.innerHTML=DB.saved.map(p=>
    '<div class="saved-item"><span class="dot '+p.state+'"></span>'+
    '<div><div class="s-name">'+esc(p.name)+'</div>'+
    '<div class="s-meta">'+fmt(p.profit)+'/ud · ROI '+(isFinite(p.roi)?num(p.roi,0):'—')+'% · '+(5-(p.failed||0))+'/5 criterios</div></div>'+
    '<div class="s-right"><span class="s-margin '+(p.state==='go'?'pos':p.state==='caution'?'warn':'neg')+'">'+num(p.marginNet,1)+'%</span>'+
    '<button class="icon-btn" title="Cargar" onclick="loadProduct('+p.id+')">↺</button>'+
    '<button class="icon-btn" title="Eliminar" onclick="delProduct('+p.id+')">✕</button></div></div>').join('');
}
function loadProduct(id){
  const p=DB.saved.filter(x=>x.id===id)[0]; if(!p) return;
  const s=p.snapshot;
  Object.keys(s).forEach(k=>{
    if(k==='fuel'){ document.getElementById('fuel').checked=s.fuel; }
    else if(k==='ppcMode'){ ppcMode=s.ppcMode; setPpcModeVisual(); }
    else if(k==='countryState'){ countryState=s.countryState||{}; }
    else { const el=document.getElementById(k); if(el) el.value=s[k]; }
  });
  onRetProc();
  const c=COUNTRIES.filter(x=>x.code===val('country'))[0];
  if(c){ const li=document.getElementById('lowInv'); li.disabled=!c.lowInv; }
  calc(); window.scrollTo(0,0); toast('Cargado: '+p.name);
}
function delProduct(id){ DB.saved=DB.saved.filter(x=>x.id!==id); saveDB(); renderSaved(); toast('Eliminado'); }

/* =========================================================================
   18 · ARRANQUE
   ========================================================================= */
function bootValues(){
  const t=DB.settings.targets||TARGET; TARGET=Object.assign({},TARGET,t);
  const set=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
  set('tgNet',TARGET.net); set('tgContrib',TARGET.contrib); set('tgRoi',TARGET.roi);
  set('tgTacos',TARGET.tacos); set('tgCover',TARGET.cover); set('tgCash',TARGET.cash);
  const cs=DB.settings.cash;
  set('cashStart',cs.start); set('cashCycle',cs.cycle); set('cashReserve',cs.reserve); set('cashVat',cs.vat);
}
/* CACHÉ DE UN SOLO REPINTADO (4-10-2026). Cada clic repinta las diez
   pantallas, y con un año de informes de términos cargado eso calculaba la
   publicidad decenas de veces con los mismos datos: decenas de segundos por
   clic, y bastante más en un móvil. La caché nace al
   empezar `refreshAll()` y muere al terminar, así que nada de lo que se cambie
   después (un informe, una asignación, el periodo) puede leer un resultado
   viejo. Dentro, la clave lleva el periodo, el país y las asignaciones, porque
   algunas pantallas los cambian un momento para calcular otra columna.
   Verificado pintando todas las pantallas con caché y sin ella: texto
   idéntico (tests/revision1004.test.js, T11). */
var MEMO_REPINTADO = null;
function memoRepintado(nombre, f){
  if(!MEMO_REPINTADO) return f();
  const k = nombre+'|'+(typeof periodDays!=='undefined'?periodDays:'')+'|'+(typeof countryFilter!=='undefined'?countryFilter:'')+
    '|'+JSON.stringify(DB.ppcAsig||{});
  if(!(k in MEMO_REPINTADO)) MEMO_REPINTADO[k] = f();
  return MEMO_REPINTADO[k];
}
function refreshAll(){
  const dueno = !MEMO_REPINTADO;
  if(dueno && !(typeof window!=='undefined' && window.__SIN_MEMO)) MEMO_REPINTADO = {};
  try{ refreshAllSinMemo(); } finally { if(dueno) MEMO_REPINTADO = null; }
}
function refreshAllSinMemo(){
  try{ renderPanel(); }catch(e){ console.warn('panel',e); }
  try{ renderDatos(); }catch(e){ console.warn('datos',e); }
  try{ renderHistorico(); }catch(e){ console.warn('hist',e); }
  try{ renderRent(); }catch(e){ console.warn('rent',e); }
  try{ renderTesoreria(); }catch(e){ console.warn('tes',e); }
  try{ renderCatalogo(); }catch(e){ console.warn('cat',e); }
  try{ renderInv(); }catch(e){ console.warn('inv',e); }
  try{ renderCompras(); }catch(e){ console.warn('com',e); }
  try{ renderPub(); }catch(e){ console.warn('pub',e); }
  try{ renderComp(); }catch(e){ console.warn('cump',e); }
  try{ renderSaved(); }catch(e){}
  try{ if(typeof calc==='function') calc(); }catch(e){}
}
let toastT;
function toast(msg){
  const t=document.getElementById('toast');
  t.textContent=msg; t.classList.add('show');
  clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove('show'),3600);
}
/* drag & drop */
(function(){
  const d=document.getElementById('drop'); if(!d) return;
  ['dragenter','dragover'].forEach(ev=>d.addEventListener(ev,e=>{e.preventDefault();d.classList.add('over');}));
  ['dragleave','drop'].forEach(ev=>d.addEventListener(ev,e=>{e.preventDefault();d.classList.remove('over');}));
  d.addEventListener('drop',e=>{ if(e.dataTransfer&&e.dataTransfer.files) handleFiles(e.dataTransfer.files); });
})();
document.getElementById('modalBg').addEventListener('click',e=>{ if(e.target.id==='modalBg') closeModal(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeModal(); });

/* selector global de país */
(function(){
  const s=document.getElementById('gCountry');
  s.innerHTML='<option value="ALL">Todos los mercados</option>'+
    COUNTRIES.map(c=>'<option value="'+c.code+'">'+c.name+'</option>').join('');
})();

bindToc('#docToc','#view-diagnostico');
bindToc('#auditToc','#view-auditoria');
bindToc('#acercaToc','#view-acerca');

DB = loadDB();
TARGET = Object.assign(TARGET, (DB.settings&&DB.settings.targets)||{});
bootValues();
onCountryChange();
onRetProc();
refreshAll();
renderHome();
/* Se entra siempre por el lanzador, salvo que se vuelva con la app abierta.
   #gestion/<vista> abre directamente esa pantalla (lo usan los enlaces del Arestora Hub).
   La dirección recuerda la pantalla abierta, así que una recarga (también la de la
   actualización automática) vuelve a la misma pantalla y no al Panel. */
(function(){
  document.querySelectorAll('.nav-item[data-view]').forEach(b => b.addEventListener('click', () => {
    if((location.hash||'').indexOf('#gestion') === 0){ try{ history.replaceState(null,'','#gestion/'+b.dataset.view); }catch(e){} }
  }));
  const m = /^#gestion(?:\/([a-z]+))?$/.exec(location.hash||'');
  if(!m) return;
  openApp();
  if(m[1] && document.querySelector('.nav-item[data-view="'+m[1]+'"]')) go(m[1]);
  else { try{ history.replaceState(null,'','#gestion/panel'); }catch(e){} }
})();


/* =========================================================================
   19 · ACTUALIZACIÓN AUTOMÁTICA
   Publico un cambio, Vercel lo despliega y la app se pone al día sola. Pero
   no recarga si estás escribiendo o tienes un formulario abierto: en ese caso
   avisa y espera. Recargar a alguien a media frase es una falta de respeto.
   ========================================================================= */
let swRefreshing = false;
function puedeRecargarAhora(){
  const bg = document.getElementById('modalBg');
  if(bg && bg.classList.contains('open')) return false;
  const a = document.activeElement;
  if(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
  return true;
}
if('serviceWorker' in navigator){
  window.addEventListener('load', function(){
    navigator.serviceWorker.register('sw.js').catch(function(e){ console.warn('sw no registrado', e); });
  });
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if(swRefreshing) return;
    if(puedeRecargarAhora()){ swRefreshing = true; location.reload(); }
    else toast('Hay una versión nueva de la app. Recarga cuando termines lo que estás haciendo.');
  });
}
