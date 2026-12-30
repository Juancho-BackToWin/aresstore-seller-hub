// seller-panel · el Seller Hub se abre con la sesión del Arestora Hub (30-dic-2026).
//
// Juancho: «necesito entrar directamente». Antes el Seller pedía su propia
// contraseña o un enlace por correo (Supabase limita esos envíos: error 429).
//
// POST /seller-panel/rpc/<función> con la sesión del Arestora Hub
// (proyecto captacion-arestora) y los argumentos en el cuerpo:
//  1. Pregunta a captacion-arestora de quién es la sesión (/auth/v1/user: comprueba
//     firma, caducidad y que no se haya cerrado) y si es administrador activo del Hub.
//  2. Solo pasa la cuenta guardada en amz_config.titular_hub_uid (Juancho).
//  3. Ejecuta SOLO las funciones de la lista, como `authenticated` y con el uid del
//     titular, dentro de una transacción. amz_exigir_titular() sigue mandando.
// No crea ninguna sesión en gestion-arestora: la sesión del Hub no abre
// control.grupoarestora.com ni ninguna otra tabla.
// verify_jwt = false a propósito: la firma es de otro proyecto y se comprueba en el paso 1.
import postgres from "npm:postgres@3.4.4";

const HUB = "https://delrtxytlntzpwobycad.supabase.co";
const HUB_CLAVE_PUBLICA = "sb_publishable_UsGBFvpGbt7JGtQ2Fbno8g_XQ1OWRsM";
const ORIGEN = "https://aresstore-seller-hub.vercel.app";

// Lista cerrada: función → tipo de cada argumento. `filas`: devuelve tabla.
const FUNCIONES: Record<string, { filas: boolean; args: Record<string, string> }> = {
  amz_panel_ventas_dia: { filas: true, args: { p_desde: "date" } },
  amz_panel_pedidos_dia: { filas: true, args: { p_desde: "date" } },
  amz_panel_inventario: { filas: true, args: {} },
  amz_panel_recomendaciones: { filas: true, args: { p_limite: "integer" } },
  amz_panel_ingestas: { filas: true, args: {} },
  amz_panel_cobertura: { filas: true, args: {} },
  amz_panel_efecto_decisiones: { filas: true, args: {} },
  amz_panel_gastos_fijos: { filas: true, args: {} },
  amz_panel_margen_sku: { filas: true, args: { p_desde: "date", p_hasta: "date" } },
  amz_panel_cerebro: { filas: false, args: {} },
  amz_panel_salud: { filas: false, args: {} },
  amz_panel_decidir: { filas: false, args: { p_id: "bigint", p_decision: "text", p_nota: "text" } },
  amz_panel_cerebro_pausa: { filas: false, args: { p_pausa: "boolean" } },
  amz_panel_cerebro_modo: { filas: false, args: { p_mano: "text", p_modo: "text", p_confirmacion: "text" } },
};

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 3, idle_timeout: 10, prepare: false });

const CABECERAS = {
  "Access-Control-Allow-Origin": ORIGEN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CABECERAS, "Content-Type": "application/json" } });

// Quién llama. null = sesión no válida. Lanza si el Hub no responde (eso es un 502, no un «no»).
async function cuentaDelHub(jwt: string): Promise<{ id: string; admin: boolean } | null> {
  const h = { apikey: HUB_CLAVE_PUBLICA, Authorization: "Bearer " + jwt, "Content-Type": "application/json" };
  const [u, p] = await Promise.all([
    fetch(HUB + "/auth/v1/user", { headers: h }),
    fetch(HUB + "/rest/v1/rpc/hub_mis_permisos", { method: "POST", headers: h, body: "{}" }),
  ]);
  if (u.status >= 500 || p.status >= 500) throw new Error("hub");
  if (!u.ok || !p.ok) return null;
  const usuario = await u.json(), permisos = await p.json();
  if (!usuario?.id || permisos?.id !== usuario.id) return null;
  return { id: usuario.id, admin: permisos.acceso === true && permisos.admin === true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CABECERAS });
  if (req.method !== "POST") return json({ message: "Método no permitido." }, 405);

  const nombre = new URL(req.url).pathname.split("/rpc/")[1] || "";
  const def = Object.hasOwn(FUNCIONES, nombre) ? FUNCIONES[nombre] : null;
  if (!def) return json({ message: "Función no permitida." }, 404);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ message: "Falta la sesión del Hub." }, 401);
  let cuenta;
  try { cuenta = await cuentaDelHub(jwt); }
  catch { return json({ message: "El Arestora Hub no responde." }, 502); }
  if (!cuenta) return json({ message: "La sesión del Hub no es válida." }, 401);

  const cuerpo = await req.json().catch(() => ({}));
  const claves = Object.keys(def.args).filter((k) => cuerpo && cuerpo[k] !== undefined);
  // Nombres y tipos salen de la lista de arriba; los valores van siempre como parámetros.
  const llamada = `public.${nombre}(${claves.map((k, i) => `${k} => $${i + 1}::text::${def.args[k]}`).join(", ")})`;
  const valores = claves.map((k) => (cuerpo[k] === null ? null : String(cuerpo[k])));

  try {
    const r = await sql.begin(async (tx) => {
      const conf = await tx`select clave, valor from public.amz_config where clave in ('titular_uid', 'titular_hub_uid')`;
      const de = Object.fromEntries(conf.map((c) => [c.clave, c.valor]));
      if (!de.titular_uid || !de.titular_hub_uid || !cuenta.admin || cuenta.id !== de.titular_hub_uid) return { denegado: true };
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: de.titular_uid, role: "authenticated" })}, true)`;
      await tx`set local role authenticated`;
      const [f] = await tx.unsafe(
        def.filas ? `select coalesce(json_agg(t), '[]'::json) as d from ${llamada} t` : `select ${llamada} as d`, valores);
      return { datos: f.d };
    });
    if ("denegado" in r) return json({ message: "Esta cuenta no puede ver el Seller." }, 403);
    return json(r.datos);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === "42501") return json({ message: "acceso denegado" }, 403);
    // P0001 = avisos propios de las funciones (por ejemplo «escribe ACTIVAR»).
    if (err.code === "P0001") return json({ message: err.message }, 400);
    console.error(nombre, err.code, err.message);
    return json({ message: "No se han podido leer los datos." }, 500);
  }
});
