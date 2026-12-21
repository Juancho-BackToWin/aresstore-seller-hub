/* ═══════════════════════════════════════════════════════════════════════════
   CEREBRO · lo que hace el Cerebro Seller, en lenguaje llano (19-dic-2026)

   QUÉ RESPONDE. «¿Qué está haciendo el cerebro con mi cuenta, qué ha salido
   bien o mal, qué está aprendiendo y qué necesita de mí?».
   Juancho, 19-dic 21:57: «todo lo que salga debe aparecer en mi Hub… sin dar el
   OK a todo, solo a lo imprescindible; lo que sabes tú más que yo, tómalo tú y
   simplemente informa, con términos que yo entienda».

   DE DÓNDE SALE. amz_panel_cerebro() (servidor/sql/011_cerebro_seller.sql), con
   la sesión del titular, la misma de «En vivo». Lo escriben las tareas del
   cerebro (manual: CEREBRO-SELLER.md en el proyecto).

   20-dic: control (pausa y modo de cada mano), dinero mes a mes, productos
   clasificados, cuánto mandar a Amazon, plazos de cada decisión y subida de
   exportaciones de mercado (servidor/sql/012_cerebro_afinado.sql).

   20-dic, noche: semáforo de salud arriba del todo (amz_panel_salud,
   servidor/sql/015_cerebro_salud.sql). Verde funciona, amarillo algo falla,
   rojo no funciona; gris si no se ha podido comprobar (nunca verde por defecto).

   QUÉ NO HACE.
   · No calcula nada: enseña lo que el cerebro ha medido y escrito; los números
     salen de las funciones del servidor, no de esta pantalla. Si una fila
     no trae explicación llana, enseña la acción técnica tal cual y lo dice.
   · Solo deja decidir lo que el cerebro marca como «necesita tu OK»
     (requiere_ok): comprar stock, destruir inventario, cerrar un ASIN, vender en
     otro país o cambiar límites. Lo demás ya está decidido por el cerebro.
   ═══════════════════════════════════════════════════════════════════════════ */

const CEREBRO = { datos:null, salud:null, cargado:null, cargando:false, error:'', aviso:'' };

/* ── Semáforo de salud (20-dic, 015_cerebro_salud.sql) ──────────────────────
   Juancho: «si está verde funciona, amarillo algún fallo y en rojo el cerebro
   no funciona». El color lo calcula amz_panel_salud() en el servidor; aquí solo
   se pinta. Si el servidor no responde, el semáforo NO sale verde: sale gris
   con «no sé», porque un verde por defecto es justo el número creíble y falso
   que METODO prohíbe. */
const SEMAFORO_COLOR = { verde:'var(--go)', amarillo:'var(--caution)', rojo:'var(--stop)', gris:'var(--muted-2)' };
function cerebroSemaforoLlano(c){
  return ({verde:'Funciona', amarillo:'Funciona, pero algo falla', rojo:'No funciona', gris:'No lo sé'})[c] || 'No lo sé';
}
function cerebroSemaforoHtml(S){
  const ok = S && ['verde','amarillo','rojo'].includes(S.color);
  const c = ok ? S.color : 'gris';
  const titulo = ok ? esc(S.resumen || cerebroSemaforoLlano(c)) : 'No he podido comprobar si el cerebro funciona.';
  const luces = ['rojo','amarillo','verde'].map(k=>
    '<span data-luz="'+k+'" style="display:block;width:30px;height:30px;border-radius:50%;margin:5px auto;background:'+
    (k===c ? SEMAFORO_COLOR[k] : 'var(--hair)')+';'+(k===c ? 'box-shadow:0 0 14px '+SEMAFORO_COLOR[k]+';' : 'opacity:.5;')+'"></span>').join('');
  let h = '<div class="panel" id="cerebroSemaforo" data-color="'+c+'" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;border-left:6px solid '+SEMAFORO_COLOR[c]+'">'+
    '<div style="background:var(--ink);border-radius:22px;padding:6px 8px">'+luces+'</div>'+
    '<div style="flex:1;min-width:220px"><h2 style="margin:0 0 4px">'+titulo+'</h2>'+
    '<p class="desc" style="margin:0">'+(c==='verde' ? 'Todas las piezas están vivas.' :
       c==='amarillo' ? 'Sigue trabajando. Abajo verás qué pieza falla.' :
       c==='rojo' ? '<strong>Nadie vigila stock, anuncios ni precios mientras esté en rojo.</strong> Abre una conversación en el proyecto del Seller y di «el semáforo del cerebro está en rojo».' :
       'Puede que tu sesión haya caducado o que el servidor no responda. Pulsa «Actualizar».')+
    (S && S.calculado ? ' <span class="hint">Comprobado '+esc(vivoFechaCorta(S.calculado))+'.</span>' : '')+'</p></div></div>';
  if(ok && (S.senales||[]).length){
    const orden = {rojo:0, amarillo:1, verde:2, gris:3};
    const ss = (S.senales||[]).slice().sort((a,b)=>(orden[a.color]??9)-(orden[b.color]??9));
    h += '<details class="panel"'+(c==='verde' ? '' : ' open')+'><summary><strong>Qué mira el semáforo</strong> · '+
      ss.filter(x=>x.color==='verde').length+' de '+ss.filter(x=>x.color!=='gris').length+' en verde</summary>'+
      '<div class="tbl-wrap"><table class="grid"><tbody>'+
      ss.map(x=>'<tr data-senal="'+esc(x.clave)+'"><td style="width:22px"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:'+
        (SEMAFORO_COLOR[x.color]||SEMAFORO_COLOR.gris)+'"></span></td><td><strong>'+esc(x.nombre)+'</strong>'+
        (x.color==='gris' ? ' <span class="hint">(aún no le toca)</span>' : '')+'</td><td>'+esc(x.texto||'')+'</td></tr>').join('')+
      '</tbody></table></div>'+
      '<p class="hint">Verde si todo está vivo. Amarillo si algo se ha saltado una vez o ha fallado. Rojo si los datos, las tareas automáticas o las pasadas diaria o semanal llevan demasiado sin dar señal. El investigador y el cerebro de producto, como mucho, ponen amarillo.</p></details>';
  }
  return h;
}

/* ── Traducciones a lenguaje llano (puras; las prueba tests/cerebro.test.js) ── */
function cerebroEstadoLlano(e){
  return ({
    decidida:'Decidido, pendiente de aplicar', ejecutada:'Hecho', propuesta:'Propuesto',
    aprobada:'Aprobado por ti', rechazada:'Rechazado por ti', caducada:'Ya no aplica',
    alerta:'Aviso', informe:'Informe', descartada:'Descartado', lanzamiento:'En lanzamiento',
    traspasado:'Pasado a gestión normal'
  })[e] || (e || '—');
}
function cerebroPuntuacionLlana(p){
  if(p===null || p===undefined || p==='') return 'Aún no se ha medido';
  const n = Number(p);
  if(n >= 2) return 'Salió muy bien';
  if(n === 1) return 'Salió bien';
  if(n === 0) return 'Sin efecto claro';
  if(n === -1) return 'Salió mal (se corrige)';
  return 'Salió muy mal (se revierte)';
}
function cerebroQuienLlano(c){
  return ({operativo:'Gestión de la cuenta', producto:'Productos nuevos', investigador:'Investigación'})[c] || (c || '—');
}
function cerebroClaseLlana(c){
  return ({mantener:'Gana dinero: mantener', optimizar:'Gana poco: mejorar', dejar_de_reponer:'Casi no gana: no reponer más de lo justo',
    liquidar:'Para liquidar', sin_coste:'Falta su coste', sin_ventas:'Sin ventas', sin_clasificar:'Sin clasificar'})[c] || (c || '—');
}
function cerebroRepoLlana(d){
  return ({urgente:'Manda ya', enviar:'Manda', esperar:'No hace falta', no_reponer:'No se repone', sin_ventas:'No vende'})[d] || (d || '—');
}
function cerebroModoLlano(m){
  return ({apagado:'Apagada', sombra:'En prueba: calcula y apunta, no toca nada', informa:'Solo informa', activo:'Activa: aplica cambios'})[m] || (m || '—');
}
/* Días que faltan hasta un plazo (AAAA-MM-DD), contando desde hoy. */
function cerebroDiasHasta(plazo, hoy){
  if(!plazo) return null;
  const a = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const [y,m,d] = String(plazo).slice(0,10).split('-').map(Number);
  return Math.round((Date.UTC(y, m-1, d) - a) / 864e5);
}
/* Resumen para la cabecera: cuántas esperan, cuántas hechas en 7 días, nota del último mes. */
function cerebroResumen(D, hoy){
  const lim = new Date(hoy.getTime() - 7*24*3600*1000);
  const hecho7 = (D.hecho||[]).filter(r => r.creada && new Date(r.creada) >= lim).length;
  const prog = (D.progreso||[])[0] || null;
  return {
    esperan: (D.esperan||[]).length,
    hecho7,
    nota: prog ? Number(prog.puntuacion_media) : null,
    evaluadas: prog ? Number(prog.evaluadas) : 0,
    aprendizajes: (D.aprendizajes||[]).length
  };
}

/* ── Carga ──────────────────────────────────────────────────────────────── */
async function cerebroCargar(){
  if(CEREBRO.cargando) return;
  const token = await vivoToken().catch(()=>null);
  if(!token){ renderCerebro(); return; }
  CEREBRO.cargando = true; CEREBRO.error = ''; renderCerebro();
  try{
    const [datos, salud] = await Promise.all([
      vivoRpc('amz_panel_cerebro', {}, token),
      vivoRpc('amz_panel_salud', {}, token).catch(()=>null)   // si falla, el semáforo sale gris, no verde
    ]);
    CEREBRO.datos = datos; CEREBRO.salud = salud;
    CEREBRO.cargado = new Date();
  }catch(e){
    CEREBRO.error = e.permiso ? 'Tu sesión no tiene permiso o ha caducado. Entra de nuevo en «En vivo».' : 'No se ha podido leer el cerebro: '+e.message;
  }
  CEREBRO.cargando = false; renderCerebro();
  if(typeof panelVivoRender==='function') panelVivoRender();   // el Panel usa este mismo objeto
}
async function cerebroDecidir(id, decision){
  const nota = (document.getElementById('cerebroNota'+id)||{}).value || '';
  const token = await vivoToken().catch(()=>null);
  if(!token){ CEREBRO.error = 'Tu sesión ha caducado. Entra de nuevo en «En vivo».'; renderCerebro(); return; }
  try{
    await vivoRpc('amz_panel_decidir', {p_id:id, p_decision:decision, p_nota:nota}, token);
    CEREBRO.aviso = 'Guardado: '+(decision==='aprobada'?'aprobado':'rechazado')+'. El cerebro lo aplicará en su siguiente pasada.';
    CEREBRO.cargado = null; await cerebroCargar();
  }catch(e){ CEREBRO.error = 'No se ha podido guardar tu decisión: '+e.message; renderCerebro(); }
}

async function cerebroRpc(fn, args, ok){
  const token = await vivoToken().catch(()=>null);
  if(!token){ CEREBRO.error = 'Tu sesión ha caducado. Entra de nuevo en «En vivo».'; renderCerebro(); return; }
  try{ await vivoRpc(fn, args, token); CEREBRO.aviso = ok; CEREBRO.error = ''; CEREBRO.cargado = null; await cerebroCargar(); }
  catch(e){ CEREBRO.error = 'No se ha podido guardar: '+e.message; renderCerebro(); }
}
function cerebroPausa(p){ return cerebroRpc('amz_panel_cerebro_pausa', {p_pausa:p}, p ? 'Cerebro en pausa: no cambiará nada hasta que lo reanudes.' : 'Cerebro reanudado.'); }
function cerebroModo(mano){
  const modo = (document.getElementById('cerebroModo_'+mano)||{}).value;
  const conf = (document.getElementById('cerebroConf_'+mano)||{}).value || '';
  if(modo==='activo' && conf.trim().toUpperCase()!=='ACTIVAR'){ CEREBRO.error = 'Para activar una mano escribe ACTIVAR en la casilla de al lado.'; renderCerebro(); return; }
  return cerebroRpc('amz_panel_cerebro_modo', {p_mano:mano, p_modo:modo, p_confirmacion:conf}, 'Guardado: '+mano+' → '+cerebroModoLlano(modo)+'.');
}
async function cerebroSubir(){
  const f = (document.getElementById('cerebroFichero')||{}).files;
  const fuente = (document.getElementById('cerebroFuente')||{}).value || 'otra';
  if(!f || !f.length){ CEREBRO.error = 'Elige primero el fichero.'; renderCerebro(); return; }
  if(f[0].size > 3*1024*1024){ CEREBRO.error = 'El fichero pasa de 3 MB.'; renderCerebro(); return; }
  const texto = await f[0].text();
  return cerebroRpc('amz_panel_subir_documento', {p_fuente:fuente, p_nombre:f[0].name, p_texto:texto}, 'Exportación guardada: el cerebro de producto la usará en su próxima pasada.');
}

/* ── Pintado ────────────────────────────────────────────────────────────── */
function cerebroTexto(r){
  return r.explicacion ? esc(r.explicacion)
    : esc(r.accion||'')+' <span class="hint">(sin explicación llana: es el texto técnico)</span>';
}
function cerebroHtml(D, hoy){
  const s = cerebroResumen(D, hoy);
  let h = '<div class="kpis">'+
    kpi('Necesitan tu decisión', String(s.esperan), s.esperan ? 'abajo, con su botón' : 'nada pendiente', s.esperan ? 'warn' : 'go')+
    kpi('Hecho en 7 días', String(s.hecho7), 'decisiones del cerebro')+
    kpi('Cómo le van saliendo', s.nota===null ? '—' : (s.nota>0?'+':'')+s.nota.toFixed(2), s.nota===null ? 'aún sin decisiones medidas' : s.evaluadas+' medidas este mes · escala −2 a +2')+
    kpi('Lecciones aprendidas', String(s.aprendizajes), 'de tus datos, vigentes')+
  '</div>';

  h += '<div class="panel"><h2>Necesita tu decisión</h2>'+
    '<p class="desc">Solo lo imprescindible: comprar stock, destruir inventario, cerrar un producto, vender en otro país o cambiar los límites. Todo lo demás lo decide el cerebro.</p>';
  if(!(D.esperan||[]).length) h += '<p>Nada pendiente.</p>';
  (D.esperan||[]).forEach(r=>{
    if(r.modulo==='cerebro_salud'){   // alerta del semáforo: no se aprueba ni se rechaza, se cierra sola al volver el verde
      h += '<div class="panel" style="border-left:4px solid var(--stop);margin:10px 0"><p><strong>'+cerebroTexto(r)+'</strong></p>'+
        '<p class="hint">Se cierra sola cuando el semáforo deja el rojo.</p></div>';
      return;
    }
    h += '<div class="panel" style="border-left:4px solid var(--caution);margin:10px 0">'+
      '<p><strong>'+cerebroTexto(r)+'</strong></p>'+
      (r.impacto_eur_mes!=null ? '<p class="desc">Efecto estimado: '+vivoEur(Number(r.impacto_eur_mes))+' al mes · confianza '+esc(r.confianza||'—')+'</p>' : '')+
      (r.plazo ? (function(){ const d = cerebroDiasHasta(r.plazo, hoy);
          return '<p class="desc"><strong>Plazo: '+esc(r.plazo)+'</strong>'+(d===null?'':d<0?' (vencido)':d===0?' (hoy)':' (quedan '+d+' días)')+
            (r.si_no_responde ? ' · Si no dices nada: '+esc(r.si_no_responde) : '')+'</p>'; })() : '')+
      (r.motivo ? '<details><summary>Por qué</summary><p class="desc">'+esc(r.motivo)+'</p></details>' : '')+
      '<div class="field"><label>Nota (opcional)</label><input type="text" id="cerebroNota'+r.id+'"></div>'+
      '<button class="btn primary" onclick="cerebroDecidir('+r.id+',\'aprobada\')">Aprobar</button> '+
      '<button class="btn" onclick="cerebroDecidir('+r.id+',\'rechazada\')">Rechazar</button></div>';
  });
  h += '</div>';


  /* Control: pausa y manos */
  const C = D.control || {}; const M = C.modo || {};
  h += '<div class="panel"><h2>Control del cerebro</h2>'+
    '<p class="desc">'+(C.pausa ? '<strong>Está en pausa</strong>: sigue leyendo datos e informando, pero no cambia nada.' : 'Trabajando, dentro de sus límites.')+'</p>'+
    (C.pausa ? '<button class="btn primary" onclick="cerebroPausa(false)">Reanudar</button>' : '<button class="btn" onclick="cerebroPausa(true)">Pausar el cerebro</button>')+
    '<div class="tbl-wrap" style="margin-top:10px"><table class="grid"><thead><tr><th>Mano</th><th>Ahora</th><th>Cambiar a</th><th></th></tr></thead><tbody>'+
    [['ppc','Anuncios'],['precios','Precios'],['inventario','Reposición']].map(([k,et])=>'<tr><td>'+et+'</td><td>'+esc(cerebroModoLlano(M[k]))+'</td><td>'+
      '<select id="cerebroModo_'+k+'">'+['apagado','sombra','informa','activo'].map(o=>'<option value="'+o+'"'+(M[k]===o?' selected':'')+'>'+esc(cerebroModoLlano(o))+'</option>').join('')+'</select> '+
      '<input type="text" id="cerebroConf_'+k+'" placeholder="escribe ACTIVAR para activar" style="width:14em"></td>'+
      '<td><button class="btn sm" onclick="cerebroModo(\''+k+'\')">Guardar</button></td></tr>').join('')+
    '</tbody></table></div>'+
    '<p class="hint">Los límites no dependen de esta pantalla: aunque una mano esté activa, el código no deja mover una puja más de un 20 %, ni tocar algo cambiado hace menos de 72 h, ni pasar el tope de gasto del mes.</p></div>';

  /* Dinero, mes a mes */
  const ca = D.cartera || {};
  h += '<div class="panel"><h2>¿Gana dinero la cuenta?</h2>'+
    '<p class="desc">Ventas sin IVA, menos lo que cobra Amazon, menos lo que te costó el producto, menos almacenaje y anuncios. Fórmula única, calculada por el código.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Mes</th><th class="r">Ventas sin IVA</th><th class="r">Productos</th><th class="r">Almacenaje y tarifas</th><th class="r">Anuncios</th><th class="r">Antes de fijos</th><th class="r">Fijos</th><th class="r">Beneficio</th></tr></thead><tbody>'+
    ((D.meses||[]).map(m=>'<tr><td>'+esc(String(m.mes).slice(0,7))+(m.completo?'':' <span class="hint">(hasta el día '+num(m.dias)+')</span>')+'</td><td class="r">'+vivoEur(Number(m.ventas_sin_iva))+
      '</td><td class="r">'+vivoEur(Number(m.contribucion_productos))+'</td><td class="r">'+vivoEur(Number(m.tarifas_cuenta))+'</td><td class="r">'+vivoEur(Number(m.publicidad))+
      '</td><td class="r"><strong>'+vivoEur(Number(m.antes_de_fijos))+'</strong></td><td class="r">'+vivoEur(-Number(m.fijos))+'</td><td class="r"><strong>'+vivoEur(Number(m.beneficio))+'</strong></td></tr>').join('') || '<tr><td colspan="8">Sin datos.</td></tr>')+
    '</tbody></table></div>'+
    (ca.objetivo_mes!=null ? '<p class="desc">Objetivo: '+vivoEur(Number(ca.objetivo_mes))+' de beneficio al mes. Media de los 3 últimos meses completos: '+vivoEur(Number(ca.beneficio_medio))+
      ' (fijos de '+vivoEur(Number(ca.fijos_mes_siguiente))+(ca.fijos_estimados?', estimados':'')+'). <strong>Faltan '+vivoEur(Number(ca.brecha))+' al mes.</strong></p>' : '')+
    '</div>';

  /* Productos */
  h += '<div class="panel"><h2>Tus productos, uno a uno</h2>'+
    '<p class="desc">Últimos 60 días. «Gana tras anuncios» es lo que queda de cada venta sin IVA después de Amazon, el coste y los anuncios. Mientras no haya 60 días de anuncios por producto, se reparten por ventas (estimado).</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Producto</th><th class="r">Uds</th><th class="r">Ventas sin IVA</th><th class="r">Gana por unidad</th><th class="r">Gana tras anuncios</th><th class="r">Stock</th><th>Qué hacer</th></tr></thead><tbody>'+
    ((D.productos||[]).map(k=>'<tr><td>'+esc(k.sku)+'</td><td class="r">'+num(k.unidades)+'</td><td class="r">'+vivoEur(Number(k.ventas_sin_iva))+
      '</td><td class="r">'+(k.contribucion_ud==null?'—':vivoEur(Number(k.contribucion_ud)))+'</td><td class="r">'+(k.neto_pct==null?'—':(Number(k.neto_pct)*100).toFixed(1)+' %')+
      '</td><td class="r">'+(k.stock==null?'—':num(k.stock))+'</td><td>'+esc(cerebroClaseLlana(k.clase))+'<br><span class="hint">'+esc(k.motivo||'')+'</span></td></tr>').join('') || '<tr><td colspan="7">Sin datos.</td></tr>')+
    '</tbody></table></div></div>';

  /* Reposición */
  const repo = (D.reposicion||[]).filter(x=>x.decision!=='sin_ventas');
  const mandar = repo.filter(x=>Number(x.enviar)>0);
  h += '<div class="panel"><h2>Cuánto mandar a Amazon</h2>'+
    '<p class="desc">Para no quedarte corto ni pasarte: el cerebro mira lo que vende cada producto (más peso a los últimos 30 días), lo corrige por cómo fue esta época el año pasado y calcula lo que hay que mandar para tener unos 60 días de stock cuando llegue el envío. '+
    (mandar.length ? '<strong>Hoy toca mandar: '+mandar.map(x=>esc(x.sku)+' '+num(x.enviar)+' uds').join(', ')+'.</strong>' : 'Hoy no hace falta mandar nada.')+'</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Producto</th><th class="r">En Amazon</th><th class="r">En camino</th><th class="r">Vende al día</th><th class="r">Días que te dura</th><th class="r">Mandar</th><th>Explicación</th></tr></thead><tbody>'+
    (repo.map(x=>'<tr><td>'+esc(x.sku)+'</td><td class="r">'+num(x.stock)+'</td><td class="r">'+num(x.entrantes)+'</td><td class="r">'+Number(x.ritmo_dia).toFixed(2)+
      '</td><td class="r">'+(x.dias_cobertura==null?'—':num(x.dias_cobertura))+'</td><td class="r"><strong>'+(Number(x.enviar)>0?num(x.enviar):'—')+'</strong><br><span class="hint">'+esc(cerebroRepoLlana(x.decision))+
      '</span></td><td>'+esc(x.explicacion||'')+'</td></tr>').join('') || '<tr><td colspan="7">Sin datos de inventario.</td></tr>')+
    '</tbody></table></div></div>';

  /* Exportaciones de mercado */
  h += '<div class="panel"><h2>Subir datos de mercado</h2>'+
    '<p class="desc">Para que el cerebro de productos nuevos mida en vez de estimar. Sirve el CSV de Product Opportunity Explorer, Keepa, Helium 10 o Jungle Scout (máx. 3 MB; no se aceptan ficheros con datos de compradores).</p>'+
    '<details><summary>Cómo descargar la exportación de Product Opportunity Explorer</summary><ol class="desc">'+
      '<li>Entra en Seller Central España → menú <strong>Crecimiento</strong> → <strong>Product Opportunity Explorer</strong>.</li>'+
      '<li>Busca el nicho (por ejemplo «gamuza secado coche») y ábrelo.</li>'+
      '<li>En la pestaña <strong>Productos</strong> o <strong>Términos de búsqueda</strong>, pulsa <strong>Descargar</strong> (CSV).</li>'+
      '<li>Súbelo aquí eligiendo «Product Opportunity Explorer».</li></ol></details>'+
    '<div class="field"><label>Fuente</label><select id="cerebroFuente"><option value="poe">Product Opportunity Explorer</option><option value="keepa">Keepa</option><option value="helium10">Helium 10</option><option value="junglescout">Jungle Scout</option><option value="otra">Otra</option></select></div>'+
    '<div class="field"><label>Fichero</label><input type="file" id="cerebroFichero" accept=".csv,.txt,.tsv"></div>'+
    '<button class="btn" onclick="cerebroSubir()">Subir exportación</button>'+
    ((D.mercado||[]).length ? '<p class="hint">Ya subidas: '+(D.mercado||[]).slice(0,8).map(m=>esc(m.clave.replace(/^mercado\//,''))).join(' · ')+'</p>' : '')+
    '</div>';

  h += '<div class="panel"><h2>Lo que ha hecho el cerebro</h2>'+
    '<p class="desc">Cada decisión lleva qué se mide y cuándo se comprueba. Cuando llega la fecha, el cerebro mira si salió bien y, si salió mal, lo corrige solo.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Fecha</th><th>Quién</th><th>Producto</th><th>Qué ha hecho</th><th>Estado</th><th>Resultado</th></tr></thead><tbody>'+
    ((D.hecho||[]).length ? (D.hecho||[]).slice(0,60).map(r=>'<tr><td>'+esc(vivoFechaCorta(r.creada))+'</td><td>'+esc(cerebroQuienLlano(r.cerebro))+
      '</td><td>'+esc(r.sku||'cuenta')+'</td><td>'+cerebroTexto(r)+'</td><td>'+esc(cerebroEstadoLlano(r.estado))+
      '</td><td>'+esc(cerebroPuntuacionLlana(r.puntuacion))+(r.ventana_hasta && r.puntuacion==null ? '<br><span class="hint">se comprueba el '+esc(r.ventana_hasta)+'</span>' : '')+
      (r.resultado ? '<br><span class="hint">'+esc(r.resultado)+'</span>' : '')+'</td></tr>').join('')
     : '<tr><td colspan="6">El cerebro aún no ha registrado decisiones.</td></tr>')+
    '</tbody></table></div></div>';

  const j = D.jugadas || {};
  h += '<div class="panel"><h2>Lo que va aprendiendo</h2>'+
    '<p class="desc">De tus datos, y de fuentes fiables de internet probadas en tu cuenta antes de convertirse en regla. '+
    'Jugadas de fuera: '+(j.validada||0)+' confirmadas en tu cuenta, '+(j.refutada||0)+' que aquí no funcionan, '+(j.en_prueba||0)+' en prueba y '+(j.sin_probar||0)+' sin probar.</p>'+
    '<div class="tbl-wrap"><table class="grid"><thead><tr><th>Lección</th><th>Área</th><th>A qué aplica</th><th class="r">Veces confirmada</th></tr></thead><tbody>'+
    ((D.aprendizajes||[]).length ? (D.aprendizajes||[]).map(a=>'<tr><td>'+esc(a.aprendizaje)+'<br><span class="hint">'+esc(a.evidencia||'')+'</span></td><td>'+esc(a.area)+
      '</td><td>'+esc(a.aplica_a||'')+'</td><td class="r">'+num(a.veces_confirmado||1)+'</td></tr>').join('')
     : '<tr><td colspan="4">Sin lecciones todavía.</td></tr>')+
    '</tbody></table></div></div>';
  return h;
}

function renderCerebro(){
  const el = document.getElementById('cerebroCuerpo'); if(!el) return;
  let h = '';
  if(CEREBRO.error) h += '<div class="panel" style="border-left:4px solid var(--stop)"><strong>'+esc(CEREBRO.error)+'</strong></div>';
  if(CEREBRO.aviso) h += '<div class="panel"><strong>'+esc(CEREBRO.aviso)+'</strong></div>';
  if(!vivoSesion()){
    h += '<div class="panel"><p>Para ver el cerebro, entra primero con tu sesión en <a href="#" onclick="go(\'vivo\');return false">En vivo</a>.</p></div>';
    el.innerHTML = h; return;
  }
  h += '<div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">'+
    '<span>Leído '+(CEREBRO.cargado ? 'a las '+esc(vivoFechaCorta(CEREBRO.cargado)) : '—')+(CEREBRO.cargando?' · leyendo…':'')+'</span>'+
    '<button class="btn sm" onclick="CEREBRO.cargado=null;cerebroCargar()">Actualizar</button></div>';
  if(CEREBRO.datos || CEREBRO.cargado) h += cerebroSemaforoHtml(CEREBRO.salud);
  if(CEREBRO.datos) h += cerebroHtml(CEREBRO.datos, new Date());
  el.innerHTML = h;
  const viejo = !CEREBRO.cargado || (Date.now()-CEREBRO.cargado.getTime() > 10*60*1000);
  if(viejo && !CEREBRO.cargando && !CEREBRO.error){
    const vista = document.getElementById('view-cerebro');
    if(vista && vista.classList.contains('active')) cerebroCargar();
  }
}

registrarVista({
  id:'cerebro', etiqueta:'Cerebro', icono:'◆', grupo:'Visión general', crumb:'Visión general',
  render:renderCerebro,
  html:
    '<div class="panel"><div class="panel-head"><div>'+
      '<h2>Cerebro · quién gestiona tu cuenta</h2>'+
      '<p class="desc" style="margin:0">Lo que el cerebro ha hecho, cómo le ha salido, qué aprende y lo poco que necesita de ti. '+
      'Manual completo: CEREBRO-SELLER.md, en el proyecto.</p>'+
    '</div></div></div>'+
    '<div id="cerebroCuerpo"></div>'
});
