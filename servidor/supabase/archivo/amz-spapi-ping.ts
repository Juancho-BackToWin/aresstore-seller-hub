// ARCHIVO · función borrada de Supabase el 28-nov-2026 con OK de Juancho.
// Fue la prueba de conexión SP-API del 26-nov (versión 2). Se guarda aquí como
// referencia; NO se despliega. No contiene secretos: los lee del entorno.
//
// Prueba de conexión SP-API. Solo devuelve códigos de estado y recuentos. Nunca tokens ni datos de compradores.
const EU = "https://sellingpartnerapi-eu.amazon.com";
const ES = "A1RKKUPIHCS9HS";

Deno.serve(async () => {
  const id = Deno.env.get("SPAPI_LWA_CLIENT_ID");
  const secret = Deno.env.get("SPAPI_LWA_CLIENT_SECRET");
  const refresh = Deno.env.get("SPAPI_REFRESH_TOKEN");
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 2), { status: s, headers: { "Content-Type": "application/json" } });
  if (!id || !secret || !refresh) return json({ ok: false, paso: "secretos", presentes: { id: !!id, secret: !!secret, refresh: !!refresh } }, 500);

  const tok = await fetch("https://api.amazon.com/auth/o2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh.trim(), client_id: id.trim(), client_secret: secret.trim() }),
  });
  const tj = await tok.json().catch(() => ({}));
  if (!tok.ok || !tj.access_token) return json({ ok: false, paso: "lwa_token", status: tok.status, error: tj.error ?? null }, 502);

  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const pruebas: Record<string, string> = {
    vendedor: `/sellers/v1/marketplaceParticipations`,
    inventario_fba: `/fba/inventory/v1/summaries?granularityType=Marketplace&granularityId=${ES}&marketplaceIds=${ES}`,
    finanzas: `/finances/v0/financialEventGroups?MaxResultsPerPage=1`,
    pedidos: `/orders/v0/orders?MarketplaceIds=${ES}&CreatedAfter=${encodeURIComponent(since)}&MaxResultsPerPage=1`,
    informes: `/reports/2021-06-30/reports?reportTypes=GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL&pageSize=1`,
  };
  const out: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(pruebas)) {
    const r = await fetch(EU + p, { headers: { "x-amz-access-token": tj.access_token } });
    const rj = await r.json().catch(() => ({}));
    const pl = rj.payload ?? rj;
    out[k] = { status: r.status, error: rj.errors?.[0]?.code ?? null, elementos: Array.isArray(pl) ? pl.length : (pl?.inventorySummaries?.length ?? pl?.Orders?.length ?? pl?.FinancialEventGroupList?.length ?? pl?.reports?.length ?? null) };
  }
  return json({ ok: true, lwa: "ok", pruebas: out });
});
