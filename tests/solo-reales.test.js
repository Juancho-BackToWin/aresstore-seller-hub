/* =========================================================================
   Solo datos reales · src/29-zzsolo-datos-reales.js

   Decisión de Juancho del 21-dic: en la app publicada solo quedan «En vivo» y
   «Cerebro», las dos pantallas que leen los datos reales de Amazon. Esta suite
   sirve la app por HTTP (como en Vercel) y comprueba, a mano:

   S1 · El menú tiene exactamente 2 botones: vivo y cerebro.
   S2 · De los 6 títulos de grupo, queda 1 («Visión general»): los otros 5 se
        quedan sin botones y se quitan.
   S3 · Sin dirección (la app instalada abre «./») entra en «En vivo», sin la
        portada de apps, que pintaba cifras de ficheros locales.
   S4 · #gestion/panel (enlace viejo del Arestora Hub) → «En vivo».
   S5 · #gestion/rentabilidad → «En vivo».
   S6 · #gestion/cerebro → «Cerebro».
   S7 · El botón de vuelta dice «‹ Arestora Hub».
   S8 · Sin errores de página en ninguno de los cuatro arranques.
   S10 · Ni filtro de mercado, ni «Copia», ni «Restaurar» (eran de los ficheros
         locales), y el pie ya no dice «Tus datos, en tu equipo».
   S9 · En file:// (las pruebas de las pantallas antiguas) el módulo no actúa:
        el menú conserva el Panel.
   ========================================================================= */
const {chromium}=require('playwright');
const http=require('http'), fs=require('fs'), path=require('path');
const ROOT=path.resolve(__dirname,'..');

function serve(){
  return new Promise(res=>{
    const s=http.createServer((req,rq)=>{
      let f=decodeURIComponent(req.url.split('?')[0]); if(f==='/') f='/index.html';
      const full=path.join(ROOT,f);
      if(!full.startsWith(ROOT)||!fs.existsSync(full)||fs.statSync(full).isDirectory()){ rq.writeHead(404); return rq.end('no'); }
      rq.writeHead(200,{'Content-Type':full.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream','Cache-Control':'no-store'});
      fs.createReadStream(full).pipe(rq);
    });
    s.listen(0,'127.0.0.1',()=>res({srv:s, base:'http://127.0.0.1:'+s.address().port+'/'}));
  });
}

let fails=0;
const ck=(l,c,e)=>{ if(!c) fails++; console.log('  '+(c?'OK   ':'FALLO')+' '+l+(e!==undefined?'  → '+e:'')); };

(async()=>{
  const {srv, base}=await serve();
  const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium'});
  const errs=[];
  async function abrir(url){
    const ctx=await b.newContext({serviceWorkers:'block'});
    // Con sesión del Hub guardada: sin ella la app se va al Hub (S11).
    await ctx.addInitScript(()=>localStorage.setItem('aresstore_hub_sesion', JSON.stringify({access_token:'t',refresh_token:'r',expires_at:4e9})));
    const p=await ctx.newPage();
    p.on('pageerror',e=>errs.push(url+' · '+e.message));
    await p.route(/^(?!http:\/\/127\.0\.0\.1).*/, r=>r.abort());   // nada externo (Supabase, fuentes)
    await p.goto(url); await p.waitForTimeout(600);
    const r=await p.evaluate(()=>({
      nav:[...document.querySelectorAll('.nav-item[data-view]')].map(x=>x.dataset.view),
      labels:[...document.querySelectorAll('.nav-label')].map(x=>x.textContent.trim()),
      activa:(document.querySelector('.view.active')||{}).id||'',
      appVisible:getComputedStyle(document.getElementById('shellApp')).display!=='none',
      back:(document.querySelector('.backhub')||{}).textContent||'',
      acciones:getComputedStyle(document.querySelector('.topbar .actions')).display,
      pie:(document.getElementById('verFoot')||{}).textContent||'',
      hash:location.hash
    }));
    await ctx.close(); return r;
  }

  console.log('S1-S3 · sin dirección');
  const a=await abrir(base);
  ck('S1 menú = vivo, cerebro', JSON.stringify(a.nav)==='["vivo","cerebro"]', JSON.stringify(a.nav));
  ck('S2 un solo título de grupo', a.labels.length===1, JSON.stringify(a.labels));
  ck('S3 entra en En vivo, sin portada', a.appVisible && a.activa==='view-vivo', a.activa+' '+a.hash);
  ck('S7 vuelta al Arestora Hub', a.back.trim()==='‹ Arestora Hub', a.back);
  ck('S10 sin barra de ficheros locales y pie de datos reales', a.acciones==='none' && /datos reales de Amazon/.test(a.pie) && !/en tu equipo/.test(a.pie), a.acciones+' · '+a.pie);

  console.log('S4-S6 · enlaces');
  const p1=await abrir(base+'#gestion/panel');
  ck('S4 #gestion/panel → En vivo', p1.activa==='view-vivo' && p1.hash==='#gestion/vivo', p1.activa+' '+p1.hash);
  const p2=await abrir(base+'#gestion/rentabilidad');
  ck('S5 #gestion/rentabilidad → En vivo', p2.activa==='view-vivo', p2.activa);
  const p3=await abrir(base+'#gestion/cerebro');
  ck('S6 #gestion/cerebro → Cerebro', p3.activa==='view-cerebro' && p3.hash==='#gestion/cerebro', p3.activa+' '+p3.hash);

  console.log('S11 · sin sesión va sola al Arestora Hub y no da vueltas');
  { const c=await b.newContext({serviceWorkers:'block'}); const q=await c.newPage(); let idas=[];
    await q.route(/^(?!http:\/\/127\.0\.0\.1).*/, r=>{ const u=r.request().url();
      if(u.startsWith('https://arestora-hub.vercel.app/entrar-seller.html')){ idas.push(u); return r.fulfill({status:200,contentType:'text/html',body:'hub'}); } return r.abort(); });
    await q.goto(base+'#gestion/cerebro').catch(()=>{}); await q.waitForTimeout(600);
    ck('S11 va al Hub y recuerda la pantalla', idas.length===1 && idas[0].endsWith('?v=cerebro'), idas.join(' '));
    await q.goto(base+'#gestion/vivo'); await q.waitForTimeout(600);
    ck('S11 segundo intento seguido: enseña «Entrar», no rebota', idas.length===1 && /Entrar/.test(await q.textContent('#vivoCuerpo')), idas.length);
    await c.close(); }

  ck('S8 sin errores de página', errs.length===0, errs.join(' | '));

  console.log('S9 · file://');
  const ctx=await b.newContext(); const p=await ctx.newPage();
  await p.goto('file://'+path.join(ROOT,'index.html')); await p.waitForTimeout(400);
  const nf=await p.evaluate(()=>[...document.querySelectorAll('.nav-item[data-view]')].map(x=>x.dataset.view));
  ck('S9 en file:// no actúa (sigue el Panel)', nf.indexOf('panel')>=0 && nf.length>2, nf.length+' botones');
  await ctx.close();

  await b.close(); srv.close();
  console.log(fails? '\n'+fails+' FALLO(S)':'\nTodo en verde');
  process.exit(fails?1:0);
})();
