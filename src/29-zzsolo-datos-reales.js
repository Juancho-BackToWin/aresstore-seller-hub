/* ═══════════════════════════════════════════════════════════════════════════
   SOLO DATOS REALES · 21-dic-2026

   Decisión de Juancho (21-dic, 18:24): «si los datos que sacan ya están en la
   app principal, elimínalas; quiero que funcione todo bien; si en un enlace
   accedo a todo, no quiero más».

   Qué había: 17 pantallas. Solo «En vivo» y «Cerebro» leen los datos reales de
   Amazon (Supabase gestion-arestora). Las otras 15 calculan con ficheros que se
   cargaban a mano en cada navegador. En el Chrome de la oficina, el Panel decía
   «Ventas 30 d: 0 €» y «Beneficio neto −772 €» el mismo día en que se vendieron
   más de 1.100 € sin IVA en diciembre: un número creíble y falso.

   Qué hace este módulo en la app publicada:
   · quita del menú todas las pantallas salvo «En vivo» y «Cerebro», y los
     títulos de grupo que se quedan vacíos;
   · entra directo a «En vivo» (sin la portada de apps, que también pintaba
     cifras de los ficheros locales) y cualquier enlace viejo
     #gestion/<pantalla retirada> acaba en «En vivo»;
   · «‹ Todas las apps» vuelve al Arestora Hub.

   Qué NO hace: no borra el código de esas pantallas. Sus 40 pruebas siguen
   corriendo en local (file://), donde el módulo no actúa, hasta que se borren
   en una pasada aparte. En la app publicada no se pueden abrir.
   ═══════════════════════════════════════════════════════════════════════════ */

const SOLO_REALES = {
  vistas: ['vivo', 'cerebro'],
  inicio: 'vivo',
  hub: 'https://arestora-hub.vercel.app/hub.html'
};

/* ¿Actúa aquí? Solo en la app servida por http(s). En file:// (las pruebas de
   las pantallas antiguas) no hace nada. */
function soloRealesActivo(loc){
  loc = loc || location;
  return loc.protocol === 'https:' || loc.protocol === 'http:';
}

/* Quita del documento lo retirado. Función pura sobre el DOM que recibe, para
   poder probarla sin servidor. Devuelve lo que ha quitado. */
function soloRealesAplicar(doc){
  const quitadas = [];
  doc.querySelectorAll('.nav-item[data-view]').forEach(b => {
    if (SOLO_REALES.vistas.indexOf(b.dataset.view) < 0) { quitadas.push(b.dataset.view); b.remove(); }
  });
  /* Las secciones se quedan en el documento, inactivas: el código antiguo las
     lee al arrancar y borrarlas lo rompería. Sin botón y sin ruta no se ven. */
  doc.querySelectorAll('.nav-label').forEach(l => {
    let n = l.nextElementSibling, tiene = false;
    while (n && !n.classList.contains('nav-label')) { if (n.matches && n.matches('.nav-item[data-view]')) tiene = true; n = n.nextElementSibling; }
    if (!tiene) l.remove();
  });
  /* Lo de la barra de arriba (filtro de mercado, «Copia», «Restaurar») y el pie
     «Tus datos, en tu equipo» eran de las pantallas con ficheros locales. */
  const acc = doc.querySelector('.topbar .actions'); if (acc) acc.style.display = 'none';
  const pie = doc.getElementById('verFoot');
  if (pie) pie.textContent = pie.textContent.replace(/\s*·\s*Tus datos, en tu equipo/, ' · datos reales de Amazon');
  const back = doc.querySelector('.backhub');
  if (back) {
    back.removeAttribute('onclick');
    back.textContent = '‹ Arestora Hub';
    back.addEventListener('click', () => { location.href = SOLO_REALES.hub; });
  }
  return quitadas;
}

/* Qué pantalla abrir para una dirección #gestion/<x>. */
function soloRealesDestino(hash){
  const m = /^#gestion(?:\/([a-z]+))?$/.exec(hash || '');
  const v = m && m[1];
  return SOLO_REALES.vistas.indexOf(v) >= 0 ? v : SOLO_REALES.inicio;
}

if (soloRealesActivo()) {
  soloRealesAplicar(document);
  document.addEventListener('DOMContentLoaded', () => {
    const v = soloRealesDestino(location.hash);
    if (vivoEntrarSolo(v)) return;   // sin sesión: al Arestora Hub, que vuelve con ella
    try { if (typeof openApp === 'function') openApp(); } catch (e) {}
    try { history.replaceState(null, '', '#gestion/' + v); } catch (e) {}
    try { go(v); } catch (e) {}
  });
}
