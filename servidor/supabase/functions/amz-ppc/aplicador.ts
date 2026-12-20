// Cerebro Seller · manos de anuncios · límites en el código (20-dic-2026).
//
// Función pura: recibe las propuestas abiertas del agente de anuncios y el
// estado de la cuenta, y devuelve QUÉ se puede aplicar y qué no, con el
// motivo. No llama a Amazon ni lee el reloj (la fecha llega como argumento).
// Lo que diga esta función manda sobre lo que diga cualquier prompt: un
// prompt puede equivocarse; estos límites no se saltan.
//
// Límites (CEREBRO-SELLER §5 y §6, AGENTES §3 N9):
//   · Pausa global (amz_config.cerebro_pausa = true): no se aplica nada.
//   · Puja: ±20 % como máximo sobre la puja actual por cambio, nunca por
//     debajo de la puja mínima (0,02 €). Si la propuesta pide más, se recorta.
//   · 72 h entre cambios del mismo objetivo (palabra o segmento).
//   · Presupuesto de campaña: +30 % como máximo por semana, y 7 días entre
//     cambios del mismo presupuesto.
//   · Tope de gasto del mes (ppc_productos.topeMensual): si el gasto del mes
//     ya lo alcanza, solo se aplica lo que BAJA el gasto (bajar, pausar,
//     negativas). Subir pujas o presupuestos queda parado.
//   · Campañas excluidas (reposicionamiento, p. ej. REPOSICION hasta el
//     11-ene-2027): no se tocan.
//   · Cosechar (crear una exacta nueva) nunca es automático: pide OK.
//   · Solo el perfil de España de ARESSTORE SELLER (lo comprueba index.ts).

export type PropuestaAbierta = {
  id: number;
  tipo: string;                // subir | bajar | pausar | negativa_exacta | negativa_asin | cosechar | tope | presupuesto
  campaignId?: string; campaignName?: string; adGroupId?: string; keywordId?: string;
  matchType?: string; texto?: string;
  antes?: number | null; despues?: number | null;
};
export type EstadoCuenta = {
  hoy: string;                                 // ISO
  pausa: boolean;
  gastoMes: number;                            // € gastados este mes
  topeMensual: number;                         // €
  pujaMinima: number;                          // 0,02
  excluidas: { contiene: string; hasta: string }[];
  ultimos: Record<string, string>;             // keywordId o "presupuesto:<campaignId>" → ISO del último cambio
};
export type Accion = {
  id: number; tipo: string; aplicar: boolean;
  campaignId?: string; adGroupId?: string; keywordId?: string; matchType?: string; texto?: string;
  antes?: number | null; despues?: number | null;
  recortada?: boolean;
  motivo: string;
};

const c2 = (x: number) => Math.round(x * 100) / 100;
const BAJAN_GASTO = new Set(["bajar", "pausar", "negativa_exacta", "negativa_asin"]);

export function planificar(props: PropuestaAbierta[], e: EstadoCuenta): Accion[] {
  const out: Accion[] = [];
  const hoyMs = Date.parse(e.hoy);
  const vistos = new Set<string>();
  for (const p of props) {
    const base: Accion = { id: p.id, tipo: p.tipo, aplicar: false, campaignId: p.campaignId, adGroupId: p.adGroupId,
      keywordId: p.keywordId, matchType: p.matchType, texto: p.texto, antes: p.antes ?? null, despues: p.despues ?? null, motivo: "" };
    const no = (m: string) => out.push({ ...base, motivo: m });
    if (e.pausa) { no("cerebro en pausa"); continue; }
    if (p.tipo === "tope") { no("aviso, no es un cambio"); continue; }
    if (p.tipo === "cosechar") { no("crear una exacta nueva pide tu OK"); continue; }
    // Sin nombre de campaña no se puede comprobar la exclusión: no se toca.
    if (!p.campaignName) { no("falta el nombre de la campaña: no se puede comprobar si está excluida"); continue; }
    const nombre = p.campaignName.toUpperCase();
    const excl = e.excluidas.find((x) => nombre.includes(x.contiene.toUpperCase()) && e.hoy.slice(0, 10) <= x.hasta);
    if (excl) { no(`campaña excluida hasta el ${excl.hasta}`); continue; }
    if (!BAJAN_GASTO.has(p.tipo) && e.gastoMes >= e.topeMensual) {
      no(`tope del mes alcanzado (${c2(e.gastoMes)} € de ${e.topeMensual} €): solo se aplica lo que baja el gasto`); continue;
    }
    const clave = p.tipo === "presupuesto" ? `presupuesto:${p.campaignId}` : (p.keywordId ?? "");
    if (clave && vistos.has(clave)) { no("otra propuesta de esta misma pasada ya toca este objetivo"); continue; }
    const ult = e.ultimos[clave];
    const espera = p.tipo === "presupuesto" ? 7 * 24 : 72;
    if (ult && hoyMs - Date.parse(ult) < espera * 3600e3) {
      no(`último cambio hace ${Math.floor((hoyMs - Date.parse(ult)) / 3600e3)} h: hay que esperar ${espera} h`); continue;
    }
    if (p.tipo === "subir" || p.tipo === "bajar") {
      if (p.antes == null || p.despues == null || !(p.antes > 0)) { no("falta la puja actual o la nueva"); continue; }
      const max = c2(p.antes * 1.2), min = Math.max(e.pujaMinima, c2(p.antes * 0.8));
      let d = c2(p.despues), recortada = false;
      if (d > max) { d = max; recortada = true; }
      if (d < min) { d = min; recortada = true; }
      if (p.tipo === "subir" && d <= p.antes) { no("la subida no cabe en los límites"); continue; }
      if (p.tipo === "bajar" && d >= p.antes) { no("la bajada no cabe en los límites"); continue; }
      vistos.add(clave);
      out.push({ ...base, aplicar: true, despues: d, recortada,
        motivo: recortada ? `recortada al límite (de ${p.despues} a ${d} €)` : "dentro de los límites" });
      continue;
    }
    if (p.tipo === "presupuesto") {
      if (p.antes == null || p.despues == null || !(p.antes > 0)) { no("falta el presupuesto actual o el nuevo"); continue; }
      let d = c2(p.despues), recortada = false;
      if (d > c2(p.antes * 1.3)) { d = c2(p.antes * 1.3); recortada = true; }
      vistos.add(clave);
      out.push({ ...base, aplicar: true, despues: d, recortada,
        motivo: recortada ? `recortado al +30 % semanal (de ${p.despues} a ${d} €)` : "dentro de los límites" });
      continue;
    }
    if (BAJAN_GASTO.has(p.tipo)) { if (clave) vistos.add(clave); out.push({ ...base, aplicar: true, motivo: "baja el gasto" }); continue; }
    no(`tipo desconocido: ${p.tipo}`);
  }
  return out;
}
