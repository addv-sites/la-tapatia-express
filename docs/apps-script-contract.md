# Contrato de datos — Google Sheets + Apps Script

Este documento es el contrato compartido que usan las 6 superficies del proyecto
(sitio público, admin catálogo, admin pedidos, portal cliente, analítica ADDV,
app repartidor) para hablar con la misma fuente de datos. El código real del
Apps Script Web App vive en `apps-script/Code.gs` (se pega tal cual en el editor
de script.google.com al desplegar — no corre en GitHub Pages).

## Principios

- Apps Script es la única capa de escritura. El frontend nunca escribe
  directo a Sheets.
- Toda request de escritura (y las de lectura restringida) llevan un
  `idToken` de Google Sign-In. Apps Script lo verifica criptográficamente
  (`https://oauth2.googleapis.com/tokeninfo` o librería equivalente) — nunca
  confía en un email que mande el cliente sin verificar.
- Autorización por rol, revalidada en **cada** request (nunca cacheada del lado cliente):
  - `STAFF` → hoja `STAFF` (admin catálogo + admin pedidos)
  - `DRIVERS` → hoja `DRIVERS` (app repartidor)
  - `ADDV` → dominio del email termina en `@addv.mx` (panel analítica)
  - Cliente → cualquier email verificado, sin whitelist (portal cliente, CRM)
- Concurrencia: toda escritura que genera folio o modifica una fila existente
  usa `LockService.getScriptLock()` (timeout corto + 1 reintento).
- Zona horaria del proyecto Apps Script: `America/Mexico_City`.
- Rate limit: máx. 5 escrituras de pedido/minuto por sesión (`CacheService`);
  se rechaza cualquier submit a <1.5s de cargada la página (patrón bot).

## Endpoints (Web App: `doGet` / `doPost`)

Todas las requests son `POST` con JSON `{ action, idToken, payload }`, excepto
lecturas públicas del catálogo que pueden ir por `GET ?action=...` sin token.

| action | Método | Auth | Descripción |
|---|---|---|---|
| `catalog.read` | GET | ninguna | Catálogo activo, usado por el build-time snapshot (GitHub Action) |
| `config.read` | GET | ninguna | Config pública (tarifas de envío por zona, `delivery_enabled`, mensajes) — **nunca** incluye `bank_account_*`, aunque esos campos vivan en la misma fila de CONFIG |
| `config.readFull` | POST | STAFF | Config completa, incluye `bank_account_*` — la usa `/admin/config-envio/` (pestaña Pago) para precargar el formulario |
| `config.update` | POST | STAFF | Actualiza cualquier campo de la fila única de CONFIG (tarifas por zona, comisión repartidor, datos bancarios, etc.) |
| `order.create` | POST | ninguna (cliente puede ser invitado) | Crea fila `pendiente` en `PEDIDOS`, regresa folio. Exige `payload.payment_method` (`efectivo`\|`transferencia`) — sin eso, rechaza el pedido. Si es `transferencia`, genera `payment_reference` (el folio sin símbolos, ej. `TA0066`), guarda `payment_status: 'pendiente'`, y regresa los datos bancarios (`bank_account_*`) en la misma respuesta — único momento en que se exponen fuera de `config.readFull`/`order.trackingRead` |
| `order.reportPayment` | POST | ninguna (folio + teléfono como llave, igual que `order.trackingRead`) | Cliente sube la captura de su transferencia (`payload.proof_base64Data`, `payload.proof_mime_type`: solo `image/webp`, máx 500KB — toda imagen que sube el sitio sigue esta misma regla) — sin captura no pasa de `pendiente`. Sube la imagen a Drive, guarda `payment_proof_url`, y recién entonces pasa `payment_status` a `reportado`. A partir de ahí ni esta acción ni `order.trackingRead` vuelven a regresar los datos bancarios de ese pedido. El admin no puede Aceptar el pedido hasta ver la captura. Invocable tanto desde la pantalla de "pedido creado" como desde `/cuenta/rastreo/` (misma llave folio+teléfono) — el cliente puede volver a subir el comprobante aunque haya cerrado la pestaña original |
| `order.updateStatus` | POST | STAFF o DRIVERS | Avanza status del pedido. `status: 'rechazado'` (admin rechaza un pendiente, botón "Rechazar") acepta además `payload.reject_reason` (`saturados`/`por_cerrar`/`agotado`/`otro`, elegido por el staff — nunca inventado) que se guarda en `PEDIDOS.reject_reason` y arma el mensaje de la campana del cliente |
| `driver.myOrders` | POST | DRIVERS (filtra por su propio email como `driver_id`) | Pedidos activos asignados a este repartidor (`listo`/`en_reparto`) |
| `driver.myDeliveries` | POST | DRIVERS | Entregas completadas por este repartidor (historial + base de ganancias) |
| `order.delete` | POST | STAFF | Borra un pedido `pendiente`/`abandonado` no concretado |
| `order.assignDriver` | POST | STAFF | Asigna `driver_id` a un pedido listo para despacho |
| `driver.list` | POST | STAFF | Lista repartidores activos (`email`, `name`) de la hoja `DRIVERS`, para el selector de asignación en el Kanban |
| `order.trackingRead` | GET | ninguna (folio + teléfono como clave de acceso) | Estado + última posición GPS para el portal cliente. Incluye `created_at` (para la cuenta regresiva de pago pendiente) y `reject_reason` (motivo si el pedido fue rechazado o cancelado, incluida la cancelación automática por timeout de pago) |
| `order.listMine` | POST | Cliente (filtra por su propio email verificado) | Historial de pedidos del portal cliente |
| `client.getProfile` | POST | Cliente (su propio email) | Trae perfil guardado (dirección, teléfono) para precargar checkout/perfil |
| `driver.pingLocation` | POST | DRIVERS | Actualiza lat/lng/timestamp del repartidor en ruta |
| `catalog.readAll` | POST | STAFF | Catálogo completo (incluye inactivos) para el admin |
| `catalog.updatePrice` / `catalog.approvePrice` / `catalog.toggleAvailability` | POST | STAFF | Admin catálogo |
| `catalog.toggleFeatured` | POST | STAFF | Marca/quita un platillo de "Antojos" (`featured`, columna de `CATALOGO`). Máx. 3 activos / mín. 1 — valida en servidor además del botón del admin |
| `catalog.updateDetails` | POST | STAFF | Edita nombre/categoría/precio/descripción corta de un platillo existente en un solo request (botón "Editar" del admin) |
| `driver.listAll` | POST | STAFF | Lista completa de `DRIVERS` (activos e inactivos) para la tarjeta "Repartidores" del admin — `driver.list` sigue siendo solo-activos para el selector del Kanban |
| `driver.create` | POST | STAFF | Da de alta un repartidor nuevo (`email`, `name`) en `DRIVERS`, `active: true` por default |
| `driver.toggleActive` | POST | STAFF | Activa/desactiva un repartidor sin borrar su fila (conserva historial de entregas) |
| `catalog.seed` | POST | STAFF | Carga productos (`payload.products`, mismo shape que `data/catalog.json`) a la hoja `CATALOGO`, ignora los `product_id` que ya existen — no duplica |
| `catalog.create` | POST | STAFF | Da de alta un platillo nuevo (`name`, `category_id`, `category`, `price`, opcional `short_description`/`description`/`image`). Genera `product_id` slug desde el nombre (agrega sufijo `-2`, `-3`... si ya existe), `requiresValidation: true` |
| `catalog.uploadPhoto` | POST | STAFF | Sube una foto (`payload.base64Data`, solo `image/webp`, máx 500KB) a Drive en `laTapatia/imagenes/catalogo/` (crea la ruta si falta), la hace pública por link, y actualiza la columna `image` de `CATALOGO` |
| `order.list` | POST | STAFF | Lista pedidos (opcionalmente filtrada por `status`) para el gestor/KDS — se llama por polling cada 10-15s |
| `driverPayments.list` | POST | STAFF | Pedidos ya entregados donde el negocio le debe el envío aparte al repartidor: `promo_applied=true` (cortesía) o `payment_method=transferencia` + `order_type=delivery` (ya pagado en línea, sin efectivo que entregar) — para `/admin/pagos-repartidor/`. Regresa también `promo_applied`/`payment_method` para que el frontend muestre el motivo. Un `driver_id` vacío significa que se entregó por link sin repartidor dado de alta en `DRIVERS`; el frontend lo agrupa aparte |
| `order.driverPaymentUpdate` | POST | STAFF | Marca `driver_payment_status` (`pendiente`/`pagado`) de un envío puntual que el negocio le debe al repartidor |
| `client.upsertProfile` | POST | Cliente (su propio email) | Crea/actualiza `CLIENTES`, guarda dirección/teléfono |
| `client.optInMarketing` | POST | Cliente | Guarda consentimiento explícito (LFPDPPP) |
| `incident.report` | POST | DRIVERS | Escribe en hoja `INCIDENCIAS` |
| `client.incidentReport` | POST | Cliente (su propio email, valida que el pedido sea suyo) | Reporte de un problema sobre un pedido puntual, con hasta 4 fotos (`payload.photos`, WebP ≤200KB cada una — el navegador del cliente comprime antes de mandar; el servidor repite el límite). Guarda una snapshot del pedido (`order_snapshot`) para no depender de que la fila en `PEDIDOS` siga existiendo |
| `incident.list` | POST | STAFF | Lista `INCIDENCIAS` completa. El detalle del pedido (`order`, `customer_name`, `customer_phone`) sale de `order_snapshot` guardado al reportar — solo para filas viejas sin snapshot se cruza en vivo contra `PEDIDOS` por `order_id` como respaldo. No resueltas primero, luego más reciente primero. Para `admin/incidencias/` |
| `incident.resolve` | POST | STAFF | Marca una fila de `INCIDENCIAS` como resuelta (identificada por `order_id` + `timestamp`), guarda `resolution` (nota real del staff), `resolved_by`, `resolved_at` |
| `analytics.read` | POST | ADDV (`@addv.mx`) | Agregados geoespaciales/CRM ya calculados server-side (KPIs, por zona, top clientes, demanda por hora, puntos de mapa) — nunca manda el histórico crudo completo al cliente. `payload.range`: `today` / `week` / `30d` (default) / `all` (sin filtro de fecha, para ver el histórico completo desde el primer pedido) |
| `campaign.sendEmail` | POST | STAFF o ADDV | Envío vía `MailApp`/`GmailApp` (cuota gratuita de la cuenta) |
| `geo.search` | GET/POST | ninguna | Forward geocoding con hasta 5 resultados (`label`, `lat`, `lng`, `cp`, `colonia`, `precise`), usado en vivo por la barra de búsqueda del mapa de checkout — distinto de `order.create`, que solo geocodifica 1 resultado al confirmar |
| `client.listAll` | POST | STAFF | Directorio completo de `CLIENTES` + estadísticas (`orders`, `spend`, `last_order_at`) calculadas desde `PEDIDOS`, para `admin/clientes/` |
| `client.orders` | POST | STAFF | Historial de pedidos (máx. 20, más reciente primero) de un cliente puntual por `email`, para el panel de detalle de `admin/clientes/` |

## Hojas de Google Sheets

### `CATALOGO`
`product_id, category_id, category, name, short_description, description, price, image, active, featured, sort_order, tags, options, extras, branch_id, requiresValidation`

### `PEDIDOS`
`order_id (folio #TA-0001), created_at, customer_name, customer_phone, customer_email (opcional), items (JSON con snapshot de precio), subtotal, delivery_fee (lo que paga el cliente por envío — 0 si promo_applied), driver_payout (lo que gana el repartidor por el envío, calculado del tarifario de km al crear el pedido — se conserva aunque promo_applied ponga delivery_fee en 0, porque el repartidor igual recorrió la distancia), total, notes, order_type (pickup|delivery|mostrador), delivery_address, delivery_zone (Z1|Z2|Z3), delivery_lat, delivery_lng (geocodificados una sola vez al crear el pedido, usados por el mapa de calor de analítica), cash_denomination (opcional), branch_id, status, driver_id (opcional), driver_lat, driver_lng, driver_ping_at, source, whatsapp_sent, internal_notes, reject_reason (opcional, solo cuando status = rechazado), promo_applied (bool, true si el envío de este pedido se cubrió con un crédito de la tarjeta de sellos), driver_payment_status ('' | pendiente | pagado — solo aplica cuando promo_applied=true: el negocio, no el cliente, le debe driver_payout a quien entregó), address_reference (opcional — lo que el cliente escribió en el checkout, invitado o logueado; si inició sesión también se guarda en su perfil para precargarlo la próxima vez), payment_method (efectivo|transferencia, obligatorio), payment_reference (folio sin símbolos, ej. TA0066 — solo si payment_method=transferencia), payment_status ('' | pendiente | reportado — solo aplica a transferencia), payment_proof_url (captura de la transferencia subida por el cliente, jpg/png — vacío hasta que reporta el pago)`

Enum `status`: `pendiente → confirmado → en_cocina → listo → en_reparto → entregado`, ramas `cancelado` / `abandonado` / `rechazado`.

### `SUCURSALES`
`branch_id, name, address, phone, whatsapp, google_maps_url, active, latitude, longitude, schedule`

### `CONFIG`
`delivery_enabled, delivery_zone_1_km_max, delivery_zone_1_cost, delivery_zone_2_km_max, delivery_zone_2_cost, delivery_zone_3_km_max, delivery_zone_3_cost, promotions, messages, schedules, contact, social, seo, whatsapp, default_branch, bank_account_name, bank_account_bank, bank_account_number`

`bank_account_*` son los datos para recibir transferencias (titular, banco, CLABE o tarjeta) — se editan desde `/admin/config-envio/` (pestaña Pago) y **nunca** viajan por `config.read` público, solo por `config.readFull` (STAFF), `order.create` (al crear un pedido por transferencia) y `order.trackingRead` (mientras el pago siga pendiente).

### `STAFF` / `DRIVERS`
`email, name, role, active, branch_id (opcional para STAFF v1, sin scoping todavía)`

### `CLIENTES`
`email, name, phone, address, address_reference, marketing_opt_in, created_at, updated_at`

### `LOG` (auditoría)
`timestamp, actor_email, action, entity, entity_id, before, after`

### `INCIDENCIAS`
`timestamp, order_id, driver_email (vacío si lo reportó el cliente), reason, resolved, reporter_type (driver|cliente), reporter_email, photos (JSON array de URLs, vacío si no aplica), resolution (nota real del staff al resolver, vacío mientras resolved=false), resolved_by (email STAFF), resolved_at, order_snapshot (JSON: created_at, order_type, delivery_address, items, total, customer_name, customer_phone — tomado de PEDIDOS al momento de reportar, sobrevive si el pedido se borra después)`

## Geocodificación

Nominatim (OpenStreetMap) desde Apps Script (server-side, respeta 1 req/seg,
User-Agent identificado, resultados cacheados en `CacheService` 6h para no
re-geocodificar la misma consulta dos veces). Nunca Google Geocoding API
(tiene costo).

**CP → colonia: catálogo SEPOMEX estático, no Nominatim.** Primer intento
fue resolver colonias contra Nominatim en vivo (`geo.colonias`, ya
retirado) — en la práctica casi nunca regresaba nada, porque OpenStreetMap
casi no tiene colonias mexicanas etiquetadas con código postal. Se
reemplazó por `data/cp-colonias-morelia.json`: 141 CPs / ~1040 colonias de
Morelia, bajados directo del exportador oficial de SEPOMEX
(`correosdemexico.gob.mx/SSLServicios/ConsultaCP/CodigoPostal_Exportar.aspx`,
formato TXT, municipio Morelia) el 2026-10-03. Es un archivo estático que el
cliente carga una sola vez (`fetch`), sin pasar por Apps Script ni por
Nominatim — instantáneo y sin límite de 1 req/seg. El dataset no trae
coordenadas; al elegir una colonia se llama `geo.search` con el nombre para
centrar el mapa de forma aproximada. Aviso de la fuente: "gratuito para uso
particular, no está permitida su comercialización ni distribución a
terceros" — se usa solo para esta función interna del checkout, nunca se
expone ni redistribuye el catálogo como tal. Para regenerar el archivo tras
una actualización de SEPOMEX: repetir la descarga TXT de Michoacán desde esa
misma página, filtrar `D_mnpio == "Morelia"` y agrupar por `d_codigo`.

## Backups

Trigger diario (`time-driven trigger`) copia el spreadsheet completo a una
carpeta de Drive, rotando las últimas 30 copias.

## Auto-cancelación por falta de comprobante de pago

Pedido por transferencia (`payment_method='transferencia'`) que sigue
`payment_status='pendiente'` y `status='pendiente'` pasados
`PAYMENT_TIMEOUT_MINUTES` (10 min) desde `created_at` se cancela solo:
`status` pasa a `cancelado`, `reject_reason` queda con un mensaje fijo
explicando el motivo (visible al cliente vía `order.trackingRead`), y
cualquier comprobante ya subido a Drive se manda a la papelera (mismo
mecanismo que al cerrar un pedido normalmente).

Se dispara con un `time-driven trigger` cada 5 min (`checkPaymentTimeouts` en
`Code.gs`) — nunca cancela antes del minuto 10, puede tardar hasta ~5 min de
más según cuándo caiga el trigger. **Setup manual una sola vez** tras pegar
el archivo: correr `setupPaymentTimeoutTrigger` desde el editor de Apps
Script (dropdown "Ejecutar") — es idempotente, no duplica el trigger si se
vuelve a correr.
