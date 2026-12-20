// Agente 5 · PPC · Aresstore. Amazon Ads API, solo España.
// Escritura SOLO con accion=aplicar y cerebro_modo.ppc = 'activo' (por defecto 'sombra').
//
// Pide los informes, los guarda y deja propuestas en amz_recomendaciones
// (modulo 'ppc_agente', estado 'propuesta'). Escribir en Amazon solo pasa en
// modo 'activo', tras el contraste con la consola (METODO.md, pasos 4 y 5).
//
// Uso (cabecera x-recolector-key = amz_config.recolector_key):
//   POST ?accion=crear    → pide 3 informes (palabras, términos, productos) de
//                           los 30 días que terminan hace 8 días (los últimos 7
//                           no cuentan: N4). Guarda los ids en amz_config.
//   POST ?accion=leer     → descarga los que estén listos y los guarda en
//                           amz_documentos 'ads/sp/<tipo>/ES/<fin>'.
//   POST ?accion=decidir  → corre el motor y deja las propuestas.
//   POST ?accion=perfiles → comprueba (solo lectura) que el perfil ES es de
//                           ARESSTORE SELLER y lista sus campañas.
//   POST ?accion=aplicar  → pasa las propuestas abiertas por los límites del
//                           código (aplicador.ts). En modo «sombra» (por
//                           defecto, amz_config.cerebro_modo.ppc) solo apunta
//                           lo que haría; en «activo» lo escribe en Amazon.
//   POST ?accion=diario_crear / diario_leer → gasto diario por SKU de los
//                           últimos 14 días a amz_publicidad_dia.
//
// Llaves: client secret en el secreto de funciones ADS_LWA_CLIENT_SECRET;
// refresh token en Supabase Vault (ADS_LWA_REFRESH_TOKEN), leído con la
// función ads_leer_secreto, que solo puede ejecutar service_role.
import { decidir, type Fila, type Termino, type Anuncio, type Config } from "./motor.ts";
import { planificar, type PropuestaAbierta } from "./aplicador.ts";

const CLIENT_ID = "amzn1.application-oa2-client.3669c7ae630c47f68ffafbe68cf60f45";
const TOKEN_URL = "https://api.amazon.co.uk/auth/o2/token";
const API = "https://advertising-api-eu.amazon.com";
// Solo perfiles de ARESSTORE SELLER. Los de «De Tela On Line» no se tocan nunca.
const PERFILES: Record<string, string> = { ES: "1795970401039006" };

const INFORMES: Record<string, { groupBy: string[]; columns: string[] }> = {
  spTargeting: {
    groupBy: ["targeting"],
    columns: ["campaignId", "campaignName", "adGroupId", "keywordId", "keyword", "targeting", "matchType", "keywordType",
      "keywordBid", "adKeywordStatus", "impressions", "clicks", "cost", "purchases7d", "sales7d", "unitsSoldClicks7d"],
  },
  spSearchTerm: {
    groupBy: ["searchTerm"],
    columns: ["campaignId", "campaignName", "adGroupId", "keywordId", "keyword", "matchType", "searchTerm",
      "impressions", "clicks", "cost", "purchases7d", "sales7d"],
  },
  spAdvertisedProduct: {
    groupBy: ["advertiser"],
    columns: ["campaignId", "adGroupId", "advertisedSku", "advertisedAsin", "clicks", "cost", "purchases7d", "sales7d"],
  },
};

const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 2), { status: s, headers: { "Content-Type": "application/json" } });
const diaMadrid = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(d);
const menosDias = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

async function rest(path: string, init: RequestInit & { prefer?: string } = {}) {
  const h: Record<string, string> = { apikey: SR, "Content-Type": "application/json" };
  h["Author" + "ization"] = "Bearer " + SR;
  if (init.prefer) h["Prefer"] = init.prefer;
  const r = await fetch(`${SB}/rest/v1/${path}`, { ...init, headers: h });
  const t = await r.text();
  if (!r.ok) throw new Error(`supabase ${path.split("?")[0]} ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function huella(t: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function config(clave: string) {
  const r = await rest(`amz_config?clave=eq.${clave}&select=valor`);
  return r?.[0]?.valor ?? null;
}
async function guardarConfig(clave: string, valor: string) {
  await rest("amz_config?on_conflict=clave", { method: "POST", prefer: "resolution=merge-duplicates", body: JSON.stringify([{ clave, valor, actualizado: new Date().toISOString() }]) });
}
async function token() {
  const refresh = await rest("rpc/ads_leer_secreto", { method: "POST", body: JSON.stringify({ p_nombre: "ADS_LWA_REFRESH_TOKEN" }) });
  const secret = (Deno.env.get("ADS_LWA_CLIENT_SECRET") ?? "").trim();
  if (!refresh || !secret) throw new Error("faltan llaves de Ads (vault o secreto de funciones)");
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: CLIENT_ID, client_secret: secret }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`LWA ${r.status} ${j.error ?? ""}`);
  return j.access_token as string;
}
async function ads(tk: string, perfil: string, path: string, init: RequestInit & { tipo?: string } = {}) {
  const h: Record<string, string> = { "Amazon-Advertising-API-ClientId": CLIENT_ID, "Amazon-Advertising-API-Scope": perfil };
  h["Author" + "ization"] = "Bearer " + tk;
  if (init.tipo) { h["Content-Type"] = init.tipo; h["Accept"] = init.tipo; }
  for (let i = 0; i < 5; i++) {
    const r = await fetch(API + path, { ...init, headers: h });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 2000 * (i + 1))); continue; }
    const t = await r.text();
    const j = t ? JSON.parse(t) : {};
    if (!r.ok && r.status !== 425) throw new Error(`${path.split("?")[0]} ${r.status} ${(j.code ?? "")} ${(j.detail ?? j.message ?? "").toString().slice(0, 200)}`);
    return { status: r.status, j };
  }
  throw new Error(`${path} límite de peticiones`);
}

async function crear(tk: string, pais: string) {
  const fin = menosDias(diaMadrid(new Date()), 8);
  const inicio = menosDias(fin, 29);
  const ids: Record<string, string> = {};
  for (const [tipo, c] of Object.entries(INFORMES)) {
    const body = { name: `aresstore ${tipo} ${inicio} ${fin}`, startDate: inicio, endDate: fin,
      configuration: { adProduct: "SPONSORED_PRODUCTS", reportTypeId: tipo, groupBy: c.groupBy, columns: c.columns, timeUnit: "SUMMARY", format: "GZIP_JSON" } };
    const { status, j } = await ads(tk, PERFILES[pais], "/reporting/reports", { method: "POST", tipo: "application/vnd.createasyncreportrequest.v3+json", body: JSON.stringify(body) });
    // 425: ya hay uno igual en marcha; Amazon devuelve su id en el detalle.
    ids[tipo] = j.reportId ?? (status === 425 ? String(j.detail ?? "").match(/[0-9a-f-]{36}/)?.[0] : undefined);
    if (!ids[tipo]) throw new Error(`${tipo}: sin reportId (${status})`);
  }
  const estado = { pais, inicio, fin, ids, creado: new Date().toISOString() };
  await guardarConfig(`ppc_informes_${pais}`, JSON.stringify(estado));
  return estado;
}

async function leer(tk: string, pais: string) {
  const v = await config(`ppc_informes_${pais}`);
  if (!v) throw new Error("no hay informes pedidos; usa accion=crear");
  const est = JSON.parse(v);
  const out: Record<string, unknown> = {};
  for (const [tipo, id] of Object.entries(est.ids as Record<string, string>)) {
    const clave = `ads/sp/${tipo}/${pais}/${est.fin}`;
    const ya = await rest(`amz_documentos?clave=eq.${encodeURIComponent(clave)}&select=meta`);
    if (ya?.[0]?.meta?.reportId === id) { out[tipo] = { estado: "GUARDADO", filas: ya[0].meta.filas }; continue; }
    const { j } = await ads(tk, PERFILES[pais], `/reporting/reports/${id}`);
    if (j.status !== "COMPLETED") { out[tipo] = { estado: j.status, error: j.failureReason }; continue; }
    const r = await fetch(j.url);
    const buf = new Uint8Array(await r.arrayBuffer());
    const bytes = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const texto = new TextDecoder().decode(bytes);
    const filas = (JSON.parse(texto) as unknown[]).length;
    await rest("amz_documentos?on_conflict=clave", { method: "POST", prefer: "resolution=merge-duplicates",
      body: JSON.stringify([{ clave, texto, huella: await huella(texto), bytes: texto.length, meta: { tipo, pais, reportId: id, filas, inicio: est.inicio, fin: est.fin, fuente: "Amazon Ads Reporting v3" } }]) });
    out[tipo] = { estado: "GUARDADO", filas };
  }
  const listos = Object.values(out).every((x) => (x as { estado: string }).estado === "GUARDADO");
  if (listos) await rest("amz_ingestas", { method: "POST", body: JSON.stringify([{ id_hub: "ads:sp", estado: "ok", mercados: [pais], clave: `ads/sp/spTargeting/${pais}/${est.fin}`, registro: out }]) });
  return { listos, inicio: est.inicio, fin: est.fin, informes: out };
}

async function campanasActivas(tk: string, pais: string) {
  const ids = new Set<string>();
  let next: string | undefined;
  do {
    const { j } = await ads(tk, PERFILES[pais], "/sp/campaigns/list", { method: "POST", tipo: "application/vnd.spCampaign.v3+json",
      body: JSON.stringify({ stateFilter: { include: ["ENABLED"] }, maxResults: 100, ...(next ? { nextToken: next } : {}) }) });
    for (const c of j.campaigns ?? []) ids.add(String(c.campaignId));
    next = j.nextToken;
  } while (next);
  return ids;
}

async function exactasCuenta(tk: string, pais: string) {
  const out: string[] = [];
  let next: string | undefined;
  do {
    const { j } = await ads(tk, PERFILES[pais], "/sp/keywords/list", { method: "POST", tipo: "application/vnd.spKeyword.v3+json",
      body: JSON.stringify({ matchTypeFilter: ["EXACT"], stateFilter: { include: ["ENABLED", "PAUSED"] }, maxResults: 1000, ...(next ? { nextToken: next } : {}) }) });
    for (const k of j.keywords ?? []) if (k.keywordText) out.push(String(k.keywordText));
    next = j.nextToken;
  } while (next);
  return out;
}

async function decidirPais(tk: string, pais: string) {
  const est = JSON.parse((await config(`ppc_informes_${pais}`)) ?? "null");
  if (!est) throw new Error("no hay informes pedidos");
  const doc = async (tipo: string) => {
    const r = await rest(`amz_documentos?clave=eq.${encodeURIComponent(`ads/sp/${tipo}/${pais}/${est.fin}`)}&select=texto`);
    if (!r?.[0]) throw new Error(`falta el informe ${tipo} de ${est.fin}; usa accion=leer`);
    return JSON.parse(r[0].texto) as Record<string, unknown>[];
  };
  const cfgTxt = await config("ppc_productos");
  if (!cfgTxt) throw new Error("falta amz_config.ppc_productos");
  const cfg = JSON.parse(cfgTxt) as Config;
  const activas = await campanasActivas(tk, pais);

  const filas: Fila[] = (await doc("spTargeting")).filter((x) => activas.has(String(x.campaignId))).map((x) => ({
    campaignId: String(x.campaignId), campaignName: String(x.campaignName ?? ""), adGroupId: String(x.adGroupId),
    keywordId: String(x.keywordId), texto: String(x.keyword ?? x.targeting ?? ""), matchType: String(x.matchType ?? x.keywordType ?? ""),
    puja: x.keywordBid == null ? null : num(x.keywordBid), estado: String(x.adKeywordStatus ?? ""),
    clics: num(x.clicks), coste: num(x.cost), pedidos: num(x.purchases7d), ventas: num(x.sales7d), unidades: num(x.unitsSoldClicks7d),
  }));
  const terminos: Termino[] = (await doc("spSearchTerm")).filter((x) => activas.has(String(x.campaignId))).map((x) => ({
    campaignId: String(x.campaignId), campaignName: String(x.campaignName ?? ""), adGroupId: String(x.adGroupId),
    keywordId: String(x.keywordId), matchType: String(x.matchType ?? ""), termino: String(x.searchTerm ?? ""),
    clics: num(x.clicks), coste: num(x.cost), pedidos: num(x.purchases7d), ventas: num(x.sales7d),
  }));
  const anuncios: Anuncio[] = (await doc("spAdvertisedProduct")).map((x) => ({
    adGroupId: String(x.adGroupId), sku: String(x.advertisedSku ?? ""), clics: num(x.clicks), coste: num(x.cost),
  }));

  const cambios = await rest("amz_recomendaciones?modulo=eq.ppc_agente&estado=eq.ejecutada&select=datos,decidido_en") ?? [];
  const ultimos: Record<string, string> = {};
  for (const c of cambios) { const k = c.datos?.keywordId; if (k && (!ultimos[k] || c.decidido_en > ultimos[k])) ultimos[k] = c.decidido_en; }

  // Cambios hechos a mano en la consola: amz_config.ppc_cambios_manuales,
  // {"campana:<parte del nombre>": "AAAA-MM-DD"}. Quien cambie algo en la
  // consola apunta aquí la fecha; si no, el agente juzgaría la configuración
  // nueva con datos de la anterior.
  const manuales = JSON.parse((await config("ppc_cambios_manuales")) ?? "{}") as Record<string, string>;
  for (const [k, d] of Object.entries(manuales)) ultimos[k] = d.length === 10 ? d + "T12:00:00Z" : d;
  const exactas = await exactasCuenta(tk, pais);

  const r = decidir(filas, terminos, anuncios, cfg, new Date().toISOString(), ultimos, 30, est.fin, exactas);

  await rest("amz_recomendaciones?modulo=eq.ppc_agente&estado=eq.propuesta", { method: "PATCH",
    body: JSON.stringify({ estado: "caducada", decidido_en: new Date().toISOString(), nota_decision: `sustituida por la pasada de ${est.fin}` }) });
  if (r.propuestas.length) {
    await rest("amz_recomendaciones", { method: "POST", body: JSON.stringify(r.propuestas.map((p) => ({
      modulo: "ppc_agente", sku: p.sku ?? null, pais,
      accion: `${p.tipo}${p.texto ? " · " + p.texto : ""}${p.despues != null ? ` · ${p.antes} → ${p.despues} €` : ""}${p.campaignName ? " · " + p.campaignName : ""}`,
      motivo: p.motivo, confianza: p.tipo === "cosechar" || p.tipo === "tope" ? "media" : "alta", estado: "propuesta",
      datos: { ...p.datos, tipo: p.tipo, campaignId: p.campaignId, campaignName: p.campaignName, texto: p.texto, adGroupId: p.adGroupId, keywordId: p.keywordId, matchType: p.matchType, antes: p.antes, despues: p.despues, ventana: [est.inicio, est.fin] },
    }))) });
  }
  const cuenta: Record<string, number> = {};
  for (const p of r.propuestas) cuenta[p.tipo] = (cuenta[p.tipo] ?? 0) + 1;
  return { ventana: [est.inicio, est.fin], campanas_activas: activas.size, filas: filas.length, terminos: terminos.length,
    exactas_cuenta: exactas.length, cambios_manuales: Object.keys(manuales).length,
    propuestas: cuenta, sin_juicio: r.sinJuicio, en_espera: r.enEspera, excluidas: r.excluidas, sin_producto: r.sinProducto, gasto: r.gasto };
}

// ---------------------------------------------------------------- comprobación de perfil
// Antes de cualquier escritura: el perfil ES tiene que ser de ARESSTORE SELLER.
// Los de «De Tela On Line» no se tocan nunca.
async function perfilSeguro(tk: string, pais: string) {
  const h: Record<string, string> = { "Amazon-Advertising-API-ClientId": CLIENT_ID };
  h["Author" + "ization"] = "Bearer " + tk;
  const r = await fetch(API + "/v2/profiles", { headers: h });
  const lista = await r.json().catch(() => []);
  const p = (lista as { profileId: number; countryCode: string; accountInfo?: { name?: string } }[])
    .find((x) => String(x.profileId) === PERFILES[pais]);
  const ok = !!p && p.accountInfo?.name === "ARESSTORE SELLER" && p.countryCode === pais;
  return { ok, perfil: PERFILES[pais], cuenta: p?.accountInfo?.name ?? null, pais: p?.countryCode ?? null,
    otros: (lista as { accountInfo?: { name?: string } }[]).filter((x) => x.accountInfo?.name !== "ARESSTORE SELLER").length };
}

async function perfiles(tk: string, pais: string) {
  const s = await perfilSeguro(tk, pais);
  const activas = s.ok ? await campanasActivas(tk, pais) : new Set<string>();
  return { ...s, campanas_activas: activas.size };
}

// ---------------------------------------------------------------- aplicar
async function aplicar(tk: string, pais: string) {
  const pausa = ((await config("cerebro_pausa")) ?? "false") === "true";
  const modo = (JSON.parse((await config("cerebro_modo")) ?? "{}").ppc ?? "sombra") as string;
  const cfg = JSON.parse((await config("ppc_productos")) ?? "{}") as Config & { topeMensual?: number; pujaMinima?: number };
  const tope = Number(cfg.topeMensual ?? 250), pujaMin = Number(cfg.pujaMinima ?? 0.02);
  const props = await rest(`amz_recomendaciones?modulo=eq.ppc_agente&estado=eq.propuesta&pais=eq.${pais}&select=id,datos&order=id`) ?? [];
  const abiertas: PropuestaAbierta[] = props.map((r: { id: number; datos: Record<string, unknown> }) => ({
    id: r.id, tipo: String(r.datos?.tipo ?? ""), campaignId: r.datos?.campaignId as string, campaignName: String(r.datos?.campaignName ?? r.datos?.campana ?? ""),
    adGroupId: r.datos?.adGroupId as string, keywordId: r.datos?.keywordId as string, matchType: r.datos?.matchType as string,
    texto: (r.datos?.texto ?? r.datos?.termino) as string, antes: r.datos?.antes as number, despues: r.datos?.despues as number,
  }));
  // Gasto del mes: las líneas de publicidad del dinero de Amazon (en negativo).
  const mes = diaMadrid(new Date()).slice(0, 7) + "-01";
  const pub = await rest(`amz_ventas_linea?tipo=eq.publicidad&dia=gte.${mes}&select=comision,logistica,otros`) ?? [];
  const gastoMes = -pub.reduce((a: number, x: Record<string, number>) => a + num(x.comision) + num(x.logistica) + num(x.otros), 0);
  const cambios = await rest("amz_recomendaciones?modulo=eq.ppc_agente&estado=eq.ejecutada&select=datos,decidido_en") ?? [];
  const ultimos: Record<string, string> = {};
  for (const c of cambios) { const k = c.datos?.keywordId; if (k && (!ultimos[k] || c.decidido_en > ultimos[k])) ultimos[k] = c.decidido_en; }
  const plan = planificar(abiertas, { hoy: new Date().toISOString(), pausa, gastoMes, topeMensual: tope, pujaMinima: pujaMin,
    excluidas: cfg.excluidas ?? [], ultimos });

  const aplicables = plan.filter((a) => a.aplicar);
  const hechos: unknown[] = [];
  if (modo === "activo" && !pausa && aplicables.length) {
    const seg = await perfilSeguro(tk, pais);
    if (!seg.ok) throw new Error(`perfil ${PERFILES[pais]} no es de ARESSTORE SELLER (${seg.cuenta}); no se escribe nada`);
    for (const a of aplicables) {
      const esPalabra = ["EXACT", "PHRASE", "BROAD"].includes(String(a.matchType ?? "").toUpperCase());
      try {
        if (a.tipo === "subir" || a.tipo === "bajar" || a.tipo === "pausar") {
          const cuerpo = a.tipo === "pausar" ? { state: "PAUSED" } : { bid: a.despues };
          if (esPalabra) await ads(tk, PERFILES[pais], "/sp/keywords", { method: "PUT", tipo: "application/vnd.spKeyword.v3+json", body: JSON.stringify({ keywords: [{ keywordId: a.keywordId, ...cuerpo }] }) });
          else await ads(tk, PERFILES[pais], "/sp/targets", { method: "PUT", tipo: "application/vnd.spTargetingClause.v3+json", body: JSON.stringify({ targetingClauses: [{ targetId: a.keywordId, ...cuerpo }] }) });
        } else if (a.tipo === "negativa_exacta") {
          await ads(tk, PERFILES[pais], "/sp/negativeKeywords", { method: "POST", tipo: "application/vnd.spNegativeKeyword.v3+json",
            body: JSON.stringify({ negativeKeywords: [{ campaignId: a.campaignId, adGroupId: a.adGroupId, keywordText: a.texto, matchType: "NEGATIVE_EXACT", state: "ENABLED" }] }) });
        } else if (a.tipo === "negativa_asin") {
          await ads(tk, PERFILES[pais], "/sp/negativeTargets", { method: "POST", tipo: "application/vnd.spNegativeTargetingClause.v3+json",
            body: JSON.stringify({ negativeTargetingClauses: [{ campaignId: a.campaignId, adGroupId: a.adGroupId, expression: [{ type: "ASIN_SAME_AS", value: String(a.texto).toUpperCase() }], state: "ENABLED" }] }) });
        } else continue;
        await rest(`amz_recomendaciones?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ estado: "ejecutada", decidido_en: new Date().toISOString(),
          nota_decision: "Aplicada por el cerebro (" + a.motivo + ")",
          explicacion: `He cambiado en Amazon: ${a.tipo}${a.texto ? " «" + a.texto + "»" : ""}${a.despues != null ? `, de ${a.antes} a ${a.despues} €` : ""}. ${a.motivo}.` }) });
        hechos.push({ id: a.id, ok: true });
      } catch (e) { hechos.push({ id: a.id, ok: false, error: String((e as Error).message).slice(0, 200) }); }
    }
  } else {
    // Modo sombra: no se escribe nada en Amazon. Cada propuesta lleva lo que se
    // haría, para contrastarlo con la consola el 22-ene.
    for (const a of plan) {
      const fila = props.find((r: { id: number }) => r.id === a.id);
      await rest(`amz_recomendaciones?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ datos: { ...(fila?.datos ?? {}),
        sombra: { fecha: new Date().toISOString(), aplicaria: a.aplicar, despues: a.despues, motivo: a.motivo } } }) });
    }
  }
  return { modo, pausa, gasto_mes: Math.round(gastoMes * 100) / 100, tope, propuestas: abiertas.length,
    aplicables: aplicables.length, bloqueadas: plan.length - aplicables.length, hechos,
    detalle: plan.map((a) => ({ id: a.id, tipo: a.tipo, aplicaria: a.aplicar, despues: a.despues, motivo: a.motivo })) };
}

// ---------------------------------------------------------------- gasto diario por SKU
async function diarioCrear(tk: string, pais: string) {
  const fin = menosDias(diaMadrid(new Date()), 1), inicio = menosDias(fin, 13);
  const body = { name: `aresstore diario ${inicio} ${fin}`, startDate: inicio, endDate: fin,
    configuration: { adProduct: "SPONSORED_PRODUCTS", reportTypeId: "spAdvertisedProduct", groupBy: ["advertiser"],
      columns: ["date", "campaignName", "adGroupName", "advertisedSku", "impressions", "clicks", "cost", "purchases7d", "sales7d"],
      timeUnit: "DAILY", format: "GZIP_JSON" } };
  const { status, j } = await ads(tk, PERFILES[pais], "/reporting/reports", { method: "POST", tipo: "application/vnd.createasyncreportrequest.v3+json", body: JSON.stringify(body) });
  const id = j.reportId ?? (status === 425 ? String(j.detail ?? "").match(/[0-9a-f-]{36}/)?.[0] : undefined);
  if (!id) throw new Error(`diario: sin reportId (${status})`);
  const est = { pais, inicio, fin, id, creado: new Date().toISOString() };
  await guardarConfig(`ppc_diario_${pais}`, JSON.stringify(est));
  return est;
}

async function diarioLeer(tk: string, pais: string) {
  const est = JSON.parse((await config(`ppc_diario_${pais}`)) ?? "null");
  if (!est) throw new Error("no hay informe diario pedido; usa accion=diario_crear");
  const { j } = await ads(tk, PERFILES[pais], `/reporting/reports/${est.id}`);
  if (j.status !== "COMPLETED") return { estado: j.status, error: j.failureReason ?? null };
  const r = await fetch(j.url);
  const buf = new Uint8Array(await r.arrayBuffer());
  const texto = new TextDecoder().decode(new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()));
  const filas = JSON.parse(texto) as Record<string, unknown>[];
  const clave = `ads/sp/diario/${pais}/${est.fin}`;
  await rest("amz_documentos?on_conflict=clave", { method: "POST", prefer: "resolution=merge-duplicates",
    body: JSON.stringify([{ clave, texto, huella: await huella(texto), bytes: texto.length, meta: { tipo: "spAdvertisedProduct DAILY", pais, reportId: est.id, filas: filas.length, inicio: est.inicio, fin: est.fin } }]) });
  // Los días de la ventana se sustituyen enteros: Amazon corrige los últimos días.
  await rest(`amz_publicidad_dia?pais=eq.${pais}&dia=gte.${est.inicio}&dia=lte.${est.fin}&documento=like.ads%2Fsp%2Fdiario%2F*`, { method: "DELETE" });
  const lote = filas.map((x) => ({ dia: String(x.date).slice(0, 10), pais, campana: String(x.campaignName ?? ""), grupo: String(x.adGroupName ?? ""),
    termino: null, sku: String(x.advertisedSku ?? "") || null, impresiones: num(x.impressions), clics: num(x.clicks), gasto: num(x.cost),
    ventas: num(x.sales7d), pedidos: num(x.purchases7d), divisa: "EUR", documento: clave }));
  for (let i = 0; i < lote.length; i += 500) await rest("amz_publicidad_dia", { method: "POST", body: JSON.stringify(lote.slice(i, i + 500)) });
  await rest("amz_ingestas", { method: "POST", body: JSON.stringify([{ id_hub: "ads:diario", estado: "ok", mercados: [pais], clave, registro: { filas: lote.length, inicio: est.inicio, fin: est.fin } }]) });
  return { estado: "GUARDADO", filas: lote.length, inicio: est.inicio, fin: est.fin,
    gasto: Math.round(lote.reduce((a, x) => a + x.gasto, 0) * 100) / 100 };
}

Deno.serve(async (req) => {
  const clave = await config("recolector_key");
  if (!clave || req.headers.get("x-recolector-key") !== clave) return json({ ok: false, error: "no autorizado" }, 401);
  const u = new URL(req.url);
  const accion = u.searchParams.get("accion");
  const pais = (u.searchParams.get("pais") ?? "ES").toUpperCase();
  if (!PERFILES[pais]) return json({ ok: false, error: "pais no habilitado" }, 400);
  try {
    const tk = await token();
    if (accion === "crear") return json({ ok: true, ...(await crear(tk, pais)) });
    if (accion === "leer") return json({ ok: true, ...(await leer(tk, pais)) });
    if (accion === "decidir") return json({ ok: true, ...(await decidirPais(tk, pais)) });
    if (accion === "perfiles") return json({ ok: true, ...(await perfiles(tk, pais)) });
    if (accion === "aplicar") return json({ ok: true, ...(await aplicar(tk, pais)) });
    if (accion === "diario_crear") return json({ ok: true, ...(await diarioCrear(tk, pais)) });
    if (accion === "diario_leer") return json({ ok: true, ...(await diarioLeer(tk, pais)) });
    return json({ ok: false, error: "accion debe ser crear, leer, decidir, perfiles, aplicar, diario_crear o diario_leer" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message ?? e).slice(0, 400) }, 502);
  }
});
