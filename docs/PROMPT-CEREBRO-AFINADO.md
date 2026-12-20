# Prompt maestro · afinar el Cerebro Seller (8 mejoras) · noche del 19 al 20-dic-2026

Encargo de Juancho (20-dic, 00:29): «crea un prompt maestro para Code y que lo haga todo esta noche, de principio a fin. Las 8 cosas, impléntalas y afina este cerebro. Adelante». Respondes en español y las preguntas llevan «¿…?». Trabajas solo, sin preguntar: nadie va a contestar hasta mañana. Si algo bloquea, lo anotas y sigues con lo siguiente. Lo que necesite a Juancho (aprobar una fusión, un permiso de Amazon, una suscripción) lo dejas preparado y se lo pides al final.

## 0 · Contexto que tienes que saber antes de tocar nada

**Qué es.** Aresstore vende en amazon.es (solo España) con dos marcas: Vehilex (paños FBA0500, ASIN B0DJCCM1D6) y 18KOra (pulsera FBA0103, ASIN B0D7CSXHQJ, y otras pulseras). El 19-dic se montó el **Cerebro Seller**: Operativo (pasada diaria y ciclo semanal), Producto (mensual) e Investigador (días 1 y 15), con memoria y aprendizaje. Hoy la cuenta pierde dinero (−15 a −198 €/mes antes de fijos); objetivo aprobado: 500 €/mes de beneficio.

**Dónde vive todo.**
- Repositorio: `Juancho-BackToWin/aresstore-seller-hub` (añádelo con add_repo, acceso push, y clónalo). Lee primero `docs/METODO.md` y el `CLAUDE.md` o `README.md` si los hay. La app se compila con `bash build.sh`; **toda entrega lleva `index.html` y `sw.js` compilados** (Vercel no compila). Producción: https://aresstore-seller-hub.vercel.app
- Supabase `gestion-arestora`, proyecto `hqmshjjhzwkuumoiksou` (conector de Supabase: execute_sql, apply_migration, deploy_edge_function). SQL nuevo, además de aplicado, va al repo en `servidor/sql/012_…`, `013_…`.
- Manual del cerebro: documento del proyecto **`seller-hub/CEREBRO-SELLER.md`** (herramienta Projects). Normas: `seller-hub/NORMAS-NEGOCIO.md`, `seller-hub/AGENTES.md`, `seller-hub/PRECIOS-Y-LIQUIDACION.md`, `seller-hub/METODO.md`, `seller-hub/AGENTE-6-SELECCION-PRODUCTO.md`. Léelos enteros antes de empezar.
- Tablas: `amz_recomendaciones` (bandeja; columnas cerebro, metrica, valor_antes, ventana_hasta, resultado, puntuacion, evaluada_en, explicacion, requiere_ok; estados válidos propuesta, decidida, ejecutada, aprobada, rechazada, caducada, alerta, informe, descartada, lanzamiento, traspasado), `amz_aprendizajes`, `amz_playbook` (fiabilidad, validacion, decisiones, revisar_antes), vista `amz_cerebro_progreso`, `amz_ventas_linea` (precio sin IVA = (ingreso + iva) / 1,21: hay ventas con IVA 0), `amz_pedidos_api`, `amz_inventario_foto`, `amz_costes`, `amz_gastos_fijos`, `amz_config`, `amz_documentos`, `amz_ingestas`, `amz_publicidad_dia` (VACÍA). Funciones: `amz_pl_unidad`, `amz_evaluar_candidato` (P&L de producto, probada), `amz_panel_*` con `amz_exigir_titular()`, `amz_panel_cerebro()`, `amz_panel_decidir()`.
- Vista del Hub: `src/29-zcerebro.js` (vista «Cerebro»), prueba `tests/cerebro.test.js` (Playwright, navegador en `/opt/pw-browsers/chromium`). Datos en vivo: `src/29-vivo.js`.
- Función de anuncios: `servidor/supabase/functions/amz-ppc/` (`index.ts` con `?accion=crear|leer|decidir`, `motor.ts` puro; pruebas `tests/ppc-*.test.js`). Ads API: token en `https://api.amazon.co.uk/auth/o2/token`, API `https://advertising-api-eu.amazon.com`, refresh token en Vault vía `ads_leer_secreto`. **Solo el perfil ES `1795970401039006`**. Los perfiles de «De Tela On Line» **no se tocan nunca**: filtra siempre `accountInfo.name = 'ARESSTORE SELLER'`.
- Tareas programadas del cerebro (cámbialas con update_trigger, sin borrarlas): diaria `trig_01C835DAtt6By1BpfnQqPdT4` (Sonnet), semanal `trig_017PwN9GqY1N8b4Gyq2myGx6` (Opus, lunes 09:37), producto `trig_01NmwCjZKEjKKd35xDhoXTBB` (día 5), investigador `trig_01CtfAECsQy5Qook4PwwNHpd` (días 1 y 15). Recordatorio del contraste de anuncios: `trig_01V6D5AK1TUvma5GSSPyHpve` (22-ene).
- Tareas antiguas de un solo uso en la sesión de TEC12, que tocan anuncios y precios: «Informe semanal Aresstore 21-dic» `trig_01Riu2JA8jBx6u1ASeJYRYSM` (se reprograma cada lunes hasta el 12-ene y aplica en la consola), «revisar libro mayor» `trig_01QEi1U8ahwNA6DYeEgjm6Sf` (24-dic) y «Libro mayor por país» `trig_01TbKybtNbRpp4DDtZAN6ubk` (23-dic). Están ligadas al ordenador: su prompt no se puede cambiar desde aquí, pero sí activarlas o desactivarlas y cambiarles el nombre.

**Reglas que no se saltan.**
- METODO: ningún número sin verificar. Cada función nueva lleva pruebas con la aritmética hecha a mano en el comentario y **se ve fallar sin el arreglo** (las dos direcciones). Nada de presentar estimado como medido.
- Nada fuera de amazon.es. Nada que incumpla políticas de Amazon. Nunca datos de compradores. Nunca contraseñas ni la carpeta «OTROS DIRECCIÓN».
- **Esta noche no se escribe nada real en Amazon.** La escritura por la Ads API se construye, se prueba en seco y se deja en modo «sombra»; se activa solo tras el contraste del 22-ene o con el OK de Juancho.
- Juancho trabaja sin terminal. Todo lo que tenga que hacer él va con pasos numerados y enlaces directos.
- Una fusión a `main` puede bloquearla el modo automático. Si pasa, deja la PR abierta, verde y lista, y pídeselo al final.

## 1 · Arreglo previo (hazlo primero)

El prompt del ciclo semanal llama a `amz-ppc` con un cuerpo `{"paso": …}`. Es incorrecto: es `POST …/functions/v1/amz-ppc?accion=crear` (luego `leer` y `decidir`), con la cabecera `x-recolector-key`. Corrígelo cuando reescribas los prompts (punto 10).

## 2 · Las ocho mejoras, en este orden

### Mejora 1 · Manos sin huecos, con límites en el código y botón de pausa
- `amz-ppc` gana `?accion=aplicar`: lee las propuestas abiertas de `modulo='ppc_agente'` (o las del cerebro con `datos.ppc`) y las aplica por la Ads API (Sponsored Products v3: pujas de palabras y objetivos, negativas, estado de palabras; presupuestos de campaña).
- **Límites en el código, no en el texto:** puja ±20 % como máximo por cambio y nunca por debajo de 0,02 €; 72 h entre cambios del mismo objetivo (lee la última aplicación en `amz_recomendaciones` y `ppc_cambios_manuales`); presupuesto de campaña +30 % por semana como máximo; gasto del mes nunca por encima del tope de `amz_config` 'ppc_productos' (250 €/mes ahora); solo el perfil ES; nada sobre la campaña REPOSICION hasta el 11-ene-2027. Cada cambio se registra con valor anterior y nuevo, y pasa la fila a 'ejecutada' con `explicacion` llana.
- **Modos** en `amz_config` clave `cerebro_modo`: `{"ppc":"sombra"}` (por defecto: calcula y registra lo que haría, sin escribir) o `"activo"`. Y **botón de pausa**: clave `cerebro_pausa` (`true` para todo: ni aplica ni decide). En la vista «Cerebro» del Hub: interruptor de pausa y el modo de cada mano, con funciones `amz_panel_*` solo para el titular. Juancho puede pausar; pasar a «activo» desde el Hub requiere confirmación escrita en la pantalla.
- Pruebas: motor de aplicación puro (`aplicador.ts` o dentro de `motor.ts`) con casos a mano, incluidos uno que intenta +35 % (debe quedarse en +20 %), uno a las 48 h (debe esperar) y uno que pasaría el tope de gasto (debe parar). Velas fallar sin los límites.
- Pide la escritura real en seco: lista las campañas del perfil ES por la API y comprueba que el filtro de cuenta funciona. Ninguna llamada de escritura real.
- Tareas que se solapan: **no las borres.** Deja la cadena «Informe semanal» activa hasta el 12-ene (es la mano manual hasta entonces), pero desactiva `trig_01QEi1U8ahwNA6DYeEgjm6Sf` y `trig_01TbKybtNbRpp4DDtZAN6ubk` solo si su trabajo lo cubre ya el cerebro; si no lo cubre, déjalas. Explica lo que hayas hecho en una fila del Hub.
- Para cubrir el hueco del 12 al 22-ene: el ciclo semanal, mientras `cerebro_modo.ppc` sea «sombra», deja las decisiones de anuncios como `requiere_ok` con el texto exacto de lo que hay que cambiar en la consola, para que Juancho lo apruebe y lo aplique quien él diga, o lo active.
- Permisos de SP-API (Listings, Precios, Análisis de marcas) en revisión desde el 26-nov: prepara para Juancho los pasos exactos para reclamarlos (dónde, qué escribir) como fila `requiere_ok`.

### Mejora 2 · Las notas las pone el código
- Función `amz_evaluar_decision(id)`: mide la métrica de la fila antes y después del cambio con ventanas fijas (por defecto 28 días antes y 28 después, sin contar los últimos 7 por la atribución), ajusta por temporada con el mismo periodo del año anterior cuando exista, y devuelve puntuación −2…+2 **solo si hay muestra suficiente** (mínimo de unidades o clics por métrica, a fijar y documentar). Si no la hay: resultado 'no_concluyente', puntuación null, y no genera aprendizaje.
- Métricas mínimas soportadas: unidades por día de un SKU, contribución por unidad, ACOS y TACOS de un producto, conversión (cuando haya tráfico, mejora 4) y cobertura.
- Si la decisión no consta como aplicada (estado distinto de 'ejecutada' o 'aprobada' aplicada), la evaluación da 'no_aplicada' y no puntúa.
- Los prompts del cerebro dejan de puntuar «a ojo»: llaman a la función y copian su resultado.
- Pruebas a mano: una mejora clara, un empate, una muestra insuficiente, una decisión no aplicada y un caso de temporada (abril frente a marzo) que sin el ajuste daría una falsa mejora.

### Mejora 3 · Los cálculos al código
Funciones o vistas probadas: `amz_cobertura_sku()` (con la regla de la foto de inventario ES más reciente y el ritmo de 30 días; puedes partir de `amz_panel_cobertura`), `amz_tacos_producto(desde, hasta)`, `amz_clasificar_skus()` (mantener ≥ 15 % neto tras publicidad / optimizar 5-15 % / dejar de reponer < 5 % / liquidar sin ventas o cobertura > 12 meses; CEREBRO-SELLER §1 ter) y `amz_brecha_cartera()` (fijos vigentes, contribución medida de los últimos 3 meses y la brecha hasta el objetivo aprobado en la fila 215). Precio sin IVA = (ingreso + iva) / 1,21. Pruebas en las dos direcciones; una de ellas debe caer si se usa el ingreso sin corregir el IVA.

### Mejora 4 · Los datos que faltan
- **Gasto diario de anuncios:** `amz-ppc` (o una función nueva) pide el informe diario de campañas SP por la Ads API y llena `amz_publicidad_dia`. Prográmalo con pg_cron como el recolector (mira `servidor/sql/002_recolector_cron.sql` y `007_finanzas_cron.sql`).
- **Tráfico y conversión por ficha:** informe `GET_SALES_AND_TRAFFIC_REPORT` por la Reports API (`amz-informes`). Si devuelve que falta un permiso, no lo rodees: déjalo preparado, registra el error y pon en la fila de permisos (mejora 1) qué permiso hace falta.
- **Competencia:** tabla `amz_competencia_foto` (fecha, asin_propio, asin, título, precio, valoración, reseñas, posición en la búsqueda, fuente). La llena el ciclo semanal leyendo las páginas públicas de amazon.es de 5 competidores por producto (sin automatizar raspados con curl). Deja el paso en el prompt semanal.
- Fijos: `amz_gastos_fijos` dice 470 €/mes; desde enero son ≈ 245 € **estimado** (sin Marosa). Añade la fila nueva desde el 1-ene-2027 marcada como estimada y deja a Juancho una fila `requiere_ok` para confirmarla con Finutive.

### Mejora 5 · Plazos en las decisiones de Juancho
- Columnas `plazo date` y `si_no_responde text` en `amz_recomendaciones`. Toda fila `requiere_ok` lleva plazo y la acción por defecto, **siempre la más segura y nunca gastar dinero ni comprar por silencio**.
- La pasada diaria aplica la acción por defecto cuando vence el plazo y lo explica en el Hub.
- La vista «Cerebro» enseña el plazo y la acción por defecto de cada decisión pendiente.

### Mejora 6 · Robustez
- Copia del manual en `amz_documentos` (clave `manual/CEREBRO-SELLER.md`) y de las normas (`manual/NORMAS-NEGOCIO.md`). Los prompts leen el proyecto y, si falla, la copia. Cada vez que el manual cambie, la sesión que lo cambie actualiza la copia (déjalo escrito en el manual).
- Ninguna tarea depende de una sola ejecución: si una falla, la siguiente recoge lo pendiente (filas con `ventana_hasta` vencida, plazos vencidos).
- Revisa los modelos: diaria en Sonnet; semanal, producto e investigador en Opus. No cambies modelos sin motivo escrito.

### Mejora 7 · Datos de mercado para el Cerebro de Producto
- En la vista «Cerebro», un botón «Subir exportación» (CSV de Product Opportunity Explorer, Keepa o Helium 10) que guarda el fichero en `amz_documentos` con clave `mercado/<fuente>/<fecha>/<nombre>` por una función `amz_panel_subir_documento` solo para el titular, con límite de tamaño y sin datos de compradores.
- Una guía corta en el Hub de cómo descargar la exportación de Product Opportunity Explorer (Seller Central → Crecimiento → Product Opportunity Explorer).
- Fila `requiere_ok` para Juancho: Keepa (≈ 19 €/mes) sí o no, con lo que aporta.

### Mejora 8 · Fuentes fiables cerradas
- Tabla `amz_fuentes` (dominio, nivel ∈ oficial_amazon, experto, agencia, prensa; nota). Siembra: sellercentral.amazon.es, sell.amazon.com, sell.amazon.es, advertising.amazon.com, developer-docs.amazon.com, ec.europa.eu, eur-lex.europa.eu, boe.es, agenciatributaria.es (oficiales) y las de los expertos de referencia (Helium 10, My Amazon Guy, DataDive, Libertad Virtual, jordiob.com, Jungle Scout como herramienta). El Investigador solo da `fiabilidad` alta a esas; lo demás entra como `sin_contrastar`. Tarifas, políticas y leyes: solo fuente oficial.

## 3 · Al final

9. **Manual.** Actualiza `seller-hub/CEREBRO-SELLER.md` (Projects, con `edits`): §5 manos y modos, §3 bis notas por código y «no concluyente», §1 bis plazos, §10 datos nuevos, fuentes cerradas. Registro de cambios con fecha.
10. **Prompts de las cuatro tareas** (update_trigger, una por una; si una llamada no consta, repítela): que usen las funciones nuevas en vez de calcular, `?accion=` en amz-ppc, plazos y acción por defecto, pausa y modo, competencia semanal, copia del manual como respaldo, fuentes cerradas. Conserva lo que ya dicen sobre explicación llana, `requiere_ok`, estados válidos y límites.
11. **Hub.** Compila (`bash build.sh`), pasa `tests/cerebro.test.js` ampliado, `tests/vivo.test.js`, `tests/hub.test.js`, `tests/pwa.test.js` y las de PPC. Rama nueva, PR con resumen. Intenta fusionarla; si el modo automático lo bloquea, déjala lista.
12. **Verificación real.** Simula la sesión del titular en SQL (como se hizo el 19-dic: `set_config('request.jwt.claims', …)` + `set local role authenticated` dentro de una transacción con `rollback`) y comprueba cada función de panel nueva. Ejecuta una vez `amz_evaluar_decision` sobre las filas reales vencidas y `amz_clasificar_skus()` y `amz_brecha_cartera()` sobre datos reales; si un número no cuadra con lo que dice el manual (por ejemplo, contribución de −15 a −198 €/mes en ago-dic), averigua quién está mal antes de seguir.
13. **Informe para Juancho.** Una fila en `amz_recomendaciones` (modulo='cerebro', estado='informe', `explicacion` llana de lo que ha cambiado y qué gana él) y otra por cada cosa que le espera (`requiere_ok`, con plazo). Y un push: «Seller: cerebro afinado (N de 8 hechas). Te esperan: <lo que sea>, en el Hub.» Máximo 200 caracteres.

Termina con 6 líneas: qué mejoras quedaron hechas y probadas, cuáles a medias y por qué, PR y si está fusionada, qué se ha visto fallar sin el arreglo, qué espera a Juancho y el siguiente paso.
