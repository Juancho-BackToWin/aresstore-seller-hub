// Agente 5 · PPC · Aresstore. Amazon Ads API, solo España, SOLO LECTURA.
//
// Esta versión no escribe nada en Amazon: pide los informes, los guarda y deja
// propuestas en amz_recomendaciones (modulo 'ppc_agente', estado 'propuesta').
// Aplicar cambios por API llega en otra versión, después de verificar las
// propuestas contra la consola (METODO.md, pasos 4 y 5).
//
// Uso (cabecera x-recolector-key = amz_config.recolector_key):
//   POST ?accion=crear    → pide 3 informes (palabras, términos, productos) de
//                           los 30 días que terminan hace 8 días (los últimos 7
//                           no cuentan: N4). Guarda los ids en amz_config.
//   POST ?accion=leer     → descarga los que estén listos y los guarda en
//                           amz_documentos 'ads/sp/<tipo>/ES/<fin>'.
//   POST ?accion=decidir  → corre el motor y deja las propuestas.
//
// Llaves: client secret en el secreto de funciones ADS_LWA_CLIENT_SECRET;
// refresh token en Supabase Vault (ADS_LWA_REFRESH_TOKEN), leído con la
// función ads_leer_secreto, que solo puede ejecutar service_role.
import { decidir, type Fila, type Termino, type Anuncio, type Config } from "./motor.ts";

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
      datos: { ...p.datos, tipo: p.tipo, campaignId: p.campaignId, adGroupId: p.adGroupId, keywordId: p.keywordId, matchType: p.matchType, antes: p.antes, despues: p.despues, ventana: [est.inicio, est.fin] },
    }))) });
  }
  const cuenta: Record<string, number> = {};
  for (const p of r.propuestas) cuenta[p.tipo] = (cuenta[p.tipo] ?? 0) + 1;
  return { ventana: [est.inicio, est.fin], campanas_activas: activas.size, filas: filas.length, terminos: terminos.length,
    exactas_cuenta: exactas.length, cambios_manuales: Object.keys(manuales).length,
    propuestas: cuenta, sin_juicio: r.sinJuicio, en_espera: r.enEspera, excluidas: r.excluidas, sin_producto: r.sinProducto, gasto: r.gasto };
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
    return json({ ok: false, error: "accion debe ser crear, leer o decidir" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message ?? e).slice(0, 400) }, 502);
  }
});
