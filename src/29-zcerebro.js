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

   QUÉ NO HACE.
   · No calcula nada: enseña lo que el cerebro ha medido y escrito. Si una fila
     no trae explicación llana, enseña la acción técnica tal cual y lo dice.
   · Solo deja decidir lo que el cerebro marca como «necesita tu OK»
     (requiere_ok): comprar stock, destruir inventario, cerrar un ASIN, vender en
     otro país o cambiar límites. Lo demás ya está decidido por el cerebro.
   ═══════════════════════════════════════════════════════════════════════════ */

const CEREBRO = { datos:null, cargado:null, cargando:false, error:'', aviso:'' };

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
    CEREBRO.datos = await vivoRpc('amz_panel_cerebro', {}, token);
    CEREBRO.cargado = new Date();
  }catch(e){
    CEREBRO.error = e.permiso ? 'Tu sesión no tiene permiso o ha caducado. Entra de nuevo en «En vivo».' : 'No se ha podido leer el cerebro: '+e.message;
  }
  CEREBRO.cargando = false; renderCerebro();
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
    h += '<div class="panel" style="border-left:4px solid var(--warn);margin:10px 0">'+
      '<p><strong>'+cerebroTexto(r)+'</strong></p>'+
      (r.impacto_eur_mes!=null ? '<p class="desc">Efecto estimado: '+vivoEur(Number(r.impacto_eur_mes))+' al mes · confianza '+esc(r.confianza||'—')+'</p>' : '')+
      (r.motivo ? '<details><summary>Por qué</summary><p class="desc">'+esc(r.motivo)+'</p></details>' : '')+
      '<div class="field"><label>Nota (opcional)</label><input type="text" id="cerebroNota'+r.id+'"></div>'+
      '<button class="btn primary" onclick="cerebroDecidir('+r.id+',\'aprobada\')">Aprobar</button> '+
      '<button class="btn" onclick="cerebroDecidir('+r.id+',\'rechazada\')">Rechazar</button></div>';
  });
  h += '</div>';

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
