# Estado del Proyecto — La Tapatía Ahogadas

Última actualización: 2026-12-21

## Qué existe hoy

- **Diseños completos** (exportes Stitch/AI, `code.html` + `screen.png` + `DESIGN.md` compartido) en 6 carpetas:
  - `design/` — sitio público (Home/Antojo)
  - `admin/administrador_de_precios_y_catalogo_la_tapatia_ahogadas/` — gestor de catálogo/precios/fotos
  - `admin/gestion_de_pedidos_comandas_en_vivo_la_tapatia_ahogadas/` — KDS de pedidos en tiempo real
  - `pc/` — portal cliente (pantalla "Rastreo En Vivo")
  - `analitica/` — panel BI geoespacial/CRM para ADDV
  - `reparto/` — app repartidor
- **Docs de especificación de negocio:** `buildClaude.md`, `stitch.md`, `seo.md`, `images_prompt.md` (raíz).
- **Ruflo inicializado** (orquestación multi-agente, `.claude-flow/`, `.mcp.json`, agentes/skills en `.claude/`).
- **agent-skills instalado** (25 skills en `.agents/skills/`).
- **Ningún código de producción escrito todavía** — cero HTML/CSS/JS/Apps Script fuera de los mockups de diseño.

## Pantallas de mockup que NO cubren todo el flujo (se extrapolan de `DESIGN.md`)

- Sitio público: solo Home tiene comp visual. Menú completo, Ubicación y Contacto dedicados se extrapolan del sistema de componentes ya documentado (`stitch.md`).
- Portal cliente: solo "Mi Pedido" (rastreo) tiene comp. Menú, Historial, Perfil se extrapolan.
- App repartidor: solo "Ruta Activa" tiene comp. Mis Entregas, Ganancias, Perfil se extrapolan.

## Decisiones tomadas (2026-09-21)

1. Stack: GitHub Pages + Google Sheets + Google Apps Script. Sin backend tradicional, sin Docker/VPS/DB propia.
2. Sin dominio propio — `usuario.github.io/repo`.
3. Autenticación: Google Sign-In en 4 niveles — STAFF (whitelist), cliente (abierto), ADDV (dominio `@addv.mx`), DRIVERS (whitelist). Verificación siempre server-side vía Apps Script (token, nunca email declarado por el cliente).
4. Flujo de pedido: el sitio escribe el pedido como `pendiente` en Sheets (folio simple `#TA-0001`) **antes** de abrir WhatsApp; folio va como primera línea del mensaje. Si no se concreta, se borra desde el gestor (borrado real, no soft-cancel, por instrucción explícita).
5. Envío a domicilio: sí existe. Tarifa **variable por zona/distancia** (Z1/Z2/Z3), editable desde el admin — no costo fijo único (se corrigió una contradicción inicial). **Superseded (2026-10-05):** las 3 zonas fijas Z1/Z2/Z3 se reemplazaron por un tarifario configurable km→costo (`resolveDeliveryTariff_`), con costo por km extra y distancia máxima de entrega — ver sección "Modo solo para llevar + tarifario de envío configurable".
6. App repartidor: se construye ahora, mismo patrón de arquitectura (Google Sign-In + hoja DRIVERS + Apps Script recibe GPS del navegador). Comisión: **monto fijo por entrega**, configurable desde admin. **Superseded (2026-12-12):** la ganancia del repartidor (`driver_payout`) ahora sale del mismo tarifario por km del envío, no de una comisión fija global — persiste aunque una promo ponga el envío en $0 para el cliente.
7. Mapas/geolocalización: OpenStreetMap + Leaflet + Nominatim — gratis, sin llave. Nunca Google Maps Platform (tiene costo). Se elimina cualquier promesa de "tráfico en vivo" real que no se pueda respaldar con datos verdaderos.
8. Multi-sucursal: `branch_id` en el esquema desde v1, pero lógica de una sola sucursal (Morelia) — no hay segunda sucursal confirmada todavía.
9. Dueño de la cuenta Google/Apps Script del proyecto: **ADDV** (Workspace ya existente — costo preexistente, no nuevo por este proyecto).
10. CRM: registro con Google Sign-In (cliente), invitación no-bloqueante a registrarse (nunca bloquea pedido de invitado), precarga de dirección guardada para clientes registrados, opt-in explícito + aviso de privacidad real (LFPDPPP) para campañas de marketing.
11. Campañas: correo vía `MailApp`/`GmailApp` de Apps Script (cuota gratuita aceptada para este volumen); WhatsApp masivo saliente **no** es viable sin backend/API de pago — descartado.
12. SEO: rutas reales por sección (no anclas `#`), catálogo servido por snapshot en build-time (GitHub Action) + revalidación silenciosa en cliente (para no romper LCP/PageSpeed).
13. PWA: instalable, botón dual (prompt real Android/desktop, modal instructivo iOS), sin push notifications (fuera de alcance v1, requeriría servidor).
14. Regla de costo: **cero costo incremental de herramientas** en esta fase (POC). Revisar antes de sugerir cualquier servicio de pago; queda para una eventual "versión robusta" futura.
15. Nomenclatura "bot de WhatsApp" de los mockups originales es incorrecta — se corrige en toda la UI: no hay bot conversacional, es captura desde el sitio + envío manual del cliente.

## Decisiones pendientes / por confirmar con el negocio

- Precios reales del menú (marcados `requiresValidation` hasta confirmación).
- Horarios, montos exactos de tarifas de envío por zona (Z1/Z2/Z3 son placeholders del mock, no confirmados).
- Redacción final del aviso de privacidad (LFPDPPP) — placeholder hasta validación legal.
- Segunda sucursal: ¿roadmap futuro confirmado o solo posibilidad?
- [x] Assets de marca reales — **resuelto (2026-12-20):** favicon/iconos PWA/apple-touch-icon reemplazados por la mascota real (chile con sombrero), generados desde `assets/img/mascot-source.png`.
- Revisión por abogado del texto de `/legal/` (aviso de privacidad + T&C) — implementado como punto de partida (2026-10-05), sigue sin validación legal real.

## Progreso de construcción

- [x] **Segmento 1 — Scaffolding** (2026-09-21): estructura de carpetas, `package.json`+Tailwind compilado (reemplaza el CDN de los mocks), `tailwind.config.js` con los tokens de `DESIGN.md`, `src/config/site.js` central, `docs/apps-script-contract.md` (contrato completo de endpoints/hojas), `apps-script/Code.gs` (implementación real: auth por token verificado, LockService, folios, geocodificación Nominatim, tarifas por zona), `src/js/api.js` + `src/js/auth.js` compartidos, PWA (`manifest.webmanifest`, `sw.js`, `offline.html`, íconos provisionales generados con Pillow — pendiente logo real), `robots.txt`/`sitemap.xml`, GitHub Action de build+deploy (`.github/workflows/deploy.yml`, snapshot best-effort vía `scripts/build-snapshot.mjs`), `data/catalog.json` con el menú de `buildClaude.md` (todo `requiresValidation: true`), `README.md`.
- [x] **Segmento 2 — Sitio público** (2026-09-21): `index.html` (Home), `menu/` (catálogo completo + carrito + checkout → WhatsApp con folio), `ubicacion/`, `contacto/`. Fuentes self-hosted (`assets/fonts/`, cero requests a Google Fonts), íconos SVG inline (`assets/icons/sprite.svg`, reemplaza Material Symbols), sin Tailwind CDN. Probado en navegador real (Chrome vía claude-in-chrome): las 4 páginas cargan sin errores de consola, catálogo se pinta desde `data/catalog.json`, carrito agrega/quita/calcula, toggle Para llevar/A domicilio muestra campo de dirección correctamente, botón "Instalar" aparece (Chrome sí soporta `beforeinstallprompt`). Servido localmente con `python -m http.server` en el puerto 8099 (8080 estaba ocupado por otro proyecto local).
  - **Bug encontrado y corregido durante la prueba:** varios elementos (modal de instrucciones iOS, selector de modalidad, campo de dirección) usaban el atributo nativo `hidden` junto con una clase de Tailwind que fija `display` (`flex`/`grid`) en el mismo elemento — el atributo nativo pierde contra la clase de autor sin importar el orden, así que se mostraban aunque debían estar ocultos. Se corrigió usando la clase `hidden` de Tailwind (no el atributo) alternada por JS en todos los casos afectados (`index.html`, `menu/index.html`, `src/js/pwa-install.js`, `src/js/menu-page.js`).
  - Pendiente de este segmento (no bloqueante): fotografía real de producto (hoy son placeholders SVG intencionales, nunca imágenes de comida falsas), portal cliente/admin aún no llaman a este flujo (eso es CLIENTES/Google Sign-In, parte de segmentos 3-4).
- [x] **Segmento 3 — Admin catálogo/precios + pedidos/KDS** (2026-09-21): `admin/catalogo/` (edición de precio en vivo, validar, disponibilidad), `admin/pedidos/` (Kanban Por Confirmar/En Cocina/Listo, polling 15s, aceptar/marcar listo/finalizar/eliminar), `admin/config-envio/` (pantalla nueva no incluida en el mock original, tarifas Z1/Z2/Z3 + comisión repartidor — avisado como desviación al agregarla). Gate de acceso compartido (`src/js/admin-auth.js`) con Google Identity Services + whitelist STAFF validada server-side. Acciones nuevas agregadas al contrato/backend que no estaban originalmente: `catalog.readAll`, `order.list`, `config.update`.
  - **Bug real encontrado y corregido en esta prueba:** el Service Worker (`sw.js`) usaba cache-first para CSS/JS del shell — en un sitio que se reconstruye seguido, dejaba a los visitantes atorados en una versión vieja del sitio indefinidamente (no solo un problema de dev). Se cambió a network-first con fallback a cache solo si no hay red; se subió `CACHE_NAME` a `v2` para invalidar el cache viejo de quien ya lo tenga instalado.
  - Verificado en navegador real: las 3 pantallas cargan sin errores de consola y muestran correctamente el estado "backend aún no configurado" (esperado, ya que Apps Script/Google Client ID siguen sin desplegarse). No se pudo probar el flujo autenticado real (login, guardar precio, mover pedido) por faltar esas credenciales — queda pendiente para cuando se despliegue Apps Script.
  - Pendiente de este segmento (no bloqueante, ya lo sabía el usuario): subida de fotografías HD, historial de auditoría visual (los datos ya se escriben en la hoja LOG, solo falta UI para leerlos), asignación de repartidor desde el Kanban.
- [x] **Segmento 4 — Portal cliente** (2026-09-22): `cuenta/rastreo/` (folio+teléfono, sin login, estados con timeline), `cuenta/perfil/` (Google Sign-In abierto, guarda nombre/teléfono/dirección/referencias + opt-in de marketing), `cuenta/historial/` (pedidos propios vía `order.listMine`). Se implementó completo el flujo de invitación no-bloqueante diseñado antes: invitación inline junto al campo de teléfono en checkout, y segunda invitación tras enviar el pedido — ninguna bloquea el pedido de invitado. Al iniciar sesión se precarga la dirección guardada (campos vacíos solamente, nunca sobreescribe lo que el cliente ya tecleó). `menu-page.js` ahora manda el `idToken` (si existe) a `order.create` para ligar el pedido a un email verificado server-side.
  - Acciones nuevas en backend: `order.listMine`, `client.getProfile`; `order.create` ahora deriva `customer_email` del token verificado (nunca de un campo declarado por el cliente).
  - Renombrado `admin-auth.js` → `auth-gate.js` / `LTA_ADMIN_AUTH` → `LTA_AUTH_GATE`: el componente de gate de sesión ya no es exclusivo de admin, lo reusa el portal cliente.
  - Ícono de cuenta agregado al header de Home y Menú, enlazando a `cuenta/perfil/`.
  - Verificado en navegador real: las 3 pantallas cargan sin errores; flujo completo de checkout probado de punta a punta (agregar productos, llenar formulario, enviar) — carrito se vacía, WhatsApp abre con mensaje correcto, estado de éxito muestra folio y link de seguimiento, búsqueda de rastreo muestra el error esperado sin backend desplegado.
  - Pendiente (no bloqueante): vincular retroactivamente un pedido de invitado a la cuenta si se registra en la invitación post-pedido (hoy solo guarda el perfil para el próximo pedido, no reetiqueta el que ya se envió).
- [x] **Segmento 5 — Analítica ADDV** (2026-09-22): `analitica/panel/` (real, en subcarpeta nueva ya que `analitica/` raíz la ocupa el mockup) — KPIs, mapa con Leaflet+OpenStreetMap (gratis, sin Google Maps), desglose por zona de envío, top clientes registrados, demanda por hora, exportar CSV, selector de rango (hoy/semana/30 días), gate por dominio `@addv.mx`.
  - **Corrección deliberada al mock:** el mock mostraba colonias con nombre inventado ("Arboledas de Valladolid", "Chapultepec Sur"...) — el sistema real no tiene esos nombres, solo zona de envío (Z1/Z2/Z3) calculada por distancia. Se reemplazó "colonias" por zona para no inventar datos geográficos que no existen.
  - Cambios de esquema/backend: `PEDIDOS` gana `delivery_lat`/`delivery_lng` (se geocodifican una sola vez al crear el pedido — antes no se guardaban, sin eso no había mapa real posible). Nueva acción `analytics.read` (rol ADDV) — calcula todo server-side, nunca manda el histórico crudo al cliente.
  - KPIs que el mock prometía pero se omitieron a propósito por no ser calculables honestamente con los datos que el sistema realmente guarda: "radio promedio de entrega" y "tiempo promedio de entrega" (no hay timestamp de entrega real, solo el status actual) — no se inventaron.
  - Verificado en navegador: Leaflet carga bien, sin errores de consola, gate "backend aún no configurado" correcto. No se pudo probar el render con datos reales (requiere Apps Script desplegado + cuenta @addv.mx real).
- [x] **Segmento 6 — App repartidor** (2026-09-22): `reparto/app/` (Ruta Activa: pedido asignado, GPS real vía `watchPosition` con throttle de 20s, deep-links Google Maps/Waze, mapa Leaflet+OSM del destino, marcar entregado, reportar incidencia) + `entregas/`, `ganancias/` (informativo, comisión fija × entregas), `perfil/`.
  - Cambios de backend: `order.updateStatus` ahora acepta STAFF **o** DRIVERS (antes solo STAFF — el repartidor necesita auto-avanzar su propio pedido). Nuevas acciones `driver.myOrders` / `driver.myDeliveries`, filtradas por `driver_id === email verificado del repartidor` (así que `driver_id` en el admin debe asignarse como el email del repartidor, no un ID arbitrario).
  - MVP: un pedido activo a la vez por repartidor (el mock mostraba una comanda enfocada, coincide). Subida de foto de entrega y "cambio a entregar" (billete grande) quedan fuera de este pase.
  - **Bug propio corregido antes de probar:** un `<div>` envolvía los botones de acción con `hidden` estático que nunca se quitaba — los botones habrían quedado invisibles para siempre sin importar el estado del pedido. Detectado por inspección, no hizo falta el navegador esta vez.
  - Verificado en navegador: las 4 pantallas cargan sin errores de consola, gate correcto. Sin Apps Script desplegado no se pudo probar el flujo real de GPS/entrega.
- [x] **Segmento 7 — Pruebas + verificación funcional** (2026-09-22): `docs/google-sheets-setup.md` — guía paso a paso completa (nombres de hoja y encabezados exactos extraídos de `apps-script/Code.gs`, no redactados a mano; despliegue del Web App; OAuth Client ID; checklist de verificación funcional de las 6 superficies). Enlazada desde `README.md`.
  - Barrido de regresión: las 23 rutas/assets construidos responden 200. Chequeo estático de enlaces (script propio) sobre los 22 HTML: **encontró y corrigió** links rotos reales en `reparto/app/index.html` (nav a Entregas/Ganancias/Perfil usaba `../` de más). Sintaxis de los 12 archivos `src/js/*.js` + `scripts/build-snapshot.mjs` + `apps-script/Code.gs` verificada sin errores.
  - Auditoría dirigida del bug de `hidden` nativo + clase `flex`/`grid` (el mismo que salió 3 veces en segmentos anteriores) sobre **todo** el proyecto: encontró **un caso más** que se había pasado — el badge del carrito en `index.html` (`#cart-badge`) tenía `hidden` nativo + `flex` en el mismo elemento, por lo que mostraba "0" en el header aunque el carrito estuviera vacío. Corregido con el mismo patrón (clase Tailwind `hidden` + `classList.toggle`, nunca el atributo nativo cuando hay una clase de `display` en el mismo elemento).
  - `npm run build` y `node scripts/build-snapshot.mjs` corridos de punta a punta sin errores (el segundo confirma su comportamiento "best-effort" sin Apps Script desplegado, y sí actualiza `lastmod` en `sitemap.xml`).
  - **No se pudo completar** la verificación visual/consola en navegador real de este segmento — la extensión de Chrome se desconectó a medio pase y no volvió a conectar; no se insistió más de 2 intentos. Queda pendiente repetir el barrido visual cuando la extensión esté disponible, y sobre todo, ejecutar el checklist de `docs/google-sheets-setup.md` con Apps Script real desplegado — eso no se puede simular sin credenciales reales.

## Pendiente de que el usuario provea/despliegue (bloquea producción, no bloquea seguir construyendo)

- [x] Desplegar el Google Sheet + `apps-script/Code.gs` como Web App y llenar `SPREADSHEET_ID` + `appsScript.webAppUrl` — **hecho** (2026-09-22), `src/config/site.js` tiene la URL real del Web App.
- [x] Crear el OAuth 2.0 Client ID de Google Cloud Console y llenar `googleClientId` — **hecho** (2026-09-22), probado con Google Sign-In real en desktop y mobile (se corrigió Error 400 agregando el origin de IP local a Authorized JavaScript Origins).
- Logo real de la marca (los íconos PWA actuales son un placeholder monograma "LT" generado localmente).
- Repo `addv-sites/la-tapatia-express` ya vinculado como `origin` — sin commits todavía (se hace cuando el usuario lo pida explícitamente).
- [x] **Falta en admin: menú para agregar repartidor** — **hecho** (2026-09-25). Tarjeta "Repartidores" en `admin/config-envio/` (lista + toggle activo/inactivo + botón "+ Agregar"). Acciones nuevas: `driver.listAll`, `driver.create`, `driver.toggleActive`.

## Bugs encontrados y corregidos en pruebas post-despliegue (2026-09-22)

- **Barra de navegación inferior faltante en "Visítanos"** (`ubicacion/index.html`): la página nunca tuvo el `<nav>` fijo que sí existe en Home/Menú. Agregado con las mismas rutas relativas y padding del resto del sitio.
- **Sesión de Google no persistía en admin/repartidor/analítica** (`src/js/auth-gate.js`): el idToken se guardaba en `sessionStorage` al iniciar sesión pero nunca se releía al montar la página — cada navegación repintaba el botón "Continuar con Google" en vez de restaurar la sesión vigente. Corregido: `renderGate` ahora revisa `sessionStorage` y valida `exp` del token antes de mostrar el botón de login.

## Asignación de repartidor desde el Kanban (2026-09-22)

- [x] Implementado: `admin/pedidos/` ahora muestra un selector de repartidor en pedidos `A domicilio` dentro de la columna "Listo / En Reparto". Cambiar la selección llama `order.assignDriver` de inmediato (sin botón aparte, revierte visualmente si falla).
- Backend: nueva acción `driver.list` (rol STAFF) en `apps-script/Code.gs` — lista repartidores activos de la hoja `DRIVERS` para poblar el selector. `order.assignDriver` ya existía y no cambió. Documentado en `docs/apps-script-contract.md`.
- **Pendiente del usuario:** repegar `apps-script/Code.gs` actualizado en el editor de Apps Script real y volver a desplegar — el Web App en vivo todavía no reconoce `driver.list` hasta ese paso manual. Sin eso, el selector cargará vacío/con error en producción (el resto de la página sigue funcionando igual).
- No se pudo probar el flujo end-to-end contra el backend real por lo anterior; sí se verificó visualmente el layout de la tarjeta (selector + botón, sin overlap) con un harness temporal usando el CSS/íconos reales del proyecto, y la sintaxis del JS.

## Precarga de catálogo + subida de fotos a Drive (2026-09-22)

- [x] Implementado: la hoja `CATALOGO` real estaba vacía (nunca se llenó a mano como pedía la guía) — se agregó botón "Precargar catálogo desde data/catalog.json" en `admin/catalogo/`, visible solo cuando la tabla está vacía. Llama a la nueva acción `catalog.seed` (STAFF), idempotente — no duplica productos que ya existan por `product_id`.
- [x] Implementado: subida de foto real por producto en `admin/catalogo/` — botón "+" sobre la miniatura, redimensiona/comprime la imagen en el navegador (máx 800px, JPEG calidad 0.8) antes de mandarla. Backend: nueva acción `catalog.uploadPhoto` (STAFF) sube a una carpeta de Google Drive ("La Tapatía Ahogadas - Fotos Catálogo"), la hace pública por link (necesario para `<img>`), límite de 3MB decodificado, y actualiza la columna `image` de `CATALOGO`. `catalogUploadPhoto` solo existía como comentario TODO desde el scaffolding inicial — nunca se había implementado.
- Documentado en `docs/apps-script-contract.md`.
- **Pendiente del usuario:** repegar `apps-script/Code.gs` y hacer "Nueva versión" en Implementar → Administrar implementaciones (ya sabe el paso, lo hizo para `driver.list`).
- Verificado visualmente el layout (miniatura + botón, banner de precarga) con un harness temporal usando el CSS/sprite reales; no probado end-to-end contra el backend real (pendiente redeploy + login STAFF real del usuario).

## Fix horarios NaN + checkout domicilio con mapa/CP/colonia + admin clientes (2026-10-03)

4 pendientes reportados por el usuario, analizados, propuestos como mockups (Claude Artifacts) y aprobados antes de tocar código, siguiendo el flujo del protocolo:

- **Bug "NaN:36" en horario (`/ubicacion/`):** causa raíz real — `admin-config-envio.js` guarda la hora como texto `"09:36"`, Sheets la auto-convierte a tipo Hora, `readSheetAsObjects_` regresa el `Date` crudo, se serializa a ISO y `business-hours.js` lo parte mal. Corregido en dos capas: `action_configRead_` normaliza cualquier `Date` en columnas `hours_*_open/close` a `"HH:mm"` antes de regresar (arregla lo ya corrompido sin tocar el Sheet a mano), y `action_configUpdate_` fuerza formato texto plano (`setNumberFormat('@')`) en esas columnas al escribir, para que no se vuelva a corromper. UI: bloque de horario en `ubicacion/index.html` ahora es un acordeón (pastilla de estado + hoy colapsado, semana completa al expandir) — variante elegida de 3 propuestas.
- **Mapa de domicilio en checkout (`/menu/`):** rediseño completo de `field-address` — mapa visible siempre (ya no detrás de un botón), barra de búsqueda en vivo con predicciones (`geo.search`, nuevo, Nominatim multi-resultado), campo CP + `<select>` de colonia encadenado (`geo.colonias`, nuevo, búsqueda estructurada de Nominatim por `postalcode`, filtrada a Michoacán), pin arrastrable con reverse-geocode mejorado (ahora también regresa CP/colonia), y estados visuales (precisión de calle / aproximado / colonia no encontrada). **Decisión de arquitectura distinta a lo pedido originalmente:** no se empaquetó un catálogo SEPOMEX estático — no había forma de verificar aquí una fuente oficial sin arriesgar datos inventados (regla anti-invención del proyecto). `geo.colonias` resuelve contra Nominatim en vivo en su lugar: gratis, sin API key, datos reales, mismo stack que el resto del mapa — con la limitación conocida y documentada de que la cobertura de postcodes de OSM en México es más floja que SEPOMEX (ver `docs/apps-script-contract.md`).
- **Repartidor sin poder abrir ruta (`reparto-app.js`):** no era un bug aislado — `delivery_address` podía llegar vacío o ambiguo porque el campo no era obligatorio ni se validaba. Resuelto como consecuencia directa del punto anterior: el botón "Realizar pedido" ahora se deshabilita en pedidos a domicilio hasta que el pin quede en estado "ok" o "approx" (`updateSubmitState()` en `menu-page.js`), así que `delivery_address` nunca llega vacío a `PEDIDOS` y el repartidor siempre tiene algo navegable.
- **Admin sin vista de clientes:** nueva página `admin/clientes/` (lista + panel de detalle, con historial de pedidos por cliente) — antes había que abrir el Sheet directo. Backend nuevo: `client.listAll` (STAFF, directorio completo + `orders`/`spend`/`last_order_at` calculados desde `PEDIDOS`) y `client.orders` (STAFF, historial de un cliente). Incluye exportar a CSV con 3 presets (Todo / Solo contacto / Solo opt-in marketing) + "Personalizado…" con selección de columnas a mano.
- **Cero columnas nuevas en Google Sheets** — `CLIENTES` y `CONFIG` ya tenían todo lo necesario; el fix de horarios es puramente de código (lectura/escritura), no de esquema.
- Verificado: `npm run build:css` sin errores (clases Tailwind arbitrarias nuevas compilan bien), `node --check` sin errores en `menu-page.js`, `admin-clientes.js`, `business-hours.js` y `Code.gs` (vía copia temporal `.js`, ya borrada).
- **Pendiente del usuario:** repegar `apps-script/Code.gs` íntegro en el editor de Apps Script y publicar "Nueva versión" — sin eso, `geo.search`, `geo.colonias`, `client.listAll` y `client.orders` no existen todavía en el backend real, y el fix de horarios tampoco toma efecto. No se pudo probar end-to-end contra el backend real ni en navegador (requiere ese redeploy primero).

## Animación del timeline de seguimiento — decisión tomada, pendiente de implementar (2026-09-25)

- Se propusieron 3 animaciones para que el listado de pasos (Recibido y confirmado / En la cocina / Listo / En camino / Entregado) no se sintiera estático, ahora que `cuenta/rastreo` se refresca sola cada 20s: (1) línea conectora que se rellena, (2) pulso tipo radar en el paso activo + rebote al avanzar, (3) marcador viajero que se desliza por la línea.
- **Elegida: Propuesta 2** (pulso en el paso activo). Falta implementar en `src/js/rastreo.js` (función `renderOrder`, el bloque `STEPS.forEach` que pinta `#result-steps`) — es el único timeline de pasos del sitio hoy (la pantalla de éxito del checkout en `menu/index.html` no tiene uno, solo folio + link).
- Mockup de referencia (3 propuestas, real, jugable): https://claude.ai/code/artifact/3d92ef9b-f8f4-4d8a-815d-f690a86ab394

## Consistencia de navegación, slug repartidor y aura de pedidos activos (2026-09-25)

- [x] Menú inferior (Antojo/Menú/Pedido/Visítanos) antes solo existía en Home y `/menu/`; desaparecía en las 3 páginas de `/cuenta/`. Se agregó un 5º ícono "Cuenta" y se aplicó el mismo `<nav>` fijo a `cuenta/perfil/`, `cuenta/historial/` y `cuenta/rastreo/`.
- [x] En `cuenta/perfil/`, el link del header pasó de "Historial" a "Pedidos" (mismo destino). Los campos del formulario ahora inician `disabled`; el botón arranca en "Editar" y alterna a "Guardar" al presionarlo (`src/js/portal-perfil.js`, función `setEditing`).
- [x] Slug de la app repartidor: `reparto/app/` → `/repartidor/` (los 4 archivos movidos con `git mv`, rutas relativas internas ajustadas un nivel). `reparto/app/index.html` se dejó como **redirect permanente** (meta refresh + `location.replace`) hacia `/repartidor/` — decisión del usuario, no se borra la carpeta vieja. `reparto/code.html`, `DESIGN.md` y `screen.png` (prototipo) no se tocaron. Actualizadas referencias en `admin/index.html`, `README.md`, `docs/google-sheets-setup.md`, `tests/e2e/repartidor.spec.js` y `tailwind.config.js`.
- [x] En `admin/index.html`, "Otros portales" pasó de un link directo a mostrar el nombre "Repartidor" + botón "Compartir app" (ícono nuevo `icon-share` en el sprite). Usa `navigator.share()`; si el navegador no lo soporta, copia el enlace al portapapeles y muestra un toast (se agregó `toast.js` al admin, que antes no lo cargaba).
- [x] Tarjeta "Pedidos" del dashboard admin: cuando hay pedidos activos (`admin-dashboard.js`), se le agrega la clase `.pedidos-alert` — latido (`scale`) + resplandor rojo expandente (`box-shadow`), definida en `src/styles/input.css`. Se eligió la Propuesta 3 de 3 mockups (Halo que respira / Ondas expansivas / Latido de tarjeta completa). Cubierta por la regla global de `prefers-reduced-motion` ya existente en `input.css`.
- Mockups de referencia: https://claude.ai/code/artifact/397bf306-89c6-4e91-a84b-0b224c01e00f (menú inferior + toggle perfil) y https://claude.ai/code/artifact/f601f001-9806-4190-b338-c22884ebf21f (slug, compartir app, 3 auras).
- Validado local con `npm run build:css` + `npm run serve`: todas las rutas tocadas (`/repartidor/` y sus 3 subpáginas, `/reparto/app/` redirect, `/admin/`, las 3 de `/cuenta/`) responden 200.
- **Pendiente:** correr `npm run test:e2e` contra el nuevo slug (el spec ya apunta a `/repartidor/`, no se ejecutó en esta sesión) y validar en dispositivo real el fallback de `navigator.share()` en escritorio.

## Visor de imagen, Editar en catálogo y alta de repartidores (2026-09-25)

- [x] Visor de imagen a detalle: tap/click en la foto de un antojo (Home) o platillo (`/menu/`) abre una vista grande con nombre, precio, descripción y botón "+ Agregar al pedido" (Home lo manda al drawer de salsas existente; Menú agrega directo con la misma animación de vuelo al carrito). Cierra con la X, tocando el fondo, o con el botón atrás del navegador/celular (`history.pushState` + `popstate`, no navega fuera de la página). Animación 450ms, fade + scale, curva suave.
- [x] `admin/catalogo/`: nuevo botón "Editar" (lápiz) junto a Guardar/Borrar — abre modal precargado para cambiar nombre, categoría, precio, descripción corta **y foto** en un solo guardado. Nueva acción `catalog.updateDetails` en Apps Script (el precio inline de la tabla y "Validar" siguen igual, esto es un camino adicional).
- [x] `admin/config-envio/`: tarjeta "Repartidores" (lista con toggle activo/inactivo + botón "+ Agregar repartidor"). Nuevas acciones `driver.listAll`, `driver.create`, `driver.toggleActive` — resuelve el pendiente de arriba.
- Mockups de referencia: https://claude.ai/code/artifact/caf3534d-92cd-4f88-a5ae-c58765a0346f
- Validado local (`npm run build:css` + `npm run serve`): las 4 páginas tocadas (Home, `/menu/`, `admin/catalogo/`, `admin/config-envio/`) responden 200, sintaxis de los 3 JS + `Code.gs` verificada.
- **Pendiente del usuario:** repegar `Code.gs` completo en el editor de Apps Script y "Nueva versión" — sin eso `catalog.updateDetails`/`driver.listAll`/`driver.create`/`driver.toggleActive` no existen todavía en producción.

## Imagen de fallback "Imagen no disponible" (2026-09-25)

- [x] El usuario subió `procesadas/indp.png` (2.4MB, 1484×1060) — arte de marca "Imagen no disponible" con el mascota/logo de La Tapatía. Se comprimió a `assets/img/catalogo/imagen-no-disponible.jpg` (900×643, JPEG calidad 78, ~105KB).
- [x] Se volvió la regla base en todo el sitio para productos sin `image` (campo vacío en `CATALOGO`) **o** con link roto (foto de Drive borrada/URL inválida — `onerror` en cada `<img>`): tarjetas de Home (Favoritos), miniaturas de `/menu/`, el visor de imagen (lightbox) de ambas páginas, la miniatura de fila en `admin/catalogo/`, y el preview del modal "Editar platillo". Antes, sin foto simplemente no se pintaba nada (hueco vacío) o (en admin) se ocultaba el `<img>` con `visibility:hidden`.
- No aplica a los placeholders por categoría (`assets/img/catalogo/tacos.svg`, etc.) que trae `data/catalog.seed.json` — esos siguen siendo un ícono válido, no un "sin imagen".
- Validado local: las 3 páginas tocadas responden 200, el asset carga (`/assets/img/catalogo/imagen-no-disponible.jpg`), sintaxis de los 2 JS verificada.

## Timeline de rastreo animado — implementado (2026-09-25)

- [x] Se implementó la fusión de las Propuestas 1+2 (quedó pendiente desde la sesión anterior, nunca se había hecho): en `cuenta/rastreo/`, el paso que avanza pinta la línea conectora de verde con una transición suave (`height` animado vía doble `requestAnimationFrame`, posición calculada con `getBoundingClientRect` — robusto si el label "En camino / para recoger" hace wrap), y el paso activo emite un pulso tipo radar en loop (`::before` + `@keyframes rastreo-radar`) todo el tiempo que se mantiene fijo ahí, con un rebote (`rastreo-bounce`) el instante en que se vuelve el nuevo actual. Se apaga al llegar a "Entregado". Nuevas clases en `src/styles/input.css`: `.rastreo-line-fill`, `.rastreo-pulse`, `.rastreo-bounce`. Cubierto por la regla global de `prefers-reduced-motion` ya existente.
- Preview de referencia (interactivo, real): https://claude.ai/code/artifact/97e02928-2cb2-4d49-b9eb-b26345e5f37c
- Validado local: `cuenta/rastreo/` responde 200, `rastreo.js` pasa `node --check`, clases nuevas confirmadas en `css/site.css` compilado.

## UX de alta de repartidor + sesión persistente (2026-09-26)

- [x] "Repartidores" (`admin/config-envio/`) tenía UX confusa — enterrado al fondo de la pestaña "Envío" después de 3 zonas + comisión, botón "+Agregar" como link de texto chico. Se movió a su propia 3ra pestaña **"Repartidores"** (mobile-first: 3 tabs `flex-1` de ancho igual), con el botón "+ Agregar repartidor" como CTA primario ancho completo arriba de la lista — mismo `drivers-list`/`btn-add-driver`/modal, solo cambió dónde vive en el DOM.
- [x] **Sesión del cliente no persistía** (pedía Google Sign-In de nuevo en cada visita a `cuenta/historial/`): el token vivía en `sessionStorage`, que Android/iOS borra cuando el sistema mata el proceso de la PWA en segundo plano — no hace falta que el usuario cierre nada. Se cambió a `localStorage` en las 4 superficies (cliente + STAFF + DRIVERS + ADDV, decisión del usuario) — un solo archivo compartido (`auth-gate.js`) sin ramas de comportamiento por rol. También se activó `auto_select: true` en `google.accounts.id.initialize()` (`auth.js`) para re-login silencioso sin botón cuando el token expira (~1h, lo controla Google) pero sigue habiendo sesión de Google activa en el navegador — así se logra "persiste hasta cerrar sesión" de verdad, no solo dentro de la hora. Actualizados también `tests/e2e/*.spec.js` (mocks de sesión) y `repartidor/perfil/index.html` (tenía su propio sign-out duplicado con `sessionStorage`, no pasaba por `LTA_AUTH_GATE.signOut()`).
- Validado local: 7 páginas tocadas responden 200, sintaxis de los 6 JS + `repartidor/perfil/index.html` verificada.

## Carrito como pantalla propia + pestañas de categoría con scroll-spy (2026-09-26)

- [x] `menu/`: el carrito (`#pedido`) era literalmente el final del scroll del menú — se sentía como "llegué al fondo de la página", no como cambiar de vista (a diferencia de Perfil, que sí es una pantalla propia). Ahora es un overlay `position:fixed` a pantalla completa que entra desde abajo (500ms, misma curva suave que el visor de imagen), con su propio header "← Menú" + "Tu pedido". Se abre desde: el tab "Pedido" del menú inferior, un botón flotante nuevo (`#fab-cart`, visible solo si hay ≥1 producto en el carrito y el overlay no está ya abierto), o llegando con `menu/#pedido` desde Home/Ubicación (sin pushState extra en ese caso, para que un solo botón atrás regrese a la página de origen). Botón atrás del celular cierra el overlay (mismo patrón `history.pushState`/`popstate` que el visor de imagen).
- [x] Las 6 pastillas de categoría no reflejaban nunca en qué sección estabas, ni al tocarlas ni al hacer scroll. Se agregó scroll-spy con `IntersectionObserver`: la pastilla de la sección visible se resalta en rojo sólido y se autocentra en el carril horizontal; se sacó "Mi pedido" del carril (ya no es una categoría de contenido, ahora vive en el tab inferior + botón flotante).
- Crítica aplicada con criterio Impeccable (modo Operate — completar tarea > decoración, estado del sistema siempre visible).
- Propuesta de referencia (interactiva): https://claude.ai/code/artifact/862ff861-38c9-449e-afda-15bfc67953ae
- Validado local: `/menu/` y `/menu/#pedido` responden 200, `menu-page.js` pasa `node --check`, clases nuevas confirmadas en `css/site.css` compilado.

## Próximo paso

Los 7 segmentos de construcción están completos y Apps Script/Sheets/OAuth ya están desplegados y probados con datos/cuentas reales. Sigue: **redesplegar `apps-script/Code.gs` actualizado** para activar la asignación de repartidor en producción, validar precios/horarios reales con el negocio, subir fotografía real, logo real, y decidir si se construye lo marcado como "pendiente, no bloqueante" en cada segmento (subida de fotos HD, vínculo retroactivo de pedido-invitado a cuenta, etc.).

## Mapa de calor de pedidos a domicilio en analítica (2026-10-03)

Usuario reportó mapa vacío en `/analitica/panel/` — diagnóstico: `renderMap()` ya dibujaba pines correctamente, causa real era falta de pedidos a domicilio geocodificados dentro del rango de 30 días por default (no un bug de dibujo). Se presentaron 4 propuestas visuales (Artifact) antes de tocar código; eligió **B — mapa de calor**.

- Implementado: `L.heatLayer` (plugin `leaflet.heat`, MIT, gratis, CDN unpkg con SRI) en vez de pines individuales — intensidad pareja por punto (0.6) a propósito, para que el calor refleje **densidad de pedidos** (la pregunta real: "qué zona pide más seguido"), no valor del ticket.
- Agregado estado vacío explícito (`#heatmap-empty`) que se muestra solo cuando `points.length === 0`, con mensaje claro en vez de dejar el mapa en blanco sin explicación.
- Agregado rango `all` ("Todo el historial") en `#range-select` y en `action_analyticsRead_` — antes el máximo era 30 días, insuficiente para "ver zonas desde el primer pedido".
- Verificado: `node --check` sin errores en `Code.gs` y `analitica-panel.js`, `npm run build:css` sin errores.
- **Pendiente del usuario:** repegar `apps-script/Code.gs` en Apps Script y "Nueva versión" (ya sabe el paso). Sin datos reales de pedidos a domicilio con pin, el mapa seguirá mostrando el estado vacío — eso es correcto, no un bug.

## 5 requerimientos nuevos: solo-recoger, tarifario por km, aviso legal, reparto sin login, promociones (2026-10-05)

Propuesta visual/funcional (Artifact) revisada y ajustada por el usuario antes de implementar, protocolo `addv-web-app` completo. Las 5 features quedan en commits separados en `main`.

1. **Modo solo para llevar**: reusa `delivery_enabled` (ya existía) — el checkout ahora avisa explícitamente "solo servicio para recoger en sucursal" en vez de ocultar la opción en silencio.
2. **Tarifario por distancia**: reemplaza zonas Z1/Z2/Z3 por tabla km→costo configurable (`resolveDeliveryTariff_`), redondeo a 300m confirmado con el usuario, costo por km extra y distancia máxima de entrega. Nueva acción pública `delivery.quote` cotiza en vivo en el checkout antes de pagar (antes el fee solo aparecía después de enviar el pedido).
3. **Aviso de privacidad + T&C**: modal de aceptación única (`client.acceptTerms` para logueados, `localStorage` para invitados), página `/legal/` nueva. Razón social queda como campo configurable vacío (`legal_entity_name`) — **no se inventó**, hay que llenarlo en el admin antes de publicar, y el texto legal completo debería pasar por revisión de un abogado antes de darlo por definitivo.
4. **Reparto sin login**: nuevo botón "Generar link de reparto" en Gestión de Pedidos → token único por pedido → `/repartidor/d/?o=...&t=...` sin Google Sign-In, con total a cobrar y comisión del repartidor visibles. Se invalida solo al marcar entregado/cancelado. El login de Google para repartidores (`DRIVERS`, `/repartidor/`, entregas/ganancias) **no se tocó** — el link es una vía adicional, no un reemplazo.
5. **Promociones automáticas**: panel en `admin/clientes` (activar + umbral de pedidos). Cada N pedidos entregados seguidos de un cliente logueado, el siguiente envío a domicilio es gratis — se autoaplica (`tryRedeemFreeDelivery_`), avisa por correo (`MailApp`) y por la campana (compara créditos en cada poll de `client.getProfile`), y se ve en `cuenta/perfil` ("Mis promociones").

- Verificado: `node --check` sin errores en los ~12 archivos JS/Code.gs tocados, `npm run build:css` sin errores, harness headless (Node `vm`) para la campana (notificación de promo) y para `reparto-link.js` (render de folio/total/cobro/comisión desde `delivery.getByToken` simulado) — sin acceso a navegador real esta sesión.
- **Pendiente del usuario, antes de que cualquiera de las 5 features funcione en producción:**
  - Repegar `apps-script/Code.gs` completo en Apps Script y crear "Nueva versión" (el de siempre).
  - Agregar en la hoja `CONFIG` las columnas nuevas: `delivery_tariff_table`, `delivery_extra_km_cost`, `delivery_max_km`, `delivery_whatsapp_number`, `legal_entity_name`, `terms_version`, `promo_enabled`, `promo_orders_threshold` — y **borrar** las 3 columnas viejas de zona (`delivery_zone_1_km_max`/`_cost`, `_2_*`, `_3_*`), ya no se usan. Ver `docs/google-sheets-setup.md` actualizado.
  - Agregar en `PEDIDOS` las columnas `delivery_token`, `delivery_token_status`.
  - Agregar en `CLIENTES` las columnas `accepted_terms_version`, `accepted_terms_at`, `promo_consecutive_orders`, `promo_free_delivery_credits`.
  - Llenar `legal_entity_name` en Envío > Aviso de privacidad, y la tabla de tarifas + WhatsApp del servicio de reparto en sus pestañas correspondientes.
  - Idealmente, que un abogado revise el texto de `/legal/` antes de considerarlo definitivo.

## Notificaciones en más páginas + vibración más rica (2026-10-05)

- [x] Vibración `[400,150,400]ms` (fallback silencioso en iOS) y campanada de 3 parciales con decay ~1.1s en cada cambio de estado de pedido; mensaje de `en_reparto` pasa de "En camino" a "Tu pedido va en camino". Commit `9130fec`.
- [x] La campana (`order-notifications.js`) antes solo vivía en Home/Menú — se extendió a `contacto/`, `ubicacion/`, `cuenta/perfil`, `cuenta/historial` y `cuenta/rastreo`, para que un cliente con sesión vea el cambio de estado en cualquier página pública. Commit `ae71929`.

## Rehace captura de dirección: calle+número, mapa que nunca bloquea, onboarding con vista fija (2026-10-05)

- [x] Causa raíz de "no encuentra mi dirección": `order.create` volvía a geocodificar el texto desde cero en vez de usar el pin que el cliente ya había confirmado en el mapa. Ahora usa `delivery_lat`/`delivery_lng` del payload, con fallback a geocodificar solo si no llegaron coordenadas.
- Checkout: separa Calle y Número (antes un solo campo libre), botón "Buscar dirección" explícito (ya no busca solo al escribir). Mapa oculto hasta que hay algo que mostrar, aparece arriba de los campos. La búsqueda nunca termina en callejón sin salida — cae de calle exacta a colonia a centro de Morelia, siempre con un pin puesto.
- Onboarding: primera vez/invitado ve el flujo completo; al confirmar pasa a una tarjeta fija (texto + link de Google Maps generado sin API) con botón Editar. Clientes con sesión que ya tienen `address_lat`/`address_lng` guardados (columnas nuevas en `CLIENTES`) entran directo a la vista fija la siguiente vez.
- Propuesta visual revisada y aprobada por el usuario vía Artifact antes de implementar. Commit `8906f42`.

## Promociones: UX de autoguardado + indicador en CRM (2026-10-05)

- [x] Admin config-envío: el switch de entrega a domicilio pasó a banner a todo color (verde=entrega+recoger, mostaza=solo para llevar) que guarda solo al mover, sin esperar al botón "Guardar". Admin clientes: mismo tratamiento para el panel de promociones (banner rojo si está activo) + stepper +/- para el umbral. Cuenta del cliente: "Mis promociones" pasó de puntos de progreso a tarjeta de sellos (iconos de línea del sprite, sin emoji). Propuestas visuales aprobadas vía Artifact antes de construir. Commit `ee74da8`.
- [x] `client.listAll` ahora regresa `promo_consecutive_orders`/`promo_free_delivery_credits` (ya existían en `CLIENTES` pero no se exponían). En `admin/clientes`: chip "Con envío gratis (N)" para filtrar, badge por fila, sección "Promoción" en el detalle del cliente. Commit `68cb613`.

## Auditoría de seguridad/robustez + fix crash del repartidor al iniciar ruta (2026-12-01)

Bug reportado: generar el link mágico de reparto y compartirlo por WhatsApp trababa la app del repartidor al abrirlo. Causa: `renderMap()` reinicializaba Leaflet sobre el mismo contenedor en cada refresco (`reparto-link.js` y `reparto-app.js`), y el error se disfrazaba como "link no disponible" en vez de mostrarse como lo que era.

Junto con el fix se hizo una auditoría completa del proyecto (9 hallazgos corregidos):
- `order.trackingRead` ya no expone la fila completa del pedido (tapaba `delivery_token` a quien adivinara teléfono+folio).
- `order.create` resuelve precio/cantidad contra `CATALOGO`, nunca confía en lo que manda el navegador.
- Un repartidor logueado ya no puede tocar pedidos que no son suyos (STAFF conserva acceso total).
- Texto de clientes (nombre, notas, dirección, perfil) ya no se guarda crudo en Sheets — evita inyección de fórmulas.
- XSS almacenado corregido en paneles de pedidos/clientes/analítica (helper nuevo compartido `src/js/html-escape.js`).
- El polling de `admin-pedidos.js` y `reparto-app.js` avisa y regresa al login si el token muere, en vez de quedarse pegado en silencio.
- 7 acciones que tronaban con error nativo de Apps Script si faltaba una columna en la hoja real ahora dan un mensaje claro.
- Se quitó un `withLock_` anidado en `awardPromoProgress_` que liberaba el candado del padre antes de tiempo.
- `geo.search`/`geo.reverseGeocode` tienen su propio límite de uso.

Commit `f61c3e9`. Fix rápido de seguimiento (`ea6c9d0`, 2026-12-01): `deliveryWhatsapp` llegaba como `Number` cuando la celda de Sheets era numérica, `.replace` tronaba y mandaba toda la pantalla a "No autorizado".
- **Pendiente del usuario:** repegar `apps-script/Code.gs` y "Nueva versión" para que los fixes de seguridad del backend tomen efecto en producción.

## Mejoras de búsqueda de dirección + dirección real en Mi Cuenta (2026-12-01/02)

- [x] Sugerencias de calle con colonia como subtítulo + tag de precisión ("Precisión de calle"/"Zona aproximada"), escapadas con `LTA_ESCAPE`. Modo guiado con botón "usar mi ubicación actual" (GPS) cuando la búsqueda no encuentra nada. Commit `b98b74d`. Prueba e2e nueva corrida contra Chromium real headless vía Playwright (`7ea2536`).
- [x] Arreglo de 9 fallas preexistentes en la suite e2e (puerto de Playwright chocaba con un servicio del sistema, auto-login de dev disparaba en los tests, selectores renombrados por refactors anteriores) — **27/27 passing**. Commit `8eb6e47`.
- [x] `cuenta/perfil` gana el mismo buscador+mapa+GPS del checkout, guarda `address_lat`/`address_lng` reales (el backend ya los soportaba, nunca se mandaban desde el perfil). 3 pruebas e2e nuevas, suite completa **30/30**. Commit `3719f19`.
- [x] El recuadro de mapa (checkout y Mi Cuenta) pasó de vacío/oculto a 3 estados explícitos: idle (ícono + texto explicando qué va ahí), loading (skeleton + spinner al teclear, sin esperar el debounce), ready (mapa real). Ícono de lupa nuevo (`icon-search`) como botón de búsqueda inmediata. 4 pruebas e2e nuevas/actualizadas, suite **32/32**. Commit `a734704`.
- [x] Placeholder de dirección en Mi Cuenta usaba una dirección real como ejemplo — corregido a describir el formato esperado + pista fija bajo el label. Commit `3c4243f`.

## Fix Total en $0 tras confirmar pedido + desglose de precio (2026-12-07)

- [x] El Total del carrito nunca se calculaba (`currentOrderType()` quedaba en un scope distinto al de `refreshDeliveryQuote`/`renderCartTotals`, que tronaban en silencio dentro de una promesa sin manejar). Además, al vaciar el carrito tras confirmar el pedido se repintaba el bloque Subtotal/Total ya vacío, mostrando $0 encima del panel de éxito con el total real. `order.create` ahora regresa `subtotal`. e2e nueva cubre pickup y domicilio de punta a punta. Commit `ac14207`.

## Rechazo de pedidos, envío de cortesía, pagos a repartidor y reportes de cliente (2026-12-10)

- [x] Admin: card de pedido separa bloques Cliente/Repartidor para distinguir a quién se le escribe por WhatsApp; etiquetas pickup/delivery en la app repartidor. Commit `04a9208`.
- [x] `/repartidor/d/` desglosa cobro al cliente, entrega al negocio y ganancia en una sola tarjeta con la resta explícita (antes eran tarjetas separadas que obligaban a inferir). Commit `2668331`.
- [x] `cuenta/rastreo` gana botón "Ver detalles de precio" (subtotal/envío/total); Historial separa pedido activo de anteriores con badges de status por color; notificaciones de la campana navegan al historial; admin gana botón para **rechazar** pedidos pendientes con motivo real (`reject_reason`), con copy de campana al cliente según el motivo elegido. Commit `767c780`.
- [x] Historial: el pedido activo pasó a tarjeta destacada en vivo (punto verde animado + estado legible según pickup/domicilio), pedidos anteriores se pliegan en acordeón. Commit `37af59c`.
- [x] Status `rechazado` con motivo real (nunca una excusa inventada); banner de envío gratis en home/checkout y aviso de cortesía al repartidor cuando el negocio cubre el envío; control de pagos pendientes a repartidor en `/admin/pagos-repartidor/` (incluye envíos por link sin repartidor registrado); tarjeta de sellos visual en el CRM; **reporte de incidencia del cliente por pedido**, con fotos comprimidas a WebP (≤512KB entonces, bajado a 200KB después — ver sección de Incidencias) en el navegador antes de subir. Commit `5efc733` — esta es la primera versión de lo que luego se convierte en el panel de Incidencias del 21 de diciembre.
- [x] `pickAddressResult` bloqueaba la dirección elegida igual que el perfil guardado (antes quedaba editable, lo que la recomponía y duplicaba). Se guarda snapshot de `address_reference` al crear el pedido, visible en `/repartidor/d/` como "Referencias: ...". Commit `280de20`.
- [x] Checkout homologado con el campo único de búsqueda de `/cuenta/perfil/` (antes Calle+Número+CP+Colonia+botón, que era justo lo que duplicaba la dirección). Agrega campo real de Referencias en el checkout (invitado o logueado). Commit `f55ea8b`.
- **Pendiente del usuario:** repegar `Code.gs` (varios de estos commits tocan backend: `reject_reason`, `driver_payment_status`, incidencias, snapshot de referencia) y revisar columnas nuevas en `docs/google-sheets-setup.md`.

## Fix espaciado checkout + ganancia de repartidor desde el tarifario (2026-12-12)

- [x] `#field-address`/`#address-form` tenían `flex-col`/`gap` sin la clase `flex` base — el botón "Confirmar esta dirección" quedaba pegado al label de Referencias. Commit `fdde9eb`.
- [x] `driver_payout` (columna nueva en `PEDIDOS`) se calcula junto con `delivery_fee` al crear el pedido y persiste aunque una promo ponga `delivery_fee` en 0 para el cliente — reemplaza la comisión fija global de `CONFIG` (eliminada). Commit `d659bb1`. Ver actualización de la Decisión tomada #6 arriba.

## Home desktop + compartir seguimiento (2026-12-15)

- [x] Hero a 2 columnas, Favoritos y Cómo funciona en grid de 3, contenedor `lg:max-w-[1360px]` — Home ahora congruente con el layout de escritorio de `/menu/`. Commit `5f5d22c`.
- [x] Botón "Guardar mi seguimiento" en la pantalla de éxito del pedido, usa `navigator.share()` (fallback a copiar al portapapeles). Commit `21c1a48`.

## Fix scroll-spy de categorías + forma de pago + fix de columnas PEDIDOS (2026-12-16)

- [x] El scroll-spy del menú elegía "la primera sección visible en orden de documento" — con categorías cortas que caben junto a la anterior, esa primera casi siempre era la sección previa, nunca la tocada; el click sí scrolleaba pero la pastilla nunca cambiaba. Corregido: la activa es la última sección cuyo borde superior ya cruzó la línea del header, más resaltado optimista inmediato al click. Commit `453d597`.
- [x] **Forma de pago (efectivo/transferencia)** obligatoria antes de enviar el pedido. Transferencia genera referencia (folio sin símbolos) y muestra los datos bancarios configurados en el admin con botón de copiar; "Ya pagué" confirma con 4s para deshacer antes de avisar al servidor y ocultar los datos del lado del cliente. Admin: pestaña Pago en Configuraciones — los datos bancarios nunca viajan por `config.read` público, solo por `config.readFull` (STAFF) y en el momento del pago. Commit `00d745e`.
- [x] `appendRow_` escribe por posición, no por nombre de encabezado — el orden en el código no coincidía con el orden real de columnas en el Sheet del negocio (`total`, `driver_payout`, `delivery_token`, `delivery_token_status` estaban en otro lugar). Ajustado para calzar exacto contra la hoja real. Commit `48c83a5`.
- **Pendiente del usuario:** repegar `Code.gs` (forma de pago agrega `config.readFull` y columnas de pago) y agregar la pestaña "Pago" con los datos bancarios reales.

## Limpieza de imágenes, branding, analítica y catálogo (2026-12-20)

- [x] Límite de tamaño/formato de imagen unificado (WebP, 500KB) entre catálogo, comprobantes de pago e incidencias — antes divergían entre endpoints. Badge de transferencia en el Kanban reordenado a dos líneas para no encimarse con el botón inferior. Commit `517f0e4`.
- [x] Fix: contador de "pedidos activos" en la portada del admin no excluía pedidos rechazados (`admin-dashboard.js` divergió del filtro de `admin-pedidos.js`). Commit `61a3933`.
- [x] Fix: `atob()` del JWT de Google Sign-In regresa string binario Latin-1 — pasarlo directo a `JSON.parse` rompía caracteres UTF-8 multibyte (nombres con acentos se veían mojibake, ej. "AdministraciÃ³n"). Commit `97f8fd6`.
- [x] `og:image`/`twitter:image` en Home y `/menu/` (recorte 1200×630 del hero) — sin esto, compartir el link en WhatsApp/Telegram no mostraba preview visual. Commit `e0f5234`.
- [x] Favicon/íconos PWA placeholder "LT" reemplazados por la mascota real (chile con sombrero): `favicon.ico`, `icon-192/512`, `icon-maskable-512`, `apple-touch-icon`, generados desde `assets/img/mascot-source.png`. Commit `001c027`.
- [x] El comprobante de pago se manda a la papelera de Drive al cerrar el pedido (entregado/cancelado/rechazado/abandonado) — ya no se acumula indefinidamente. Fotos de catálogo bajan de 500KB a 200KB. Commit `cc6a0aa`.
- [x] Top clientes de analítica ahora suma pedidos de invitado (agrupados por teléfono, etiqueta "Invitado" — antes se excluían por no tener `customer_email`). Tarjeta nueva de top 5 productos más vendidos. Commit `3b777c1`.
- [x] El toast de Gestión de Catálogo gana estado de carga persistente (`LTA_TOAST.showLoading`, spinner) al editar un precio — antes no había señal visible hasta que la petición terminaba. Commit `a07bc03`.
- [x] Mapa de calor (`leaflet.heat`) reemplazado por burbujas numeradas agrupadas por rejilla — con pocos pedidos geocodificados el calor casi no se veía aunque ya hubiera ventas; quita la dependencia del plugin `leaflet.heat`. Commit `bb1bbd4`.
- [x] Fix: pastillas de categoría del menú público estaban hardcodeadas (6 fijas) mientras las secciones ya se generaban del catálogo en vivo — una categoría nueva (ej. "Bebidas") mostraba sus platillos pero nunca aparecía como pastilla. Ahora ambas salen de la misma fuente, clicks delegados en el contenedor. Commit `bea9852`.
- [x] **Cuenta regresiva de pago pendiente + auto-cancelado:** el comprobante de transferencia solo se podía subir en la pantalla de "pedido creado" — si el cliente cambiaba de pestaña, perdía la única forma de mandarlo. Ahora `/cuenta/rastreo/` también permite subirlo (mismo `order.reportPayment`), y ambas pantallas muestran banner con cuenta regresiva real. `checkPaymentTimeouts` corre cada 5 min (trigger de tiempo, setup manual con `setupPaymentTimeoutTrigger`) y cancela pedidos sin comprobante pasados 10 min, dejando el motivo en `reject_reason`. Requiere scope `script.scriptapp` en `appsscript.json`. Commit `5b0b4fd`.
- **Pendiente del usuario:** repegar `Code.gs` (varios tocan backend: límites de imagen, borrado de comprobante, analítica, timeout de pago) y correr `setupPaymentTimeoutTrigger` una vez desde el editor de Apps Script para instalar el trigger de 5 min.

## Panel de Incidencias en el admin (2026-12-21)

Usuario reportó: cuando un cliente o repartidor reporta un problema con un pedido, no había ningún lugar en el admin para verlo ni darle seguimiento — se guardaba en la hoja `INCIDENCIAS` pero nadie lo leía.

- [x] Backend: nuevas acciones `incident.list` (STAFF, lista incidencias con detalle del pedido) e `incident.resolve` (STAFF, marca resuelta con nota real del staff — `resolution`/`resolved_by`/`resolved_at`).
- [x] Página nueva `admin/incidencias/` + tarjeta y badge de conteo "sin resolver" en el dashboard admin. Cada tarjeta: folio, quién reportó, motivo, fotos, botones "Responder por WhatsApp" y "Marcar resuelto" (popover con nota de texto libre, mismo patrón que el rechazo de pedidos).
- [x] **Fix de seguimiento mismo día:** el usuario reportó (captura real) que para pedidos reportados por link de reparto ya expirado, la tarjeta no mostraba ni teléfono ni historial del pedido — porque el cruce con `PEDIDOS` era en vivo, y si el pedido ya se había borrado (ej. abandonados que el admin limpia), el dato se perdía. Se agregó snapshot del pedido (`order_snapshot`, JSON con nombre/teléfono/qué pidió/dirección/total) al momento de reportar la incidencia, tanto para reportes de cliente como de repartidor — sobrevive aunque la fila de `PEDIDOS` se borre después. Botón "Ver pedido" expandible en cada tarjeta. Límite de fotos de incidencia del cliente bajado de 500KB a 200KB (mismo límite que catálogo), `maxDim` de compresión bajado de 1600 a 1200 para converger mejor al tope sin bajar tanto la calidad.
- Commits `9fbbade`, `ec4c0a1`.
- **Limitación conocida, no corregible retroactivamente:** incidencias reportadas antes de este fix (ej. las de `#TA-0057` de la captura) no tienen snapshot — si el pedido ya se borró, el teléfono/historial de esos reportes específicos ya no se puede recuperar (regla anti-invención del proyecto: nunca se inventa un dato faltante).
- **Pendiente del usuario:** ya hecho — repegó `Code.gs` y agregó la columna `order_snapshot` a la hoja `INCIDENCIAS`. Confirmado en producción.

## Próximo paso (actualizado 2026-12-21)

El sistema lleva meses operando con pedidos reales (folios `#TA-00XX` reales en las capturas del usuario, no datos de prueba). Backend, Sheets y OAuth están desplegados y se han repegado/redesplegado muchas veces conforme se agregan acciones nuevas — es un paso manual recurrente, no un pendiente puntual. Las 6 superficies (sitio público, admin catálogo, admin pedidos/KDS, portal cliente, analítica, app repartidor) están en uso activo, más el panel de Incidencias nuevo.

Pendientes reales abiertos a esta fecha:
- Revisión legal del texto de `/legal/` (aviso de privacidad + T&C) — sigue siendo un punto de partida, no asesoría legal validada.
- Segunda sucursal: sin confirmar si es roadmap real.
- Precios/horarios/montos de tarifario de envío: confirmar que los valores cargados en producción ya son los reales del negocio (no se pudo verificar desde esta sesión de documentación sin acceso al Sheet en vivo).
- Hay un archivo modificado sin commitear en el working tree (`analitica/panel/index.html`, cambia "Por zona de envío" → "Por distancia de envío") que no corresponde a ninguna sesión documentada — no se tocó al escribir esta documentación, queda para que el usuario decida si lo completa o lo descarta.

## App repartidor: mapa al punto de recolección + geocodificación híbrida con Google (2026-12-24)

**Pedido 1:** en la app repartidor, la dirección de entrega ya abre mapa (Google Maps/Waze); la de recolección (sucursal) no tenía ninguna acción.

- [x] 6 propuestas visuales evaluadas (artifact), usuario eligió **Propuesta 6** (enlace discreto "Ver ruta a la sucursal" bajo la dirección, sin botón nuevo). `repartidor/d/index.html` + `src/js/reparto-link.js`: nuevo `#nav-pickup`, arma `mapsUrl(data.pickup_address)`, oculto si no hay dirección de sucursal. Commit `1e6b456`.

**Pedido 2:** usuario mostró captura del buscador de direcciones actual (Nominatim/OSM) fallando con direcciones reales de Morelia ("algunas no las encuentra, otras no las toma") y pidió evaluar cambiar a Google Maps, igual de operable que el buscador de Uber.

- Análisis entregado (artifact + chat): diagnóstico real es cobertura OSM en fraccionamientos nuevos + rate limit de 1 req/seg de Nominatim público, no un bug de la UX (que ya tiene predicciones en vivo, tags de precisión, pin arrastrable, fallback GPS). Costo de Google Maps Platform verificado contra fuente oficial (no inventado): Geocoding y Places Autocomplete, 10,000 llamadas/mes gratis cada uno, luego $5/1000 y $2.83/1000 respectivamente. Riesgo real detectado: `geo.search`/`geo.reverseGeocode` eran acciones públicas sin autenticación real (rate limit por `sessionId` que el propio cliente controla y puede rotar) — con Nominatim gratis eso solo sale lento, con un proveedor de pago saldría facturado. También hay restricción de Términos de Servicio de Google (contenido de Places API no se puede mostrar "cerca" de un mapa no-Google como el Leaflet/OSM actual) — pendiente de validar con revisión legal antes de exponer el buscador con Google en producción.
- Alternativas presentadas: (A) quedarse gratis pero migrar de Nominatim público a LocationIQ/Geoapify (resuelve velocidad/cuota, no cobertura — mismo dato OSM); (B) Google Maps Platform completo; (C) **híbrido acotado** — Google solo para texto→lat/lng, el pin se sigue dibujando en Leaflet/OSM (ToS lo permite para lat/lng/place_id), con cuota diaria dura configurada en Google Cloud Console para garantizar no salir nunca del tier gratis. Usuario eligió **C**, mandándolo en dos segmentos: primero cerrar el hueco de seguridad, después implementar C.
- [x] **Segmento 1 (cerrado y desplegado):** `geo.search`/`geo.reverseGeocode` ya no se pueden invocar por GET (se sacaron del allowlist de `doGet`) — ahora solo por POST (`callAction`, igual que `order.create`). Límite por sesión baja de 20/min a 10/min. Nuevo `checkGlobalRateLimit_()`: techo de 600 solicitudes/6h compartido por toda la app, independiente del `sessionId`. Verificado: `node --check` limpio, `tests/e2e/perfil-address.spec.js` 4/4 ✅. (Los 5 fallos vistos en `menu-address.spec.js`/`cliente.spec.js` son preexistentes y no relacionados — selectores viejos `#field-calle`/`#btn-buscar-direccion` que ya no existen en el markup actual, y flakiness de carga de catálogo ya documentada en el propio test). Commit `daee263`. Usuario ya repegó `Code.gs` y lo desplegó en Apps Script.
- [ ] **Segmento 2 (pendiente, no iniciado):** implementar la fase híbrida C. **Bloqueante antes de escribir cualquier código:** el usuario debe crear la cuenta/proyecto en Google Cloud Platform con facturación habilitada (tarjeta registrada), habilitar Geocoding API + Places API (New), y configurar en Cloud Console una **cuota diaria dura** (no solo alerta) para Geocoding y para Autocomplete — sin esa cuota configurada manualmente desde el día 1, no hay garantía real de costo cero. Una vez exista el proyecto y la API key, falta: decidir dónde vive la key (Script Properties de Apps Script, nunca en el repo ni en el frontend sin restringir), resolver cómo separar en la UI el contenido de Places (predicciones de texto) del mapa Leaflet para no chocar con el ToS de "no Places content cerca de un mapa no-Google", y solo entonces tocar `geo.search_`/`geo.reverseGeocode` en `Code.gs` para usar Google como proveedor con Nominatim como fallback. Nada de esto se ha implementado todavía.
