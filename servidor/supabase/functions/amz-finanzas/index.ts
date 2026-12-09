// Agente 0 · Recolector de dinero (Finances API 2024-06-19) · Aresstore.
// Lleva a amz_ventas_linea lo que Amazon cobra y paga desde el 24-nov-2026:
// ventas, reembolsos, comisiones, logística, tarifas, publicidad, ajustes.
//
// Por qué existe: el dinero se cortaba el 23-nov (último informe de
// transacciones cargado desde fichero). Desde ahí solo había pedidos.
//
// Por qué esta API y no la v0 (medido el 3-dic-2026 contra los informes reales):
//   - La v0 (/finances/v0/financialEvents) fecha cada venta el día en que
//     Amazon LIBERA el dinero (unos 7 días después de la entrega). El informe
//     de transacciones la fecha el día de la transacción. Con la v0, la
//     frontera del 24-nov habría duplicado las ventas de mediados de noviembre.
//   - La 2024-06-19 da cada venta DOS veces: una con su fecha real (estado
//     DEFERRED o DEFERRED_RELEASED) y otra el día de la liberación (estado
//     RELEASED con el identificador DEFERRED_TRANSACTION_ID). Esa segunda es
//     una copia y se descarta. Quitada, la semana 17-23 nov cuadra en unidades
//     con el informe: ES 17, IT 4, FR 2.
//
// Mismo reparto de columnas que herramientas/cargar/transacciones.js:
//   ingreso   = cargos de producto, envío, envoltorio y promociones (sin IVA)
//   iva       = IVA de los cargos + IVA retenido por Amazon
//   comision  = comisión por venta (+ cierre, + comisión de reembolso)
//   logistica = tarifas de Logística de Amazon
//   otros     = el resto (servicios digitales, publicidad, reembolsos de Amazon…)
// Cada línea se comprueba: la suma de sus columnas tiene que dar el total que
// dice Amazon. Si no da, la diferencia va a «otros» y se cuenta en voz alta.
//
// Uso (cabecera x-recolector-key = amz_config.recolector_key):
//   ?accion=comparar&desde=AAAA-MM-DD&hasta=AAAA-MM-DD  no escribe; agrega y
//        enfrenta con lo cargado desde fichero esos días.
//   ?accion=detalle&desde=…&hasta=…                     no escribe; líneas.
//   ?accion=cargar[&dias=7 | &desde=…&hasta=…]           lo que llama el cron.
//        NUNCA escribe un día anterior al 24-nov ni un día con líneas de fichero.
//        Repetir es inocuo: referencia = huella del transactionId + ítem.
//
// Lo que NO hace:
//   - Ningún dato de comprador: del pedido no se guarda nada; la referencia es
//     una huella del identificador de la transacción.
//   - Movimientos de caja (transferencias al banco, deudas compensadas entre
//     cuentas, reservas) no son cuenta de resultados: se cuentan y no se escriben.
//   - Tipos que no conoce: se cuentan en «desconocidos» y no se escriben.
import { createClient } from "jsr:@supabase/supabase-js@2";

const EU = "https://sellingpartnerapi-eu.amazon.com";
export const FRONTERA = "2026-11-24";
const PAIS_DE: Record<string, string> = {
  "Amazon.es": "ES", "Amazon.it": "IT", "Amazon.fr": "FR", "Amazon.de": "DE", "Amazon.nl": "NL",
  "Amazon.com.be": "BE", "Amazon.pl": "PL", "Amazon.se": "SE", "Amazon.ie": "IE", "Amazon.co.uk": "UK",
};
const TIPO_DE: Record<string, string> = {
  Shipment: "venta", Refund: "reembolso", GuaranteeClaim: "reembolso", Chargeback: "reembolso",
  ServiceFee: "tarifa", ProductAdsPayment: "publicidad", FBAInventoryReimbursement: "ajuste",
  Adjustment: "ajuste", Retrocharge: "retrocargo", FBALiquidation: "liquidacion", Liquidation: "liquidacion",
  RemovalShipment: "tarifa", RemovalShipmentAdjustment: "tarifa",
};
const CAJA_TIPO = new Set(["Transfer", "DebtRecovery", "LoanServicing", "AdhocDisbursement", "FailedAdhocDisbursement"]);
const CAJA_AJUSTE = /debt|reserve|offset|transfer|disburse/i;
const COMISION = /^(Commission|RefundCommission|FixedClosingFee|VariableClosingFee)$/;
const LOGISTICA = /^FBA|Fulfil|Storage|Removal|Disposal|Inbound|Placement|LowInventory|Chargeback$/i;
const PUBLICIDAD = /advertis|publicidad|sponsored|ProductAds/i;
const r2 = (v: number) => Math.round(v * 100) / 100;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const n = (a: any) => Number(a?.currencyAmount ?? 0);

// --- día de Madrid ----------------------------------------------------------
const FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
export const diaMadrid = (iso: string) => FMT.format(new Date(iso));
export function inicioMadrid(dia: string): Date {
  const [y, m, d] = dia.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess;
  return new Date(guess - off);
}
export const sumaDia = (dia: string, k: number) => new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10) + k)).toISOString().slice(0, 10);

async function huella(t: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// --- reparto (puro: lo ejecuta tests/finanzas.test.js) -----------------------
type Col = { ingreso: number; iva: number; comision: number; logistica: number; otros: number };
const vacia = (): Col => ({ ingreso: 0, iva: 0, comision: 0, logistica: 0, otros: 0 });

/** Reparte los desgloses de primer nivel de un ítem en las cinco columnas. */
export function columnas(breakdowns: any[] | null | undefined, nombres: Record<string, number>): Col {
  const c = vacia();
  for (const b of breakdowns ?? []) {
    const t = String(b.breakdownType ?? ""), v = n(b.breakdownAmount);
    if (t === "AmazonFees") {
      const hijos = b.breakdowns ?? [];
      if (!hijos.length) { c.otros += v; nombres["AmazonFees(sin desglose)"] = r2((nombres["AmazonFees(sin desglose)"] ?? 0) + v); continue; }
      for (const f of hijos) {
        const ft = String(f.breakdownType ?? ""), fv = n(f.breakdownAmount);
        nombres["fee:" + ft] = r2((nombres["fee:" + ft] ?? 0) + fv);
        if (COMISION.test(ft)) c.comision += fv; else if (LOGISTICA.test(ft)) c.logistica += fv; else c.otros += fv;
      }
      continue;
    }
    nombres[t] = r2((nombres[t] ?? 0) + v);
    // Como el informe: envío y envoltorio cobrados y promociones van con el ingreso;
    // las tarifas FBA de primer nivel, con la logística.
    if (t === "ProductCharges" || /^Promo/i.test(t) || /^Shipping/i.test(t) || /^GiftWrap/i.test(t)) c.ingreso += v;
    else if (t === "FBAFees") c.logistica += v;
    else if (/Tax/i.test(t)) c.iva += v;
    else c.otros += v;
  }
  return c;
}

export function esCopiaDeLiberacion(tx: any) {
  return tx.transactionStatus === "RELEASED" && (tx.relatedIdentifiers ?? []).some((r: any) => r.relatedIdentifierName === "DEFERRED_TRANSACTION_ID");
}

/** Transacciones → líneas de amz_ventas_linea (sin documento). */
export async function repartir(txs: any[]) {
  const filas: any[] = [];
  const cuenta = { copias: 0, caja: {} as Record<string, number>, desconocidos: {} as Record<string, number>, descuadres: 0, nombres: {} as Record<string, number> };
  for (const tx of txs) {
    const tt = String(tx.transactionType ?? "");
    if (esCopiaDeLiberacion(tx)) { cuenta.copias++; continue; }
    const kc = tt + ":" + (tx.description ?? "");
    if (CAJA_TIPO.has(tt) || (tt === "Adjustment" && CAJA_AJUSTE.test(tx.description ?? ""))) { cuenta.caja[kc] = (cuenta.caja[kc] ?? 0) + 1; continue; }
    // «ServiceFee - Reversal» y «ServiceFee - Correction» son tarifas como las demás
    let tipo = TIPO_DE[tt.replace(/ - (Reversal|Correction)$/, "")];
    if (!tipo) { cuenta.desconocidos[tt] = (cuenta.desconocidos[tt] ?? 0) + 1; continue; }
    if (tipo === "tarifa" && PUBLICIDAD.test(tx.description ?? "")) tipo = "publicidad";
    const dia = diaMadrid(tx.postedDate);
    const pais = PAIS_DE[tx.marketplaceDetails?.marketplaceName] ?? null;
    const items = (tx.items ?? []).length ? tx.items : [{ totalAmount: tx.totalAmount, breakdowns: null, contexts: tx.contexts }];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ctx = (it.contexts ?? []).find((c: any) => c.contextType === "ProductContext" || c.sku) ?? {};
      const c = it.breakdowns?.length ? columnas(it.breakdowns, cuenta.nombres) : vacia();
      const total = n(it.totalAmount);
      if (!it.breakdowns?.length) {
        // Sin desglose: todo el importe a la columna de su naturaleza.
        if (tipo === "tarifa" && LOGISTICA.test(tx.description ?? "")) c.logistica = total;
        else if (tipo === "liquidacion") c.ingreso = total;
        else if (tipo === "retrocargo") c.iva = total;
        else c.otros = total;
      }
      // El informe lleva la publicidad entera en «otros», IVA incluido: igual aquí.
      if (tipo === "publicidad") { c.otros += c.ingreso + c.iva + c.comision + c.logistica; c.ingreso = c.iva = c.comision = c.logistica = 0; }
      const suma = c.ingreso + c.iva + c.comision + c.logistica + c.otros;
      if (Math.abs(suma - total) > 0.011) { cuenta.descuadres++; c.otros += total - suma; }
      filas.push({
        dia, sku: String(ctx.sku ?? "").trim() || "(cuenta)", pais, tipo,
        unidades: Math.abs(Number(ctx.quantityShipped ?? 0)),
        ingreso: r2(c.ingreso), iva: r2(c.iva), comision: r2(c.comision), logistica: r2(c.logistica), otros: r2(c.otros),
        ref_linea: "tx:" + (await huella("aresstore-tx|" + tx.transactionId + "|" + i)).slice(0, 24),
      });
    }
  }
  return { filas, cuenta };
}

// --- SP-API -----------------------------------------------------------------
async function token(): Promise<string> {
  const r = await fetch("https://api.amazon.com/auth/o2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: (Deno.env.get("SPAPI_REFRESH_TOKEN") ?? "").trim(),
      client_id: (Deno.env.get("SPAPI_LWA_CLIENT_ID") ?? "").trim(),
      client_secret: (Deno.env.get("SPAPI_LWA_CLIENT_SECRET") ?? "").trim(),
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`LWA ${r.status} ${j.error ?? ""}`);
  return j.access_token;
}
async function api(tk: string, path: string): Promise<any> {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(EU + path, { headers: { "x-amz-access-token": tk } });
    if (r.status === 429 || r.status >= 500) { await sleep(2500 * (i + 1)); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status} ${j.errors?.[0]?.code ?? ""} ${j.errors?.[0]?.message ?? ""}`);
    return j;
  }
  throw new Error(`${path.split("?")[0]} límite de peticiones`);
}
async function transacciones(tk: string, desde: string, hasta: string) {
  const a = inicioMadrid(desde);
  let b = inicioMadrid(sumaDia(hasta, 1));
  const tope = new Date(Date.now() - 3 * 60e3); // Amazon exige ≥ 2 min antes de ahora
  if (b > tope) b = tope;
  const out: any[] = [];
  let next: string | undefined, pag = 0;
  do {
    if (pag++) await sleep(2100);
    const q = `/finances/2024-06-19/transactions?postedAfter=${encodeURIComponent(a.toISOString())}&postedBefore=${encodeURIComponent(b.toISOString())}` + (next ? `&nextToken=${encodeURIComponent(next)}` : "");
    const j = await api(tk, q);
    out.push(...(j.payload?.transactions ?? []));
    next = j.payload?.nextToken;
  } while (next && pag < 60);
  return out;
}

// --- apunte en amz_ingestas -------------------------------------------------
// amz_ingestas.clave tiene clave foránea a amz_documentos. Hasta el 8-dic se
// apuntaba con el último día del RANGO (`hasta`), que muchas mañanas aún no
// tiene documento (no hay transacciones de hoy): el insert fallaba, nadie
// miraba el error y el día quedaba sin apunte aunque los datos sí se habían
// guardado (6 y 8-dic). Ahora: clave = último día ESCRITO, o null si no se
// escribió ninguno; y el error del insert se comprueba.
export function claveApunte(escritos: string[]): string | null {
  const d = [...escritos].sort().pop();
  return d ? `spapi/finanzas/${d}` : null;
}

export async function apuntar(db: any, fila: Record<string, unknown>) {
  const { error } = await db.from("amz_ingestas").insert(fila);
  if (error) throw new Error("apunte en amz_ingestas: " + error.message);
}

// --- servidor ---------------------------------------------------------------
const agregar = (filas: any[]) => {
  const a: Record<string, any> = {};
  for (const f of filas) {
    const k = `${f.dia}|${f.tipo}|${f.pais ?? "-"}`;
    const x = (a[k] ??= { n: 0, unidades: 0, ingreso: 0, iva: 0, comision: 0, logistica: 0, otros: 0 });
    x.n++; x.unidades += f.unidades; for (const c of ["ingreso", "iva", "comision", "logistica", "otros"]) x[c] = r2(x[c] + Number(f[c]));
  }
  return a;
};

if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(async (req) => {
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 2), { status: s, headers: { "Content-Type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cfg } = await db.from("amz_config").select("valor").eq("clave", "recolector_key").maybeSingle();
  if (!cfg?.valor || req.headers.get("x-recolector-key") !== cfg.valor) return json({ ok: false, error: "no autorizado" }, 401);

  const u = new URL(req.url);
  const accion = u.searchParams.get("accion") ?? "cargar";
  const hoy = FMT.format(new Date());
  const dias = Math.min(Math.max(Number(u.searchParams.get("dias") ?? 7), 1), 60);
  let desde = u.searchParams.get("desde") ?? sumaDia(hoy, -dias + 1);
  const hasta = u.searchParams.get("hasta") ?? hoy;
  const RE = /^\d{4}-\d{2}-\d{2}$/;
  if (!RE.test(desde) || !RE.test(hasta) || desde > hasta) return json({ ok: false, error: "desde/hasta no válidos" }, 400);
  if (accion === "cargar" && desde < FRONTERA) desde = FRONTERA;
  if (desde > hasta) return json({ ok: true, nada: "antes de la frontera" });

  try {
    const tk = await token();
    const txs = await transacciones(tk, desde, hasta);
    const { filas, cuenta } = await repartir(txs);
    const enRango = filas.filter((f) => f.dia >= desde && f.dia <= hasta);
    const res: any = { accion, desde, hasta, transacciones: txs.length, lineas: enRango.length, ...cuenta };
    if (accion === "detalle") return json({ ...res, filas: enRango });
    if (accion === "comparar") {
      const { data } = await db.from("amz_ventas_linea").select("dia,tipo,pais,unidades,ingreso,iva,comision,logistica,otros").gte("dia", desde).lte("dia", hasta).not("documento", "like", "spapi/finanzas/%");
      return json({ ...res, api: agregar(enRango), fichero: agregar(data ?? []) });
    }
    // cargar: un documento por día; nunca un día con líneas de fichero
    const porDia: Record<string, any[]> = {};
    for (const f of enRango) (porDia[f.dia] ??= []).push(f);
    res.dias = {};
    for (const [dia, fs] of Object.entries(porDia).sort()) {
      if (dia < FRONTERA) { res.dias[dia] = "antes de la frontera"; continue; }
      const { count } = await db.from("amz_ventas_linea").select("id", { count: "exact", head: true }).eq("dia", dia).not("documento", "like", "spapi/finanzas/%");
      if ((count ?? 0) > 0) { res.dias[dia] = `saltado: ${count} líneas de fichero`; continue; }
      const clave = `spapi/finanzas/${dia}`;
      const texto = JSON.stringify({ dia, lineas: fs.length, agregado: agregar(fs) });
      const { error: e1 } = await db.from("amz_documentos").upsert({ clave, texto, meta: { origen: "sp-api", funcion: "amz-finanzas", api: "finances/2024-06-19" }, huella: await huella(texto), bytes: texto.length }, { onConflict: "clave" });
      if (e1) throw new Error("documento: " + e1.message);
      const { error: e2 } = await db.from("amz_ventas_linea").upsert(fs.map((f) => ({ ...f, divisa: "EUR", documento: clave })), { onConflict: "documento,ref_linea,tipo,sku,dia", ignoreDuplicates: true });
      if (e2) throw new Error("guardar: " + e2.message);
      res.dias[dia] = fs.length;
    }
    const escritos = Object.entries(res.dias).filter(([, v]) => typeof v === "number").map(([d]) => d);
    try {
      await apuntar(db, { id_hub: "finanzas", estado: "ok", cuando: new Date().toISOString(), mercados: ["EU"], clave: claveApunte(escritos), registro: { desde, hasta, escritos: escritos.length, transacciones: txs.length, copias: cuenta.copias, caja: cuenta.caja, desconocidos: cuenta.desconocidos, descuadres: cuenta.descuadres } });
    } catch (e) {
      // Los datos ya están guardados: no se dice «error de carga», se dice
      // que falta el apunte, en voz alta y con código de error.
      return json({ ok: false, datos_guardados: true, error: String((e as Error).message ?? e).slice(0, 300), ...res }, 500);
    }
    return json({ ok: true, ...res });
  } catch (e) {
    const msg = String((e as Error).message ?? e).slice(0, 300);
    let apunte = "ok";
    if (accion === "cargar") {
      try { await apuntar(db, { id_hub: "finanzas", estado: "error", cuando: new Date().toISOString(), mercados: ["EU"], clave: null, registro: { desde, hasta, error: msg } }); }
      catch (e2) { apunte = String((e2 as Error).message ?? e2).slice(0, 200); }
    }
    return json({ ok: false, error: msg, apunte }, 502);
  }
});
