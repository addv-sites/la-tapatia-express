# Guía paso a paso — configurar Google Sheets + Apps Script

Esto es lo único que falta para que todo el sitio funcione de verdad (hoy corre con `data/catalog.json` estático y gates que dicen "backend aún no configurado"). Son ~20-30 min la primera vez.

Los nombres de hoja y de columna de aquí abajo salieron directo de `apps-script/Code.gs` (se extrajeron del código, no se redactaron a mano) — si algún día cambias un campo en el código, esta guía puede desalinearse; el código siempre manda.

## Paso 1 — Crear el Google Sheet

1. En la cuenta de Google que será dueña del proyecto (ver `project_state.md` — quedó definido que es la cuenta de ADDV), entra a [sheets.google.com](https://sheets.google.com) → **Hoja de cálculo en blanco**.
2. Nómbralo `La Tapatía Ahogadas — Base de Datos` (o el nombre que prefieras, no importa para el código).
3. Crea **9 pestañas** (clic derecho en la pestaña inferior → Insertar hoja), con estos nombres **exactos**, mayúsculas incluidas:

```
CATALOGO
PEDIDOS
SUCURSALES
CONFIG
STAFF
DRIVERS
CLIENTES
LOG
INCIDENCIAS
```

## Paso 2 — Encabezados de cada hoja

En la **fila 1** de cada pestaña, pega esta lista de columnas (una por celda, en este orden — usa "Pegado especial → Solo valores" si copias desde aquí para que no se pegue formato de markdown).

### `CATALOGO`
```
product_id	category_id	category	name	short_description	description	price	image	active	featured	sort_order	tags	options	extras	branch_id	requiresValidation
```
Después de crear los encabezados, **carga el menú real** copiando los productos de `data/catalog.json` (están ahí como ejemplo/placeholder, todos con `requiresValidation = TRUE` porque los precios de `buildClaude.md` no están confirmados por el negocio todavía). `active` y `requiresValidation` son casillas TRUE/FALSE.

### `PEDIDOS`
```
order_id	created_at	customer_name	customer_phone	customer_email	items	subtotal	delivery_fee	driver_payout	total	notes	order_type	delivery_address	delivery_zone	delivery_lat	delivery_lng	cash_denomination	branch_id	status	driver_id	driver_lat	driver_lng	driver_ping_at	delivery_token	delivery_token_status	source	whatsapp_sent	internal_notes	reject_reason	promo_applied	driver_payment_status	address_reference	payment_method	payment_reference	payment_status	payment_proof_url
```
`delivery_token`/`delivery_token_status` son del link de reparto sin login ("Generar link de reparto" en Gestión de Pedidos) — se llenan solos, no captures nada a mano.
`driver_payout` es lo que gana el repartidor por ese envío (tarifario de km calculado al crear el pedido) — se conserva aunque `delivery_fee` quede en 0 por una promo de envío gratis, porque el repartidor igual hizo el viaje.
Se llena sola — el sitio escribe aquí en cada pedido. No captures nada a mano salvo que quieras crear un pedido de prueba.

### `SUCURSALES`
```
branch_id	name	address	phone	whatsapp	google_maps_url	active	latitude	longitude	schedule
```
Carga **una fila** con la sucursal Morelia:
- `branch_id`: `morelia-san-juanito` (debe coincidir exacto con `branchId` en `src/config/site.js`)
- `address`: `Av. San Juanito Itzicuaro 171, Arboledas de Valladolid, Morelia, Michoacán, México.`
- `latitude` / `longitude`: **necesarias para que funcione la tarifa de envío por zona** — el sistema calcula distancia desde aquí. Búscalas en Google Maps (clic derecho sobre el punto exacto → aparecen las coordenadas) y pégalas como número (ej. `19.7300`, no texto).
- `active`: `TRUE`

### `CONFIG`
```
delivery_enabled	delivery_tariff_table	delivery_extra_km_cost	delivery_max_km	delivery_whatsapp_number	legal_entity_name	terms_version	promo_enabled	promo_orders_threshold	bank_account_name	bank_account_bank	bank_account_number	admin_session_warning_minutes
```
`delivery_whatsapp_number` es el WhatsApp del servicio de reparto externo — ahí se mandan los links de "Generar link de reparto". Se edita desde `/admin/config-envio/` (pestaña Repartidores). `promo_enabled`/`promo_orders_threshold` son del sistema de promociones automáticas (envío gratis cada N pedidos entregados seguidos) — se editan desde `/admin/clientes/`. `bank_account_*` son los datos para recibir pagos por transferencia (titular, banco, CLABE o tarjeta) — se editan desde `/admin/config-envio/` (pestaña Pago) y **nunca** se mandan por el `config.read` público; solo se exponen vía `config.readFull` (STAFF), al crear un pedido por transferencia, o mientras ese pago siga pendiente.
`legal_entity_name` y `terms_version` alimentan `/legal/` (Aviso de Privacidad + Términos) y el modal de aceptación del checkout — mientras `legal_entity_name` esté vacío, la página legal muestra un aviso de "dato pendiente de configurar" en vez de inventar un nombre. Sube `terms_version` (ej. de `2026-10-05-v1` a `2026-11-01-v2`) cada vez que cambies el texto legal para que se vuelva a pedir aceptación a todos los clientes.
**Importante:** esta hoja necesita **una fila de datos ya creada** (fila 2) antes de usar el admin — si la dejas vacía, `config.update` truena con "Hoja CONFIG sin fila de datos". Llena una fila con valores iniciales (los puedes ajustar después desde `/admin/config-envio/`), por ejemplo:
```
TRUE	[{"km":1,"cost":40},{"km":2,"cost":45},{"km":3,"cost":50}]	10	30
```
`delivery_tariff_table` es un **JSON** (texto plano en una sola celda): un arreglo de `{"km":N,"cost":M}`, uno por cada kilómetro completo. Se edita cómodamente desde `/admin/config-envio/` (tabla con botón "Agregar escalón") — no hace falta tocar el JSON a mano salvo para la carga inicial. `delivery_extra_km_cost` aplica a distancias más allá del último km de la tabla; `delivery_max_km` es la distancia tope — pasándola, el sitio no ofrece entrega a domicilio para esa dirección.

`admin_session_warning_minutes` (numérico, ej. `10`): minutos antes de que expire el idToken de Google (~1h, lo fija Google) en los que el panel admin muestra un aviso con cuenta regresiva y botón "Seguir conectado". Se edita desde `/admin/config-envio/` → pestaña Sesión. Si la celda está vacía, el frontend usa 10 por default.

> **Si ya tenías la versión anterior de esta hoja** (columnas `delivery_zone_1_km_max`, `delivery_zone_1_cost`, `delivery_zone_2_*`, `delivery_zone_3_*`): bórralas y agrega las 3 columnas nuevas de arriba en su lugar — es un reemplazo, no conviven ambos esquemas.

### `STAFF`
```
email	name	active
```
Una fila por persona del restaurante con acceso al admin (catálogo + pedidos). `email` debe ser exactamente la cuenta de Google con la que esa persona va a iniciar sesión. `active` en `TRUE` para que tenga acceso — cámbialo a `FALSE` (no borres la fila) para revocarle acceso sin perder el historial.

### `DRIVERS`
```
email	name	active
```
Igual que STAFF pero para repartidores. El `email` de aquí es el mismo valor que se usa como `driver_id` al asignar un pedido desde el gestor — **deben coincidir exacto**.

### `CLIENTES`
```
email	name	phone	address	address_reference	address_lat	address_lng	marketing_opt_in	accepted_terms_version	accepted_terms_at	promo_consecutive_orders	promo_free_delivery_credits	created_at	updated_at
```
Se llena sola cuando un cliente se registra con Google en el sitio o en el checkout. No captures nada a mano. `address_lat`/`address_lng` son el pin confirmado en el mapa la última vez que pidió — permiten mostrar su dirección como "ya guardada" sin volver a geocodificar. `accepted_terms_version`/`accepted_terms_at` registran su aceptación del aviso legal; `promo_consecutive_orders`/`promo_free_delivery_credits` son del sistema de promociones automáticas.

### `LOG`
```
timestamp	actor_email	action	entity	entity_id	before	after
```
Auditoría automática — se llena sola en cada escritura del admin.

### `INCIDENCIAS`
```
timestamp	order_id	driver_email	reason	resolved	reporter_type	reporter_email	photos	resolution	resolved_by	resolved_at	order_snapshot
```
`reporter_type` es `driver` o `cliente`. `photos` es un JSON array de URLs (vacío si no se adjuntó ninguna) — las fotos de reportes de cliente siempre llegan en WebP, comprimidas en el navegador antes de subir, máx. 200KB cada una.
`order_snapshot` es JSON con los datos del pedido al momento de reportar (`created_at`, `order_type`, `delivery_address`, `items`, `total`, `customer_name`, `customer_phone`) — así el admin conserva el historial del pedido y el teléfono del cliente aunque la fila en `PEDIDOS` se borre después.
Se llena sola cuando un repartidor o un cliente reporta una incidencia. `resolution`/`resolved_by`/`resolved_at` se llenan desde `/admin/incidencias/` cuando el staff la marca como resuelta.

## Paso 3 — Desplegar Apps Script

1. En el mismo Google Sheet: menú **Extensiones → Apps Script**.
2. Borra el contenido de `Code.gs` que abre por default y pega **todo** el contenido de [`apps-script/Code.gs`](../apps-script/Code.gs) de este repo tal cual — no hace falta llenar ningún ID a mano: como el script vive dentro de este Sheet (lo abriste desde su menú Extensiones), `ss_()` lo detecta solo con `getActiveSpreadsheet()`. Repetir este paso en cada redespliegue no requiere tocar nada arriba del archivo.
3. Guarda (ícono de disco o Ctrl+S).
4. **Desplegar → Nueva implementación** (ícono de engrane → "Aplicación web"):
   - Descripción: `v1`
   - Ejecutar como: **Yo** (tu cuenta)
   - Quién tiene acceso: **Cualquier usuario**
5. Autoriza los permisos que pida (acceso a Sheets, a URL externas para Nominatim/verificación de token — son los que el propio código necesita, revísalos antes de aceptar si quieres, están descritos en `docs/apps-script-contract.md`).
6. Copia la **URL de la aplicación web** que te da al terminar (termina en `/exec`).

## Paso 4 — Crear el OAuth Client ID de Google (para el botón "Iniciar sesión con Google")

1. Ve a [Google Cloud Console](https://console.cloud.google.com/) con la misma cuenta.
2. Crea un proyecto (o usa uno existente de ADDV).
3. **APIs y servicios → Pantalla de consentimiento OAuth**: tipo "Externo", llena nombre de la app y correo de soporte. No hace falta publicarla fuera de modo "Prueba" mientras solo STAFF/DRIVERS/ADDV la usen (agrégalos como "usuarios de prueba" si Google lo pide en ese modo).
4. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo de aplicación: **Aplicación web**
   - Orígenes de JavaScript autorizados: agrega `http://localhost:8099` (para pruebas locales) y la URL real de GitHub Pages una vez que la tengas (`https://addv-sites.github.io`)
5. Copia el **Client ID** (termina en `.apps.googleusercontent.com`).

## Paso 5 — Conectar todo en el código

Edita `src/config/site.js`:

```js
appsScript: {
  webAppUrl: 'PEGA_AQUI_LA_URL_DEL_PASO_3.7'
},
googleClientId: 'PEGA_AQUI_EL_CLIENT_ID_DEL_PASO_4.5',
```

Guarda, haz commit y push (o solo prueba local primero — no hace falta desplegar a GitHub Pages para probar en `localhost`).

## Paso 6 — Verificación funcional (checklist)

Con `npm run serve` corriendo local, en este orden:

- [ ] **Sitio público** (`/`, `/menu/`): el catálogo carga desde `data/catalog.json` (snapshot) — para probar que también lee de Sheets en vivo, corre `node scripts/build-snapshot.mjs` y confirma que trae los productos reales que cargaste en el Paso 2.
- [ ] **Checkout de invitado**: agrega un producto, llena el formulario, envía — debe aparecer una fila nueva en `PEDIDOS` con folio `#TA-0001` antes de abrir WhatsApp.
- [ ] **Checkout con entrega a domicilio**: repite con "A domicilio" y una dirección real de Morelia — `delivery_zone`, `delivery_fee`, `delivery_lat`, `delivery_lng` deben llenarse solos en la fila de `PEDIDOS` (usa una dirección real, la geocodificación tarda ~1s por la política de Nominatim).
- [ ] **Registro de cliente**: en el checkout, usa la invitación "Continuar con Google" — debe aparecer una fila nueva en `CLIENTES`.
- [ ] **`/admin/catalogo/`**: inicia sesión con un email que SÍ esté en `STAFF` con `active=TRUE` — debe entrar. Prueba con un email que NO esté en la hoja — debe mostrar "No autorizado".
- [ ] **Editar precio**: cambia un precio en el admin, confirma que se actualiza en `CATALOGO` y aparece una fila nueva en `LOG`.
- [ ] **`/admin/pedidos/`**: el pedido de la prueba de checkout debe aparecer en la columna "Por Confirmar". Dale "Aceptar" → pasa a "En Cocina" en `PEDIDOS.status`.
- [ ] **`/admin/config-envio/`**: cambia una tarifa, guarda, recarga la página — debe persistir (confirma que la fila 2 de `CONFIG` cambió).
- [ ] **`/cuenta/rastreo/`**: busca el pedido de prueba con su folio + el teléfono que usaste — debe mostrar el estado correcto.
- [ ] **`/cuenta/perfil/`** y **`/cuenta/historial/`**: inicia sesión con la misma cuenta del checkout — debe ver el perfil guardado y el pedido en el historial.
- [ ] **`/repartidor/`**: agrega tu email a `DRIVERS`, asigna manualmente un `driver_id` (= tu email) a un pedido en estado `listo` directo en la hoja `PEDIDOS` (no hay UI de asignación en el admin todavía, ver pendientes en `project_state.md`) — debe aparecer como tu ruta activa.
- [ ] **`/analitica/panel/`**: inicia sesión con un correo `@addv.mx` — debe entrar y mostrar los KPIs con datos reales de las pruebas anteriores. Con un correo de otro dominio, debe rechazar.

Si algo de esto falla, revisa primero la consola del navegador (F12) y los "Registros de ejecución" del editor de Apps Script — ahí aparece el error real del lado del servidor.
