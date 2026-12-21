/* ═══════════════════════════════════════════════════════════════════════════
   PANEL CON DATOS REALES (21-dic-2026)

   POR QUÉ. Juancho, 21-dic: «entro en mi panel y aparece esto [0 €, supuestos
   genéricos, EPR pendiente en DE/FR/IT]. Esto no me da fiabilidad de los
   datos… lo que quiero es que todo esté conectado y con datos reales
   coordinados; tienen que coincidir los datos en todas».
   El Panel calculaba con los informes importados A MANO en cada navegador
   (localStorage). En un navegador sin importaciones enseñaba 0 € y los avisos
   de la configuración de serie: el número creíble y falso que prohíbe METODO,
   en la primera pantalla.

   QUÉ HACE AHORA. Tres modos (panelModo):
   · 'vivo'       · hay sesión → el Panel lee amz_panel_cerebro y amz_panel_salud,
                    LAS MISMAS llamadas y el MISMO objeto (CEREBRO.datos) que la
                    vista Cerebro. Las cifras coinciden por construcción. El
                    Panel antiguo se oculta entero.
   · 'manual'     · sin sesión pero con informes importados en este navegador →
                    Panel antiguo, con un aviso arriba de que son cifras de
                    ficheros, no del servidor.
   · 'sin_sesion' · ni sesión ni ficheros → NINGUNA cifra: solo cómo entrar.
                    Antes aquí salían 0 € y supuestos genéricos.

   QUÉ NO HACE. No calcula: pinta lo que devuelven las funciones del servidor.
   ═══════════════════════════════════════════════════════════════════════════ */

function panelModo(){
  if(typeof vivoSesion==='function' && vivoSesion()) return 'vivo';
  const F = (typeof freshness==='function') ? freshness() : [];
  return F.length ? 'manual' : 'sin_sesion';
}
function panelMesNombre(mes){
  const [y,m] = String(mes||'').slice(0,7).split('-').map(Number);
  if(!y || !m) return '—';
  return ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][m-1]+' '+y;
}
/* Lo que pide atención, sacado de los mismos datos que la vista Cerebro. Pura. */
function panelAtencion(D, S){
  const A = [];
  (S && S.senales || []).filter(x=>x.color==='rojo' || x.color==='amarillo').forEach(x=>
    A.push({nivel: x.color==='rojo' ? 'stop' : 'warn', t:'Cerebro · '+x.nombre, s:x.texto, ir:'cerebro'}));
  (D.esperan||[]).forEach(r=>
    A.push({nivel: r.modulo==='cerebro_salud' ? 'stop' : 'warn', t: r.explicacion || r.accion || '—',
            s: r.plazo ? 'Plazo: '+r.plazo+(r.si_no_responde ? ' · si no dices nada: '+r.si_no_responde : '') : 'Necesita tu decisión', ir:'cerebro'}));
  (D.reposicion||[]).filter(x=>Number(x.enviar)>0).forEach(x=>
    A.push({nivel: x.decision==='urgente' ? 'stop' : 'warn', t:'Manda '+num(x.enviar)+' uds de '+x.sku+' a Amazon',
            s: x.explicacion || ('Te quedan '+num(x.dias_cobertura)+' días de stock.'), ir:'cerebro'}));
  return A;
}
function panelVivoHtml(D, S, hoy){
  const meses = (D.meses||[]).slice();
  const cur = meses[0] || null;
  const prev = meses.find(m=>m.completo) || null;
  const ca = D.cartera || {};
  const esperan = (D.esperan||[]).length;
  let h = cerebroSemaforoHtml(S);
  h += '<div class="kpis" id="panelVivoKpis">'+
    (cur ? kpi('Ventas sin IVA · '+panelMesNombre(cur.mes), vivoEur(Number(cur.ventas_sin_iva)),
          (cur.completo ? 'mes completo' : 'hasta el día '+num(cur.dias))+(prev && prev!==cur ? ' · '+panelMesNombre(prev.mes)+': '+vivoEur(Number(prev.ventas_sin_iva)) : ''), 'accent') : '')+
    (cur ? kpi('Antes de fijos · '+panelMesNombre(cur.mes), vivoEur(Number(cur.antes_de_fijos)),
          'tras Amazon, producto, almacenaje y anuncios', Number(cur.antes_de_fijos)>0 ? 'pos' : 'neg') : '')+
    (prev ? kpi('Beneficio · '+panelMesNombre(prev.mes), vivoEur(Number(prev.beneficio)),
          'con fijos de '+vivoEur(Number(prev.fijos)), Number(prev.beneficio)>0 ? 'pos' : 'neg') : '')+
    (ca.objetivo_mes!=null ? kpi('Objetivo '+vivoEur(Number(ca.objetivo_mes))+'/mes', 'Faltan '+vivoEur(Number(ca.brecha)),
          'media de 3 meses: '+vivoEur(Number(ca.beneficio_medio)), Number(ca.brecha)>0 ? 'warn' : 'pos') : '')+
    kpi('Necesitan tu decisión', String(esperan), esperan ? 'en la vista Cerebro' : 'nada pendiente', esperan ? 'warn' : 'go')+
  '</div>';

  const A = panelAtencion(D, S);
  h += '<div class="panel"><h2>Qué requiere tu atención</h2>'+
    '<p class="desc">Sale de los mismos datos que la vista Cerebro.</p>'+
    (A.length ? A.map(a=>'<div class="note-box '+(a.nivel==='stop'?'stop':'warn')+'" style="margin:8px 0"><strong>'+esc(a.t)+'</strong><br>'+
        esc(a.s||'')+' <button class="btn sm" style="margin-left:6px" onclick="go(\''+a.ir+'\')">Ver</button></div>').join('')
      : '<p>Nada pendiente.</p>')+'</div>';

  h += '<div class="panel"><h2>Dinero, mes a mes</h2>'+
    '<p class="desc">Ventas sin IVA menos Amazon, producto, almacenaje y anuncios; después, los fijos. Misma fórmula y mismas cifras que en Cerebro.</p>'+
    '<div class="tbl-wrap"><table class="grid" id="panelVivoMeses"><thead><tr><th>Mes</th><th class="r">Ventas sin IVA</th><th class="r">Anuncios</th><th class="r">Antes de fijos</th><th class="r">Beneficio</th></tr></thead><tbody>'+
    (meses.slice(0,4).map(m=>'<tr><td>'+esc(panelMesNombre(m.mes))+(m.completo?'':' <span class="hint">(hasta el día '+num(m.dias)+')</span>')+
      '</td><td class="r">'+vivoEur(Number(m.ventas_sin_iva))+'</td><td class="r">'+vivoEur(Number(m.publicidad))+
      '</td><td class="r">'+vivoEur(Number(m.antes_de_fijos))+'</td><td class="r"><strong>'+vivoEur(Number(m.beneficio))+'</strong></td></tr>').join('')
     || '<tr><td colspan="5">Sin datos.</td></tr>')+
    '</tbody></table></div></div>';

  h += '<p class="hint">Datos del servidor, los mismos que descarga Amazon cada mañana'+
    (CEREBRO.cargado ? ' · leídos a las '+esc(vivoFechaCorta(CEREBRO.cargado)) : '')+'. '+
    '<button class="btn sm" onclick="CEREBRO.cargado=null;cerebroCargar()">Actualizar</button></p>';
  return h;
}
function panelVivoRender(){
  const caja = document.getElementById('panelVivo'); if(!caja) return false;
  const vista = caja.parentNode;
  const antiguos = [document.getElementById('panelFresh'), document.getElementById('panelKpis'), vista.querySelector('.grid-2-1')];
  const modo = panelModo();
  caja.style.display = 'block';
  if(modo==='manual'){
    antiguos.forEach(e=>{ if(e) e.style.display=''; });
    caja.innerHTML = '<div class="note-box warn" style="margin-top:0"><strong>Modo manual: cifras de los informes importados en este navegador, no de tu cuenta en vivo.</strong> '+
      'Para ver tus datos reales, entra con tu sesión. <button class="btn sm primary" style="margin-left:8px" onclick="go(\'vivo\')">Entrar</button></div>';
    return false;   // el Panel antiguo sigue pintándose debajo
  }
  antiguos.forEach(e=>{ if(e) e.style.display='none'; });
  if(modo==='sin_sesion'){
    caja.innerHTML = '<div class="panel"><h2>Entra para ver tu negocio</h2>'+
      '<p class="desc">El Panel enseña tus datos reales de Amazon, los mismos que usa el cerebro. Sin sesión no enseña ninguna cifra: una cifra inventada es peor que ninguna.</p>'+
      '<button class="btn primary" onclick="go(\'vivo\')">Entrar con mi correo</button></div>';
    return true;
  }
  const viejo = !CEREBRO.cargado || (Date.now()-CEREBRO.cargado.getTime() > 10*60*1000);
  if(viejo && !CEREBRO.cargando && !CEREBRO.error){
    const v = document.getElementById('view-panel');
    if(v && v.classList.contains('active')) setTimeout(cerebroCargar, 0);
  }
  if(CEREBRO.error) caja.innerHTML = '<div class="panel" style="border-left:4px solid var(--stop)"><strong>'+esc(CEREBRO.error)+'</strong></div>';
  else if(!CEREBRO.datos) caja.innerHTML = '<div class="panel"><p>Leyendo tus datos…</p></div>';
  else caja.innerHTML = panelVivoHtml(CEREBRO.datos, CEREBRO.salud, new Date());
  return true;
}
