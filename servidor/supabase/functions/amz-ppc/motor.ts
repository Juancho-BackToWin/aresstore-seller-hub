// Agente 5 · PPC · motor de decisión. Aresstore.
//
// Función pura: recibe las filas de los informes de Amazon Ads y la
// configuración de producto, y devuelve propuestas. No llama a nada, no lee
// el reloj (la fecha llega como argumento) y no escribe en Amazon. Así se
// prueba en Node con datos sintéticos (tests/ppc-motor.test.js).
//
// Reglas (AGENTES.md §3 · normas N4, N5 y N9):
//   · Puja máxima = PVP sin IVA × conversión × ACOS objetivo del producto.
//   · No se juzga una palabra antes de ceil(2 ÷ conversión) clics, salvo que
//     haya gastado sin vender más que la contribución de una unidad.
//   · Cambios de puja de ±20 % como máximo y 72 h entre cambios.
//   · Subir puja solo si el segmento convierte ≥ 10 % (N5 para pujas).
//   · Sin venta: −20 %; si el gasto sin venta pasa de 2 contribuciones, pausar.
//   · Producto en liquidación: sin publicidad, salvo conversión ≥ 5 %.
//   · Campañas de reposicionamiento declarado: fuera del ACOS objetivo.
//   · Términos sin venta y ya juzgables en automáticas, amplias y frase:
//     negativa exacta (o negativa de ASIN si el término es un ASIN).
//   · Términos con ≥ 2 pedidos que no existen como exacta: se proponen como
//     exacta (cosecha); el agente no la crea solo.
//   · Campaña por encima del ACOS de equilibrio (contribución ÷ PVP con IVA)
//     con datos suficientes: −20 % en todas sus pujas activas, y ninguna subida
//     dentro de ella (AGENTES §3). Añadido el 13-dic: los paños perdían dinero
//     en dos campañas y ninguna palabra suelta tenía clics para juzgarse.
//   · Gasto de la ventana por encima del tope mensual: aviso.

export type Fila = {
  campaignId: string; campaignName: string; adGroupId: string;
  keywordId: string; texto: string; matchType: string;
  puja: number | null; estado: string;
  clics: number; coste: number; pedidos: number; ventas: number; unidades: number;
};
export type Termino = {
  campaignId: string; campaignName: string; adGroupId: string;
  keywordId: string; matchType: string; termino: string;
  clics: number; coste: number; pedidos: number; ventas: number;
};
export type Anuncio = { adGroupId: string; sku: string; clics: number; coste: number };
export type Producto = {
  acos: number;          // ACOS objetivo (N4), en tanto por uno
  contribucion: number;  // € por unidad antes de publicidad
  pvp: number;           // PVP con IVA de referencia, si el informe no trae precio
  conv?: number;         // conversión de partida si no hay clics suficientes
  liquidacion?: boolean;
};
export type Config = {
  iva: number;                              // 0,21 en España
  productos: Record<string, Producto>;
  excluidas: { contiene: string; hasta: string }[]; // reposicionamiento
  topeMensual: number;                      // €
  pujaMinima: number;                       // 0,02 €
};
export type Propuesta = {
  tipo: "subir" | "bajar" | "pausar" | "negativa_exacta" | "negativa_asin" | "cosechar" | "tope";
  campaignId?: string; campaignName?: string; adGroupId?: string; keywordId?: string;
  texto?: string; matchType?: string;
  antes?: number | null; despues?: number | null;
  sku?: string;
  motivo: string;
  datos: Record<string, unknown>;
};
export type Resultado = {
  propuestas: Propuesta[];
  sinJuicio: number;     // filas que aún no tienen datos suficientes
  enEspera: number;      // filas con un cambio hace menos de 72 h
  excluidas: number;     // filas de reposicionamiento
  sinProducto: number;   // filas cuyo grupo no se pudo ligar a un SKU configurado
  gasto: number;
};

const c2 = (x: number) => Math.round(x * 100) / 100;
const abajo = (x: number) => Math.floor(x * 100 + 1e-9) / 100;
const arriba = (x: number) => Math.ceil(x * 100 - 1e-9) / 100;
const esASIN = (t: string) => /^b0[a-z0-9]{8}$/i.test(t.trim());
const pct = (x: number) => (x * 100).toFixed(1) + " %";

/** Producto que manda en un grupo de anuncios: el SKU configurado con más
 *  gasto en la ventana. Devuelve también si el grupo mezcla SKU de
 *  liquidación con SKU que no lo son: en ese caso el grupo NO se pausa por
 *  liquidación (pasó con «España Todas AUTO», que vende cuero en liquidación
 *  y además FBA0103 y FBA0500 con ACOS del 9 %). */
function productoDelGrupo(adGroupId: string, anuncios: Anuncio[], cfg: Config) {
  const delGrupo = anuncios.filter((a) => a.adGroupId === adGroupId && cfg.productos[a.sku]);
  if (!delGrupo.length) return null;
  const lista = delGrupo.slice().sort((a, b) => b.coste - a.coste || b.clics - a.clics);
  const mezclado = delGrupo.some((a) => cfg.productos[a.sku].liquidacion) && delGrupo.some((a) => !cfg.productos[a.sku].liquidacion);
  return { sku: lista[0].sku, mezclado };
}

/** ultimosCambios: fecha del último cambio por keywordId, o por campaña con
 *  la clave "campana:<texto que contiene el nombre>" (cambios hechos a mano en
 *  la consola). finVentana: último día de los informes (AAAA-MM-DD).
 *  Una fila espera si su cambio es de hace menos de 72 h o si la ventana no
 *  tiene al menos 7 días de datos posteriores al cambio: con menos, el
 *  informe mide la configuración anterior, no la actual.
 *  exactasExistentes: palabras exactas de toda la cuenta (API de gestión),
 *  incluidas las de campañas sin datos en la ventana. */
export function decidir(
  filas: Fila[], terminos: Termino[], anuncios: Anuncio[], cfg: Config,
  hoy: string, ultimosCambios: Record<string, string> = {}, dias = 30,
  finVentana?: string, exactasExistentes: string[] = [],
): Resultado {
  const out: Propuesta[] = [];
  let sinJuicio = 0, enEspera = 0, excluidas = 0, sinProducto = 0;
  const excluida = (nombre: string) =>
    cfg.excluidas.some((e) => nombre.toUpperCase().includes(e.contiene.toUpperCase()) && hoy <= e.hasta);

  // Conversión por producto: pedidos ÷ clics de todos sus grupos.
  const grupo: Record<string, { sku: string; mezclado: boolean } | null> = {};
  for (const f of filas) if (!(f.adGroupId in grupo)) grupo[f.adGroupId] = productoDelGrupo(f.adGroupId, anuncios, cfg);
  for (const t of terminos) if (!(t.adGroupId in grupo)) grupo[t.adGroupId] = productoDelGrupo(t.adGroupId, anuncios, cfg);
  const skuGrupo: Record<string, string | null> = {};
  for (const k in grupo) skuGrupo[k] = grupo[k]?.sku ?? null;
  const limiteCambio = finVentana ? Date.parse(finVentana + "T23:59:59Z") - 7 * 864e5 : Infinity;
  const enEsperaFila = (keywordId: string, campana: string) => {
    const fechas = [ultimosCambios[keywordId]];
    for (const k in ultimosCambios) if (k.startsWith("campana:") && campana.toUpperCase().includes(k.slice(8).toUpperCase())) fechas.push(ultimosCambios[k]);
    return fechas.some((d) => d && ((Date.parse(hoy) - Date.parse(d)) < 72 * 3600e3 || Date.parse(d) > limiteCambio));
  };
  const acum: Record<string, { clics: number; pedidos: number }> = {};
  for (const f of filas) {
    const s = skuGrupo[f.adGroupId];
    if (!s) continue;
    acum[s] ??= { clics: 0, pedidos: 0 };
    acum[s].clics += f.clics; acum[s].pedidos += f.pedidos;
  }
  const convProducto = (s: string) => {
    const a = acum[s], p = cfg.productos[s];
    if (a && a.clics >= 30 && a.pedidos > 0) return a.pedidos / a.clics;
    return p.conv ?? 0.1;
  };

  let gasto = 0;
  for (const f of filas) gasto += f.coste;
  gasto = c2(gasto);

  for (const f of filas) {
    if (f.estado.toUpperCase() !== "ENABLED") continue;
    if (excluida(f.campaignName)) { excluidas++; continue; }
    const sku = skuGrupo[f.adGroupId];
    if (!sku) { sinProducto++; continue; }
    const p = cfg.productos[sku];
    const conv = convProducto(sku);
    const base = { campaignId: f.campaignId, campaignName: f.campaignName, adGroupId: f.adGroupId, keywordId: f.keywordId, texto: f.texto, matchType: f.matchType, sku };
    const datos = { clics: f.clics, coste: f.coste, pedidos: f.pedidos, ventas: f.ventas, conv_producto: c2(conv * 100) / 100, dias };

    if (p.liquidacion && conv < 0.05 && !grupo[f.adGroupId]!.mezclado) {
      out.push({ ...base, tipo: "pausar", antes: f.puja, despues: null, motivo: `${sku} está en liquidación y convierte ${pct(conv)} (< 5 %): la publicidad no liquida`, datos });
      continue;
    }
    if (enEsperaFila(f.keywordId, f.campaignName)) { enEspera++; continue; }

    const minClics = Math.ceil(2 / conv);
    const juzgable = f.clics >= minClics || (f.pedidos === 0 && f.coste > p.contribucion);
    if (!juzgable) { sinJuicio++; continue; }
    if (f.puja == null) { sinJuicio++; continue; }

    if (f.pedidos === 0) {
      if (f.coste > 2 * p.contribucion) {
        out.push({ ...base, tipo: "pausar", antes: f.puja, despues: null, motivo: `${f.clics} clics y ${f.coste.toFixed(2)} € sin venta: más de dos contribuciones (${(2 * p.contribucion).toFixed(2)} €)`, datos: { ...datos, min_clics: minClics } });
      } else {
        const nueva = Math.max(arriba(f.puja * 0.8), cfg.pujaMinima);
        if (nueva < f.puja) out.push({ ...base, tipo: "bajar", antes: f.puja, despues: nueva, motivo: `${f.clics} clics sin venta (mínimo para juzgar: ${minClics}); −20 %`, datos: { ...datos, min_clics: minClics } });
      }
      continue;
    }

    const convFila = f.clics >= minClics ? f.pedidos / f.clics : conv;
    const pvp = f.unidades > 0 ? f.ventas / f.unidades : p.pvp;
    const pvpSinIva = pvp / (1 + cfg.iva);
    const maxPuja = pvpSinIva * convFila * p.acos;
    const acos = f.ventas > 0 ? f.coste / f.ventas : Infinity;
    const d2 = { ...datos, acos: c2(acos * 100) / 100, acos_objetivo: p.acos, conv_fila: c2(convFila * 1000) / 1000, pvp: c2(pvp), puja_max: c2(maxPuja), min_clics: minClics };

    if (acos > p.acos && f.puja > maxPuja) {
      const nueva = Math.max(arriba(f.puja * 0.8), arriba(maxPuja), cfg.pujaMinima);
      if (nueva < f.puja) out.push({ ...base, tipo: "bajar", antes: f.puja, despues: nueva, motivo: `ACOS ${pct(acos)} por encima del ${pct(p.acos)}; puja máxima ${maxPuja.toFixed(2)} €`, datos: d2 });
    } else if (acos < p.acos && convFila >= 0.10 && f.puja < maxPuja) {
      const nueva = Math.min(abajo(f.puja * 1.2), abajo(maxPuja));
      if (nueva > f.puja) out.push({ ...base, tipo: "subir", antes: f.puja, despues: nueva, motivo: `ACOS ${pct(acos)} por debajo del ${pct(p.acos)} y conversión ${pct(convFila)}; techo ${maxPuja.toFixed(2)} €`, datos: d2 });
    }
  }

  // Campañas por encima del equilibrio.
  const camp: Record<string, { nombre: string; clics: number; coste: number; pedidos: number; ventas: number; porSku: Record<string, number>; filas: Fila[] }> = {};
  for (const f of filas) {
    if (f.estado.toUpperCase() !== "ENABLED" || excluida(f.campaignName)) continue;
    const s = skuGrupo[f.adGroupId];
    if (!s) continue;
    const c = (camp[f.campaignId] ??= { nombre: f.campaignName, clics: 0, coste: 0, pedidos: 0, ventas: 0, porSku: {}, filas: [] });
    c.clics += f.clics; c.coste += f.coste; c.pedidos += f.pedidos; c.ventas += f.ventas;
    c.porSku[s] = (c.porSku[s] ?? 0) + f.coste + 1e-9;
    c.filas.push(f);
  }
  for (const [cid, c] of Object.entries(camp)) {
    const sku = Object.entries(c.porSku).sort((a, b) => b[1] - a[1])[0][0];
    const p = cfg.productos[sku];
    if (p.liquidacion) continue;
    const conv = convProducto(sku);
    const minClics = Math.ceil(2 / conv);
    const equilibrio = p.contribucion / p.pvp;
    const acos = c.ventas > 0 ? c.coste / c.ventas : Infinity;
    const juzgable = c.clics >= minClics || c.coste > (c.pedidos + 1) * p.contribucion;
    if (!juzgable || acos <= equilibrio) continue;
    // Dentro de una campaña que pierde no se sube nada.
    for (let i = out.length - 1; i >= 0; i--) if (out[i].campaignId === cid && out[i].tipo === "subir") out.splice(i, 1);
    const yaPropuestas = new Set(out.filter((x) => x.campaignId === cid).map((x) => x.keywordId));
    const datosC = { campana_clics: c.clics, campana_coste: c2(c.coste), campana_pedidos: c.pedidos, campana_ventas: c2(c.ventas), campana_acos: acos === Infinity ? null : c2(acos * 100) / 100, equilibrio: c2(equilibrio * 1000) / 1000, min_clics: minClics, dias };
    for (const f of c.filas) {
      if (yaPropuestas.has(f.keywordId) || f.puja == null || enEsperaFila(f.keywordId, f.campaignName)) continue;
      const nueva = Math.max(arriba(f.puja * 0.8), cfg.pujaMinima);
      if (nueva < f.puja) out.push({ campaignId: cid, campaignName: c.nombre, adGroupId: f.adGroupId, keywordId: f.keywordId, texto: f.texto, matchType: f.matchType, sku,
        tipo: "bajar", antes: f.puja, despues: nueva,
        motivo: `Campaña «${c.nombre}»: ACOS ${acos === Infinity ? "sin ventas" : pct(acos)} por encima del equilibrio (${pct(equilibrio)}); −20 %`, datos: datosC });
    }
  }

  // Términos de búsqueda.
  const exactas = new Set([...filas.filter((f) => f.matchType.toUpperCase() === "EXACT").map((f) => f.texto), ...exactasExistentes].map((x) => x.trim().toLowerCase()));
  const cosechados = new Set<string>();
  for (const t of terminos) {
    if (excluida(t.campaignName)) continue;
    if (enEsperaFila(t.keywordId, t.campaignName)) continue;
    const sku = skuGrupo[t.adGroupId];
    if (!sku) continue;
    const p = cfg.productos[sku];
    const conv = convProducto(sku);
    const minClics = Math.ceil(2 / conv);
    const mt = t.matchType.toUpperCase();
    const term = t.termino.trim().toLowerCase();
    const base = { campaignId: t.campaignId, campaignName: t.campaignName, adGroupId: t.adGroupId, keywordId: t.keywordId, texto: term, matchType: mt, sku };
    const datos = { clics: t.clics, coste: t.coste, pedidos: t.pedidos, ventas: t.ventas, min_clics: minClics, dias };
    if (t.pedidos === 0 && mt !== "EXACT" && (t.clics >= minClics || t.coste > p.contribucion)) {
      out.push({ ...base, tipo: esASIN(term) ? "negativa_asin" : "negativa_exacta", motivo: `«${term}»: ${t.clics} clics y ${t.coste.toFixed(2)} € sin venta`, datos });
    } else if (t.pedidos >= 2 && !esASIN(term) && !exactas.has(term) && !cosechados.has(sku + "|" + term)) {
      cosechados.add(sku + "|" + term);
      out.push({ ...base, tipo: "cosechar", motivo: `«${term}»: ${t.pedidos} pedidos en ${t.clics} clics y no existe como exacta`, datos });
    }
  }

  const topeVentana = cfg.topeMensual * dias / 30;
  if (gasto > topeVentana) {
    out.push({ tipo: "tope", motivo: `Gasto de ${gasto.toFixed(2)} € en ${dias} días, por encima del tope de ${topeVentana.toFixed(2)} €`, datos: { gasto, tope: topeVentana, dias } });
  }

  return { propuestas: out, sinJuicio, enEspera, excluidas, sinProducto, gasto };
}
