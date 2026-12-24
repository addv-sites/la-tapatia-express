# Historial comprimido — La Tapatía Ahogadas

## 2026-09-22 — Bugfixes post-despliegue + asignación de repartidor

**Pedido:** revisar por qué la sesión se trabó (comando roto de sesión previa dejó archivos basura tipo `({`, `.flex-col.swp` en el repo — se borraron, no había proceso colgado real). Luego dos bugs reportados: barra de navegación inferior ausente en "Visítanos", y sesión de Google que no persistía en admin (pedía login en cada cambio de página).

**Diagnóstico y fix:**
- `ubicacion/index.html` nunca tuvo el `<nav>` fijo inferior que sí existe en Home/Menú — se agregó con las mismas rutas relativas.
- `src/js/auth-gate.js` guardaba el idToken en `sessionStorage` pero `renderGate()` nunca lo releía al montar — repintaba el botón de Google en cada navegación. Se agregó lectura + validación de `exp` antes de mostrar el gate.
- Verificado en navegador real (Chrome vía claude-in-chrome): nav visible y funcional en Visítanos; sesión restaurada sin repintar botón (probado con token simulado, rechazado correctamente por backend al no ser válido — confirma que el flujo de restauración funciona).
- Commit `ef95f75`.

**Siguiente pedido:** "qué más falta implementar" → se repasó `project_state.md`, se corrigió que OAuth Client ID y Apps Script Web App YA estaban desplegados y probados (el doc decía "pendiente", estaba desactualizado) — actualizado. Pendiente real más next: asignación de repartidor desde el Kanban de admin/pedidos.

**Asignación de repartidor (segmento nuevo):**
- Análisis: backend ya tenía `order.assignDriver` completo (Code.gs) pero sin forma de listar repartidores activos para un selector, y sin UI en el Kanban.
- Crítica aplicada: el selector de repartidor solo debe aparecer en pedidos `order_type === 'delivery'` (no en "para llevar").
- Propuesta visual aprobada por el usuario: selector de repartidor apilado sobre el botón "Finalizar y Entregar", en tarjetas de la columna "Listo / En Reparto".
- Implementado:
  - `apps-script/Code.gs`: nueva acción `action_driverList_()` (lee hoja `DRIVERS`, filtra `active`), wireada como `driver.list` (rol STAFF).
  - `docs/apps-script-contract.md`: documentada la nueva acción.
  - `src/js/admin-pedidos.js`: carga `driver.list` al iniciar sesión, agrega `<select>` de repartidor (con opción "Sin asignar" + lista, preselecciona `driver_id` actual) solo para pedidos de domicilio en estado `listo`/`en_reparto`; al cambiar, llama `order.assignDriver` de inmediato (sin botón aparte), revierte visualmente si falla.
- Verificación: sintaxis JS validada (`node --check`); layout de la tarjeta (select apilado + botón, sin overlap) verificado visualmente en navegador con un harness HTML temporal (creado y borrado, no forma parte del repo) usando el CSS/sprite reales del proyecto.
- **Pendiente de que el usuario haga:** repegar `apps-script/Code.gs` actualizado en el editor de Apps Script real y volver a desplegar — el backend en vivo todavía no tiene `driver.list` hasta que se haga ese paso manual (no se puede probar el flujo end-to-end contra el backend real hasta entonces).

## 2026-10-05 — Notificaciones, dirección rehecha, UX de promociones

**Implementado** (varios commits en una sola sesión, ya resumida en detalle en `project_state.md`):
- Vibración + campanada más rica en cambios de estado; campana extendida a contacto/ubicación/páginas de cuenta (`9130fec`, `ae71929`).
- Rehace dirección del checkout: calle+número separados, botón "Buscar" explícito, `order.create` usa el pin ya confirmado en vez de re-geocodificar texto, onboarding con vista fija para quien ya tiene dirección guardada (`8906f42`).
- Autoguardado en switches de admin (envío domicilio, promociones) + tarjeta de sellos visual en el perfil del cliente (`ee74da8`), indicador/filtro "Con envío gratis" en CRM (`68cb613`).
- Esta misma sesión ya traía las 5 features grandes documentadas aparte (solo-recoger, tarifario por km, legal, reparto sin login, promociones).

**Pendiente:** repegar `Code.gs` — toca `order.create`, config de envío, promociones.

## 2026-12-01/02 — Auditoría de seguridad + fix crash repartidor + mejoras de dirección

**Pedido:** el repartidor reportó que abrir el link mágico de reparto por WhatsApp trababa la app.

**Diagnóstico y fix:** `renderMap()` reinicializaba Leaflet sobre el mismo contenedor en cada refresco — el error se disfrazaba como "link no disponible". Se aprovechó para auditar todo el proyecto: 9 hallazgos de seguridad/robustez corregidos (token no expone fila completa del pedido, precios siempre resueltos server-side, un repartidor ya no puede tocar pedidos ajenos, texto de cliente sanitizado contra inyección de fórmulas, XSS almacenado corregido con `html-escape.js` nuevo, polling avisa si el token muere, mensajes de error claros si falta una columna en el Sheet, lock anidado removido, rate-limit en geocodificación). Commit `f61c3e9`. Fix rápido después: `deliveryWhatsapp` numérico tronaba `.replace` (`ea6c9d0`).

**Implementado después, misma racha:** sugerencias de dirección con colonia/precisión + modo guiado con GPS (`b98b74d` + e2e `7ea2536`); arreglo de 9 fallas preexistentes de la suite e2e, 27/27 passing (`8eb6e47`); buscador+mapa+GPS en Mi Cuenta con `address_lat`/`address_lng` reales, 30/30 (`3719f19`); estados idle/loading/ready del mapa + lupa de búsqueda, 32/32 (`a734704`); placeholder de dirección ya no usa una dirección real de ejemplo (`3c4243f`).

**Pendiente:** repegar `Code.gs` (los fixes de seguridad viven ahí).

## 2026-12-07 — Fix Total en $0

**Pedido:** el cliente veía $0 en Subtotal/Total justo después de confirmar el pedido, encima del panel de éxito que sí traía el total correcto.

**Diagnóstico y fix:** `currentOrderType()` en scope distinto al de las funciones que calculaban el total — tronaban en silencio dentro de una promesa sin manejar. Se separó la vista de carrito (ocultable) del panel de éxito, que ahora trae su propio desglose comida+envío+total. `order.create` regresa `subtotal`. e2e nueva cubre pickup y domicilio de punta a punta. Commit `ac14207`.

## 2026-12-10 — Rechazo de pedidos, envío de cortesía, reportes de cliente, pagos a repartidor

Sesión grande, varios commits:
- Admin separa bloques Cliente/Repartidor en la card de pedido (`04a9208`); `/repartidor/d/` desglosa cobro/entrega/ganancia en una sola tarjeta (`2668331`).
- Rastreo con desglose de precio, historial con badges de status y link desde la campana, admin gana **rechazo de pedidos con motivo real** (`767c780`); historial rediseña pedido activo como tarjeta en vivo (`37af59c`).
- **Feature grande (`5efc733`):** status `rechazado`, envío de cortesía (banner + aviso al repartidor + control de pagos pendientes en `/admin/pagos-repartidor/`), tarjeta de sellos en CRM, y **primera versión del reporte de incidencia del cliente** con fotos WebP ≤512KB — esto es lo que se vuelve el panel de Incidencias completo el 21 de diciembre.
- Fix de dirección duplicada al elegir sugerencia + snapshot de `address_reference` para el repartidor (`280de20`); checkout homologado a un solo campo de búsqueda igual que el perfil (`f55ea8b`).

**Pendiente:** repegar `Code.gs` — toca `reject_reason`, pagos a repartidor, incidencias, referencia de dirección.

## 2026-12-12/16 — Ganancia de repartidor desde tarifario, forma de pago, fixes de UI

- Fix de espaciado en formulario de dirección (`fdde9eb`); `driver_payout` calculado del tarifario por km en vez de comisión fija global, persiste bajo promo de envío gratis (`d659bb1`).
- Home con layout de escritorio congruente con `/menu/` (`5f5d22c`); botón "Guardar mi seguimiento" vía `navigator.share()` (`21c1a48`).
- Fix de scroll-spy de categorías cortas que nunca se resaltaban (`453d597`); **forma de pago efectivo/transferencia** obligatoria con referencia, datos bancarios y confirmación "Ya pagué" (`00d745e`); fix de orden de columnas al escribir `PEDIDOS` (`48c83a5`, bug real que habría mezclado `total`/`driver_payout`/`delivery_token*` en cada pedido nuevo).

**Pendiente:** repegar `Code.gs` (forma de pago agrega `config.readFull` + columnas bancarias) y llenar datos bancarios reales en el admin.

## 2026-12-20 — Limpieza de imágenes/branding/analítica + cuenta regresiva de pago

Sesión de varios fixes + una feature grande:
- Límite de imagen unificado (WebP 500KB en catálogo/comprobante/incidencias) (`517f0e4`); fix contador de pedidos activos no excluía rechazados (`61a3933`); fix mojibake en nombre con acentos del JWT de Google (`97f8fd6`); Open Graph/Twitter image al compartir link (`e0f5234`); favicon/íconos reemplazados por la mascota real (`001c027`); comprobante de pago se borra al cerrar pedido + fotos de catálogo bajan a 200KB (`cc6a0aa`); top clientes suma invitados + top 5 productos en analítica (`3b777c1`); spinner de "guardando" en catálogo (`a07bc03`); mapa de calor reemplazado por burbujas numeradas (`bb1bbd4`); fix pastillas de categoría hardcodeadas (`bea9852`).
- **Feature grande (`5b0b4fd`):** cuenta regresiva real de pago pendiente visible en rastreo y pantalla de éxito, con auto-cancelado a los 10 min sin comprobante (`checkPaymentTimeouts`, trigger de tiempo cada 5 min, setup manual con `setupPaymentTimeoutTrigger`).

**Pendiente:** repegar `Code.gs` y correr `setupPaymentTimeoutTrigger` una vez desde el editor.

## 2026-12-21 — Panel de Incidencias en el admin

**Pedido:** "falta en el admin, cuando el cliente reporta un problema con un pedido, no se ve nada donde se le pueda dar seguimiento o responderlo."

**Análisis:** `action_clientIncidentReport_`/`action_incidentReport_` ya guardaban en la hoja `INCIDENCIAS` desde el 10 de diciembre, pero no existía ninguna acción de lectura ni UI — el reporte se quedaba invisible en el Sheet.

**Implementado:**
- Backend: `incident.list` (STAFF) e `incident.resolve` (STAFF, nota real del staff).
- `admin/incidencias/` nueva + tarjeta/badge en el dashboard. Tarjeta: folio, reportero, motivo, fotos, botón WhatsApp (si hay teléfono) y "Marcar resuelto" (popover de texto libre).
- Commit `9fbbade`.

**Fix de seguimiento mismo día:** usuario mandó captura mostrando que para `#TA-0057` (reportado vía link de reparto ya expirado) no aparecía teléfono ni nada del pedido — el cruce con `PEDIDOS` era en vivo y ese pedido ya no estaba. Se agregó `order_snapshot` (JSON: nombre, teléfono, qué pidió, dirección, total) guardado al momento del reporte — sobrevive aunque se borre el pedido después. Botón "Ver pedido" expandible. De paso, límite de fotos de incidencia bajado de 500KB a 200KB (pedido explícito del usuario, mismo límite que catálogo). Commit `ec4c0a1`.

**Limitación:** las incidencias viejas de `#TA-0057` no tienen snapshot — si el pedido ya se borró, ese teléfono específico ya no se puede recuperar (no se inventa).

**Pendiente:** ninguno — usuario ya repegó `Code.gs` y agregó la columna `order_snapshot`, confirmado en producción.

## 2026-12-24 — Mapa a la sucursal en app repartidor + geocodificación híbrida con Google (en curso)

**Pedido 1:** la app repartidor abre mapa a la dirección de entrega pero no a la de recolección (sucursal).
- 6 propuestas visuales (artifact), usuario eligió **Propuesta 6** (enlace discreto "Ver ruta a la sucursal"). `repartidor/d/index.html` + `reparto-link.js`. Commit `1e6b456`.

**Pedido 2:** captura real del buscador de direcciones (Nominatim/OSM) fallando — "algunas no las encuentra, otras no las toma" — pidió evaluar Google Maps con operabilidad tipo Uber.
- Análisis con costos reales de Google Maps Platform (verificados contra fuente oficial, no inventados: 10k/mes gratis por API, luego $5/1000 Geocoding y $2.83/1000 Autocomplete) + riesgo de ToS (contenido de Places no puede mostrarse cerca de un mapa no-Google como el Leaflet actual) + hueco de seguridad real: `geo.search`/`geo.reverseGeocode` eran públicas por GET con `sessionId` rotable por el cliente, sin protección real.
- Usuario eligió alternativa **C (híbrida acotada)**: Google solo para texto→lat/lng, Leaflet/OSM se queda dibujando el pin. Pidió hacerlo en dos pasos.
- [x] **Paso 1 (hecho y desplegado):** `geo.search`/`geo.reverseGeocode` ya solo por POST, límite por sesión 20→10/min, + techo global nuevo de 600/6h independiente del `sessionId` (`checkGlobalRateLimit_`). Commit `daee263`, ya repegado en Apps Script.
- [ ] **Paso 2 (no iniciado) — bloqueado en el usuario:** falta crear el proyecto de Google Cloud con facturación, habilitar Geocoding API + Places API (New), y configurar **cuota diaria dura** en Cloud Console (no solo alerta) antes de escribir una sola línea de código de este paso. Después falta decidir dónde vive la API key y cómo separar la UI de predicciones de texto del mapa Leaflet por el tema de ToS.

**Pendiente:** usuario crea la cuenta/proyecto de Google Cloud con facturación + cuotas duras — sin eso, el paso 2 no arranca.
