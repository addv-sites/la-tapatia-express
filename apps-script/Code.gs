    /**
     * La Tapatía Ahogadas — Apps Script Web App
     *
     * Este archivo se pega tal cual en el editor de script.google.com del
     * proyecto (Extensiones > Apps Script desde el Google Sheet). No corre en
     * GitHub Pages — es la única capa de escritura/autorización del proyecto.
     * Contrato completo de acciones y esquema de hojas: docs/apps-script-contract.md
     *
     * Desplegar como Web App: Ejecutar como "Yo", Acceso "Cualquier usuario".
     *
     * Setup de Drive (requerido antes del primer despliegue, ver también
     * apps-script/appsscript.json):
     *   1. appsscript.json con oauthScopes incluyendo
     *      "https://www.googleapis.com/auth/drive" (no dejar en autodetección).
     *   2. Panel Servicios del editor (ícono +) → agregar servicio avanzado
     *      "Drive API" (v3). Sin esto Drive.Permissions.create no existe.
     *   3. Correr runTestDriveAuth (ver abajo) una vez desde el editor para
     *      disparar el diálogo de autorización — el deploy solo no lo pide.
     *   4. Para compartir archivos: usar SIEMPRE Drive.Permissions.create
     *      ({role:'reader', type:'anyone'}, fileId) — NUNCA
     *      DriveApp.setSharing(ANYONE_WITH_LINK, ...), que truena con
     *      "Access denied: DriveApp" incluso con scope completo, autorización
     *      ya otorgada y política de dominio Workspace permitiendo compartir
     *      fuera de la organización. Es un problema del servicio simplificado
     *      DriveApp, no de permisos — el servicio avanzado sí funciona.
     *   5. Para la URL pública de la imagen: usar
     *      'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1000' —
     *      NUNCA 'uc?export=view&id=...', que ya no sirve como imagen
     *      embebida en <img src> (Google la redirige a una página HTML).
     *
     * Setup del auto-cancelado por falta de comprobante (una sola vez, tras
     * el primer despliegue o si se re-pega este archivo): correr
     * setupPaymentTimeoutTrigger desde el editor. Instala el trigger de
     * tiempo que cancela pedidos por transferencia sin comprobante pasados
     * PAYMENT_TIMEOUT_MINUTES — es idempotente, no genera triggers duplicados
     * si se vuelve a correr.
     */

    // Respaldo solo para el caso raro de correr este script como standalone
    // (fuera del Sheet). Si el script vive dentro del Sheet (Extensiones >
    // Apps Script), ss_() lo resuelve solo con getActiveSpreadsheet() y esta
    // constante nunca se usa — no hace falta tocarla al repegar/redesplegar.
    const SPREADSHEET_ID = '1iqV4x9Iehk6my4iMPa9TB1AYaLCMlVy_giZGOUeW1G0';
    const TIMEZONE = 'America/Mexico_City';
    const RATE_LIMIT_PER_MINUTE = 5;
    const MIN_SUBMIT_MS = 1500; // rechaza submits a <1.5s de cargada la página
    const MAX_UPLOAD_IMAGE_BYTES = 500 * 1024; // 500KB — comprobante de pago; ya llega en WebP comprimida por el navegador, esto es el límite duro del servidor
    const MAX_CATALOG_IMAGE_BYTES = 200 * 1024; // 200KB — fotos de platillos del catálogo, límite propio más estricto (ver resizeImageToBase64_ en admin-catalogo.js)
    const MAX_INCIDENT_PHOTO_BYTES = 200 * 1024; // 200KB — fotos de reportes de incidencia del cliente, mismo límite que catálogo (ver compressToWebpBase64_ en portal-historial.js)
    const PAYMENT_TIMEOUT_MINUTES = 10; // pedidos por transferencia sin comprobante se auto-cancelan pasado este tiempo — ver checkPaymentTimeouts

    function ss_() {
      const active = SpreadsheetApp.getActiveSpreadsheet();
      if (active) return active;
      if (!SPREADSHEET_ID) throw new Error('SPREADSHEET_ID no configurado (script standalone sin Sheet activo)');
      return SpreadsheetApp.openById(SPREADSHEET_ID);
    }

    function sheet_(name) {
      const ss = ss_();
      let sh = ss.getSheetByName(name);
      if (!sh) {
        // Tolera espacios accidentales o mayúsculas/minúsculas distintas en el
        // nombre real de la pestaña (typo común al crear el Sheet a mano).
        const target = name.trim().toLowerCase();
        sh = ss.getSheets().find((s) => s.getName().trim().toLowerCase() === target) || null;
      }
      if (!sh) throw new Error('Hoja no encontrada: ' + name);
      return sh;
    }

    /** Lee una hoja completa como array de objetos usando la primera fila como headers. */
    function readSheetAsObjects_(name) {
      const sh = sheet_(name);
      const values = sh.getDataRange().getValues();
      if (values.length < 2) return [];
      const headers = values[0].map((h) => String(h).trim());
      return values.slice(1).map((row) => {
        const obj = {};
        headers.forEach((h, i) => { obj[h] = row[i]; });
        return obj;
      });
    }

    function appendRow_(sheetName, obj, headers) {
      const sh = sheet_(sheetName);
      const row = headers.map((h) => (obj[h] !== undefined ? obj[h] : ''));
      sh.appendRow(row);
    }

    /** Navega (o crea) una ruta anidada de carpetas en Drive, ej. ['laTapatia', 'imagenes', 'catalogo']. */
    function getOrCreateFolderPath_(pathParts) {
      let folder = DriveApp.getRootFolder();
      pathParts.forEach((name) => {
        const existing = folder.getFoldersByName(name);
        folder = existing.hasNext() ? existing.next() : folder.createFolder(name);
      });
      return folder;
    }

    /**
     * Manda a la papelera la carpeta del comprobante de pago de un pedido
     * (laTapatia/comprobantes/{order_id}) cuando el pedido llega a un estatus
     * terminal — evita que las capturas se acumulen indefinidamente en Drive.
     * Nunca debe tumbar order.updateStatus si Drive falla.
     */
    function trashPaymentProofFolder_(orderId) {
      try {
        const laTapatia = DriveApp.getRootFolder().getFoldersByName('laTapatia');
        if (!laTapatia.hasNext()) return;
        const comprobantes = laTapatia.next().getFoldersByName('comprobantes');
        if (!comprobantes.hasNext()) return;
        const orderFolders = comprobantes.next().getFoldersByName(orderId);
        while (orderFolders.hasNext()) orderFolders.next().setTrashed(true);
      } catch (err) { /* no debe tumbar order.updateStatus si Drive falla */ }
    }

    /**
     * Prueba manual de setup de Drive para un cliente nuevo. Correr
     * runTestDriveAuth (no testDriveAuth_ directo: los nombres con "_" no
     * aparecen en el dropdown "Ejecutar" del editor) para disparar el diálogo
     * de autorización. Confirma folder + createFile + Drive.Permissions.create
     * (requiere el servicio avanzado Drive API — ver comentario al inicio del
     * archivo). Se puede dejar en el proyecto de forma permanente como
     * herramienta de diagnóstico para futuros clientes.
     */
    function testDriveAuth_() {
      const folder = getOrCreateFolderPath_(['laTapatia', 'imagenes', 'catalogo']);
      const testFile = folder.createFile('test-auth.txt', 'ok', MimeType.PLAIN_TEXT);
      Logger.log('OK crear archivo: ' + testFile.getId());
      Drive.Permissions.create({ role: 'reader', type: 'anyone' }, testFile.getId());
      Logger.log('OK Drive.Permissions.create (requiere servicio avanzado Drive API)');
      testFile.setTrashed(true);
      Logger.log('Archivo de prueba borrado.');
    }

    /** Wrapper sin "_" para que aparezca en el dropdown "Ejecutar" del editor. */
    function runTestDriveAuth() {
      testDriveAuth_();
    }

    /** Normaliza un nombre a slug ascii-kebab para usarlo como product_id legible. */
    function slugify_(text) {
      const combiningMarks = new RegExp('[' + String.fromCharCode(0x0300) + '-' + String.fromCharCode(0x036f) + ']', 'g');
      return String(text)
        .normalize('NFD').replace(combiningMarks, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    }

    /** Verifica el ID token de Google Sign-In contra el endpoint oficial de Google. Nunca confiar en el email declarado por el cliente sin esto. */
    function verifyIdToken_(idToken) {
      if (!idToken) return null;
      const resp = UrlFetchApp.fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
        { muteHttpExceptions: true }
      );
      if (resp.getResponseCode() !== 200) return null;
      const payload = JSON.parse(resp.getContentText());
      if (!payload.email || payload.email_verified !== 'true') return null;
      return { email: payload.email.toLowerCase(), name: payload.name || '' };
    }

    function requireRole_(idToken, role) {
      const user = verifyIdToken_(idToken);
      if (!user) throw new Error('No autorizado: token inválido');

      if (role === 'ADDV') {
        if (!user.email.endsWith('@addv.mx')) throw new Error('No autorizado: dominio no permitido');
        return user;
      }

      const sheetName = role === 'STAFF' ? 'STAFF' : role === 'DRIVERS' ? 'DRIVERS' : null;
      if (sheetName) {
        const rows = readSheetAsObjects_(sheetName);
        const match = rows.find((r) => String(r.email).toLowerCase() === user.email && r.active);
        if (!match) throw new Error('No autorizado: no está en la whitelist ' + role);
        return user;
      }

      // role === 'ANY' → cualquier cuenta Google verificada (cliente)
      return user;
    }

    /** Rate limit simple por sesión usando CacheService. */
    function requireAnyRole_(idToken, roles) {
      let lastErr = null;
      for (const role of roles) {
        try { return requireRole_(idToken, role); } catch (e) { lastErr = e; }
      }
      throw lastErr || new Error('No autorizado');
    }

    function checkRateLimit_(sessionId, opts) {
      const o = opts || {};
      const cache = CacheService.getScriptCache();
      const key = (o.prefix || 'rl_') + sessionId;
      const limit = o.limit || RATE_LIMIT_PER_MINUTE;
      const count = Number(cache.get(key) || 0);
      if (count >= limit) throw new Error('Demasiadas solicitudes, intenta más tarde');
      cache.put(key, String(count + 1), 60);
    }

    /**
     * Techo global independiente del sessionId (que el cliente controla y puede
     * rotar libremente). checkRateLimit_ por sí solo no frena un script que
     * manda un sessionId nuevo en cada request; este contador, con una sola
     * key fija compartida por todos los llamantes, sí. Pensado como fusible de
     * costo para acciones que algún día lleguen a pegarle a un proveedor de
     * pago (ej. geocodificación), no como límite de uso normal.
     */
    function checkGlobalRateLimit_(key, limit, windowSeconds) {
      const cache = CacheService.getScriptCache();
      const count = Number(cache.get(key) || 0);
      if (count >= limit) throw new Error('El buscador de direcciones está saturado, intenta en unos minutos');
      cache.put(key, String(count + 1), windowSeconds);
    }

    function withLock_(fn) {
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    }

    function nextFolio_() {
      return withLock_(() => {
        const props = PropertiesService.getScriptProperties();
        const current = Number(props.getProperty('last_folio') || 0) + 1;
        props.setProperty('last_folio', String(current));
        return '#TA-' + String(current).padStart(4, '0');
      });
    }

    function logAudit_(actorEmail, action, entity, entityId, before, after) {
      appendRow_('LOG', {
        timestamp: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
        actor_email: actorEmail,
        action: action,
        entity: entity,
        entity_id: entityId,
        before: JSON.stringify(before || {}),
        after: JSON.stringify(after || {})
      }, ['timestamp', 'actor_email', 'action', 'entity', 'entity_id', 'before', 'after']);
    }

    // ---------------------------------------------------------------------------
    // Geocodificación (Nominatim / OpenStreetMap — gratis, respeta 1 req/seg)
    // ---------------------------------------------------------------------------

    /**
     * Geocodifica la dirección del pedido al confirmarlo (order.create). Lleva
     * el mismo sesgo a Morelia (countrycodes + viewbox sin restringir duro) que
     * geocodeSearchMulti_ — sin esto, una dirección con poco detalle (ej. solo
     * "Reyna Xochitl 170, Morelia, Michoacán") puede perder contra una calle del
     * mismo nombre en otro estado, porque Nominatim no sabe que "Morelia" debe
     * pesar más que el resto de la consulta. Bug real encontrado en producción:
     * 3 pedidos geocodificados a Zapopan/Jalisco en vez de Morelia.
     */
    function geocodeAddress_(address) {
      const cache = CacheService.getScriptCache();
      const cacheKey = 'geo_' + address;
      const cached = cache.get(cacheKey);
      if (cached) return JSON.parse(cached);

      Utilities.sleep(1000); // respeta política de uso de Nominatim
      const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1' +
        '&countrycodes=mx&viewbox=-101.35,19.85,-100.95,19.55&bounded=0' +
        '&q=' + encodeURIComponent(address);
      const resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { 'User-Agent': 'LaTapatiaAhogadas/1.0 (contacto@addv.mx)' }
      });
      if (resp.getResponseCode() !== 200) return null;
      const results = JSON.parse(resp.getContentText());
      if (!results.length) return null;
      const result = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
      cache.put(cacheKey, JSON.stringify(result), 21600); // 6h
      return result;
    }

    /** Reverse geocoding: lat/lng -> dirección legible + CP/colonia. Usado por el pin arrastrable del checkout. */
    function reverseGeocode_(lat, lng) {
      const cache = CacheService.getScriptCache();
      const cacheKey = 'georev_' + lat + '_' + lng;
      const cached = cache.get(cacheKey);
      if (cached) return JSON.parse(cached);

      Utilities.sleep(1000); // respeta política de uso de Nominatim
      const url = 'https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng);
      const resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { 'User-Agent': 'LaTapatiaAhogadas/1.0 (contacto@addv.mx)' }
      });
      if (resp.getResponseCode() !== 200) return null;
      const result = JSON.parse(resp.getContentText());
      if (!result || !result.display_name) return null;
      const addr = result.address || {};
      const out = {
        address: result.display_name,
        cp: addr.postcode || '',
        colonia: addr.suburb || addr.neighbourhood || addr.quarter || ''
      };
      cache.put(cacheKey, JSON.stringify(out), 21600); // 6h
      return out;
    }

    function action_geoReverseGeocode_(payload, sessionId) {
      checkRateLimit_(sessionId, { prefix: 'rl_geo_', limit: 10 });
      checkGlobalRateLimit_('rl_geo_global', 600, 21600); // fusible: 600 cada 6h, para toda la app
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      if (!lat || !lng) throw new Error('Faltan coordenadas');
      const result = reverseGeocode_(lat, lng);
      if (!result) throw new Error('No se pudo obtener la dirección para ese punto');
      return result;
    }

    /**
     * Forward geocoding con varios resultados — usado en vivo por la barra de
     * búsqueda del checkout (variante "mapa siempre visible"), a diferencia de
     * geocodeAddress_ que solo trae 1 resultado y corre al confirmar el pedido.
     * Sesga a Morelia con viewbox sin restringir duro (bounded=0) para no
     * descartar direcciones reales que caigan justo fuera del cuadro.
     */
    function geocodeSearchMulti_(query) {
      const cache = CacheService.getScriptCache();
      const cacheKey = 'geosearch_' + query.slice(0, 200); // CacheService revienta con keys de más de 250 caracteres
      const cached = cache.get(cacheKey);
      if (cached) return JSON.parse(cached);

      Utilities.sleep(1000); // respeta política de uso de Nominatim
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5' +
        '&countrycodes=mx&viewbox=-101.35,19.85,-100.95,19.55&bounded=0' +
        '&q=' + encodeURIComponent(query);
      const resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { 'User-Agent': 'LaTapatiaAhogadas/1.0 (contacto@addv.mx)' }
      });
      if (resp.getResponseCode() !== 200) return [];
      const results = JSON.parse(resp.getContentText());
      const out = results.map((r) => ({
        label: r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon),
        cp: (r.address && r.address.postcode) || '',
        colonia: (r.address && (r.address.suburb || r.address.neighbourhood || r.address.quarter)) || '',
        precise: !!(r.address && r.address.house_number)
      }));
      cache.put(cacheKey, JSON.stringify(out), 21600); // 6h
      return out;
    }

    function action_geoSearch_(payload, sessionId) {
      checkRateLimit_(sessionId, { prefix: 'rl_geo_', limit: 10 });
      checkGlobalRateLimit_('rl_geo_global', 600, 21600); // fusible: 600 cada 6h, para toda la app
      const q = String(payload.q || '').trim();
      if (q.length < 4) throw new Error('Escribe al menos 4 caracteres para buscar');
      if (q.length > 200) throw new Error('Búsqueda demasiado larga');
      return { results: geocodeSearchMulti_(q) };
    }

    function distanceKm_(lat1, lng1, lat2, lng2) {
      const R = 6371;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLng = (lng2 - lng1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    /**
     * Tarifario configurable por km (reemplaza las 3 zonas fijas Z1/Z2/Z3).
     * config.delivery_tariff_table es JSON [{"km":1,"cost":40}, ...] guardado como
     * texto en una sola celda de CONFIG (incluso un arreglo de longitud variable
     * no cabe en columnas fijas de Sheet). Redondeo: la distancia baja al km
     * cerrado salvo que el sobrante pase de 300 m (0.3 km), en cuyo caso se cobra
     * el km completo siguiente — regla confirmada con el negocio.
     * Más allá del último km de la tabla, cada km extra sube
     * delivery_extra_km_cost. Pasando delivery_max_km, la entrega no está
     * disponible (el checkout debe ofrecer solo recoger en sucursal).
     */
    function resolveDeliveryTariff_(distanceKm, config) {
      const maxKm = Number(config.delivery_max_km || 0);
      if (maxKm && distanceKm > maxKm) return { available: false };

      let table;
      try { table = JSON.parse(config.delivery_tariff_table || '[]'); } catch (e) { table = []; }
      if (!table.length) return { available: false };

      const byKm = {};
      table.forEach((row) => { byKm[Number(row.km)] = Number(row.cost); });

      let tier = Math.floor(distanceKm);
      const remainder = distanceKm - tier;
      if (remainder > 0.3) tier += 1;
      if (tier < 1) tier = 1;

      if (byKm[tier] !== undefined) return { available: true, km: tier, cost: byKm[tier] };

      const knownKms = Object.keys(byKm).map(Number);
      const lastKm = Math.max.apply(null, knownKms);
      const extraCost = Number(config.delivery_extra_km_cost || 0);
      return { available: true, km: tier, cost: byKm[lastKm] + (tier - lastKm) * extraCost };
    }

    // ---------------------------------------------------------------------------
    // Acciones
    // ---------------------------------------------------------------------------

    function action_catalogRead_() {
      const rows = readSheetAsObjects_('CATALOGO').filter((r) => r.active);
      return { products: rows };
    }

    function action_catalogReadAll_() {
      return { products: readSheetAsObjects_('CATALOGO') };
    }

    function action_configRead_() {
      const rows = readSheetAsObjects_('CONFIG');
      const config = rows[0] || {};
      // Si alguna vez una celda hours_<dia>_open/close se guardó sin forzar
      // formato texto, Sheets la auto-detecta como Hora y getValues() regresa
      // un Date (serial desde 1899-12-30) en vez del string "HH:mm" que espera
      // business-hours.js — normalizamos aquí para que una celda ya corrompida
      // no rompa el render sin tener que tocar el Sheet a mano.
      Object.keys(config).forEach((key) => {
        if (/^hours_.*_(open|close)$/.test(key) && config[key] instanceof Date) {
          config[key] = Utilities.formatDate(config[key], TIMEZONE, 'HH:mm');
        }
      });
      return { config: config };
    }

    /**
     * Versión pública de config.read (se llama sin login desde cualquier página)
     * — nunca debe incluir los datos de la cuenta bancaria. Esos solo se exponen
     * en order.create (justo tras crear un pedido por transferencia) y en
     * order.trackingRead (mientras el pago siga pendiente), nunca de forma
     * permanente a cualquier visitante.
     */
    function action_configReadPublic_() {
      const full = action_configRead_().config;
      const filtered = Object.assign({}, full);
      delete filtered.bank_account_name;
      delete filtered.bank_account_bank;
      delete filtered.bank_account_number;
      return { config: filtered };
    }

    function action_configUpdate_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CONFIG');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        if (values.length < 2) throw new Error('Hoja CONFIG sin fila de datos — crear la primera fila manualmente');
        const before = {};
        headers.forEach((h, i) => { before[h] = values[1][i]; });
        Object.keys(payload).forEach((key) => {
          const col = headers.indexOf(key);
          if (col < 0) return;
          const range = sh.getRange(2, col + 1);
          // Fuerza texto plano en hours_*_open/close para que Sheets nunca las
          // vuelva a auto-convertir a tipo Hora (ver nota en action_configRead_).
          if (/^hours_.*_(open|close)$/.test(key)) range.setNumberFormat('@');
          range.setValue(payload[key]);
        });
        logAudit_(user.email, 'config.update', 'CONFIG', 'default', before, payload);
        return { ok: true };
      });
    }

    /**
     * Cotización de envío en vivo, antes de confirmar el pedido — el checkout la
     * llama cada vez que el pin de dirección queda en estado 'ok'/'approx' para
     * mostrar el costo antes de pagar. No crea nada, no requiere sesión; el
     * cálculo real y autoritativo se repite en action_orderCreate_ (nunca se
     * confía en lo que haya mostrado el cliente).
     */
    function action_deliveryQuote_(payload) {
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      if (!lat || !lng) throw new Error('Faltan coordenadas');

      const config = action_configRead_().config;
      if (!config.delivery_enabled) return { available: false, reason: 'disabled' };

      const branches = readSheetAsObjects_('SUCURSALES');
      const branch = branches.find((b) => b.branch_id === payload.branch_id) || branches[0];
      if (!branch || !branch.latitude || !branch.longitude) return { available: false, reason: 'no_branch' };

      const km = distanceKm_(Number(branch.latitude), Number(branch.longitude), lat, lng);
      const tariff = resolveDeliveryTariff_(km, config);
      if (!tariff.available) return { available: false, reason: 'out_of_range', distance_km: Math.round(km * 10) / 10 };
      return { available: true, cost: tariff.cost, km: tariff.km, distance_km: Math.round(km * 10) / 10 };
    }

    /** Columna por nombre, 1-based para getRange — error claro en vez de que getRange reviente si falta en la hoja real. */
    function requireCol_(headers, name) {
      const col = headers.indexOf(name);
      if (col < 0) throw new Error('Falta la columna "' + name + '" en la hoja — revisa el esquema.');
      return col + 1;
    }

    /** Evita inyección de fórmulas en Sheets: si el valor empezaría como fórmula (=, +, -, @), se guarda como texto literal. */
    function sanitizeSheetText_(value) {
      const str = String(value == null ? '' : value);
      return /^[=+\-@]/.test(str) ? "'" + str : str;
    }

    /** Resuelve precio y nombre reales desde CATALOGO — nunca se confía en lo que mande el navegador. */
    function resolveOrderItems_(items) {
      const byId = {};
      readSheetAsObjects_('CATALOGO').forEach((p) => { byId[p.product_id] = p; });
      return (items || []).map((it) => {
        const product = byId[it.product_id];
        if (!product || !product.active) throw new Error('Uno de los productos del carrito ya no está disponible.');
        const quantity = Math.floor(Number(it.quantity));
        if (!quantity || quantity < 1) throw new Error('Cantidad inválida en el carrito.');
        return {
          product_id: product.product_id,
          name: product.name,
          price: Number(product.price),
          quantity: quantity,
          salsa: it.salsa || ''
        };
      });
    }

    function action_orderCreate_(payload, sessionId, idToken) {
      checkRateLimit_(sessionId);
      if (payload.clientLoadedAt && (Date.now() - Number(payload.clientLoadedAt)) < MIN_SUBMIT_MS) {
        throw new Error('Solicitud rechazada');
      }
      if (payload.payment_method !== 'efectivo' && payload.payment_method !== 'transferencia') {
        throw new Error('Falta elegir la forma de pago');
      }

      // El email del cliente nunca se toma del payload declarado por el
      // navegador — solo del token de Google verificado, si vino uno.
      let customerEmail = '';
      if (idToken) {
        const verifiedUser = verifyIdToken_(idToken);
        if (verifiedUser) customerEmail = verifiedUser.email;
      }

      const folio = nextFolio_();
      let deliveryFee = 0;
      let driverPayout = 0;
      let deliveryZone = '';
      let deliveryLat = '';
      let deliveryLng = '';
      let promoApplied = false;

      if (payload.order_type === 'delivery') {
        const config = action_configRead_().config;
        if (!config.delivery_enabled) throw new Error('La entrega a domicilio no está disponible por el momento — elige recoger en sucursal.');
        const branch = readSheetAsObjects_('SUCURSALES').find((b) => b.branch_id === payload.branch_id);

        // El cliente ya confirmó un pin preciso en el mapa antes de pagar — se usa
        // tal cual en vez de volver a adivinar la dirección por texto (eso podía
        // fallar distinto al intento que el cliente ya vio funcionar, y tronaba
        // el pedido aunque el mapa se viera bien). Solo se re-geocodifica como
        // respaldo si por algún motivo no llegó lat/lng (cliente viejo en caché).
        let dest = null;
        if (payload.delivery_lat && payload.delivery_lng) {
          dest = { lat: Number(payload.delivery_lat), lng: Number(payload.delivery_lng) };
        } else {
          dest = geocodeAddress_(payload.delivery_address);
        }
        if (dest) { deliveryLat = dest.lat; deliveryLng = dest.lng; }
        if (!branch || !dest || !branch.latitude || !branch.longitude) {
          throw new Error('No se pudo calcular el costo de envío para esa dirección — intenta de nuevo o elige recoger en sucursal.');
        }
        const km = distanceKm_(Number(branch.latitude), Number(branch.longitude), dest.lat, dest.lng);
        const tariff = resolveDeliveryTariff_(km, config);
        if (!tariff.available) throw new Error('Tu dirección está fuera de nuestra zona de entrega — elige recoger en sucursal.');
        deliveryFee = tariff.cost;
        driverPayout = tariff.cost;
        deliveryZone = tariff.km + 'km';

        // Sistema de promociones: si el cliente logueado ya ganó un envío gratis
        // (por pedidos entregados seguidos), se autoaplica aquí — nunca se le
        // pide un código, nunca se confía en nada declarado por el cliente. El
        // negocio absorbe el costo frente al cliente (deliveryFee a 0), pero el
        // repartidor igual recorrió la distancia — driverPayout conserva el
        // costo real del tarifario para que su ganancia no dependa de la promo.
        if (config.promo_enabled && customerEmail) {
          if (tryRedeemFreeDelivery_(customerEmail)) {
            deliveryFee = 0;
            promoApplied = true;
          }
        }
      }

      const resolvedItems = resolveOrderItems_(payload.items);
      const subtotal = resolvedItems.reduce((sum, it) => sum + it.price * it.quantity, 0);

      // Referencia de transferencia = el folio sin símbolos — ya es único, y
      // facilita conciliar el estado de cuenta contra el pedido sin inventar
      // un segundo identificador.
      const paymentMethod = payload.payment_method;
      const paymentReference = paymentMethod === 'transferencia' ? folio.replace(/[^A-Za-z0-9]/g, '') : '';
      const paymentStatus = paymentMethod === 'transferencia' ? 'pendiente' : '';

      const order = {
        order_id: folio,
        created_at: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
        customer_name: sanitizeSheetText_(payload.customer_name),
        customer_phone: sanitizeSheetText_(payload.customer_phone),
        customer_email: customerEmail,
        items: JSON.stringify(resolvedItems),
        subtotal: subtotal,
        delivery_fee: deliveryFee,
        driver_payout: driverPayout,
        total: subtotal + deliveryFee,
        notes: sanitizeSheetText_(payload.notes),
        order_type: payload.order_type || 'pickup',
        delivery_address: sanitizeSheetText_(payload.delivery_address),
        delivery_zone: deliveryZone,
        delivery_lat: deliveryLat,
        delivery_lng: deliveryLng,
        cash_denomination: payload.cash_denomination || '',
        branch_id: payload.branch_id || '',
        status: 'pendiente',
        driver_id: '',
        driver_lat: '',
        driver_lng: '',
        driver_ping_at: '',
        delivery_token: '',
        delivery_token_status: '',
        source: 'sitio',
        whatsapp_sent: false,
        internal_notes: '',
        reject_reason: '',
        promo_applied: promoApplied,
        driver_payment_status: '',
        address_reference: sanitizeSheetText_(payload.address_reference),
        payment_method: paymentMethod,
        payment_reference: paymentReference,
        payment_status: paymentStatus,
        payment_proof_url: ''
      };

      // Este orden debe calzar EXACTO con el de las columnas reales en la hoja
      // PEDIDOS (appendRow_ escribe por posición, no por nombre de encabezado) —
      // confirmado contra la hoja real del negocio, no es el orden "limpio" que
      // uno esperaría a simple vista.
      const headers = ['order_id', 'created_at', 'customer_name', 'customer_phone', 'customer_email', 'items', 'subtotal', 'delivery_fee', 'total', 'notes', 'order_type', 'delivery_address', 'delivery_zone', 'delivery_lat', 'delivery_lng', 'cash_denomination', 'branch_id', 'status', 'driver_id', 'driver_lat', 'driver_lng', 'driver_ping_at', 'source', 'whatsapp_sent', 'internal_notes', 'delivery_token', 'delivery_token_status', 'reject_reason', 'promo_applied', 'driver_payment_status', 'address_reference', 'driver_payout', 'payment_method', 'payment_reference', 'payment_status', 'payment_proof_url'];
      appendRow_('PEDIDOS', order, headers);
      logAudit_(payload.customer_email || 'invitado', 'order.create', 'PEDIDOS', folio, null, order);

      const response = { order_id: folio, subtotal: subtotal, delivery_fee: deliveryFee, delivery_zone: deliveryZone, total: order.total, promo_applied: promoApplied, payment_method: paymentMethod };
      if (paymentMethod === 'transferencia') {
        const config = action_configRead_().config;
        response.payment_reference = paymentReference;
        response.bank_account_name = config.bank_account_name || '';
        response.bank_account_bank = config.bank_account_bank || '';
        response.bank_account_number = config.bank_account_number || '';
      }
      return response;
    }

    /** Consume un crédito de envío gratis si el cliente tiene alguno disponible. Devuelve true si lo aplicó. */
    function tryRedeemFreeDelivery_(email) {
      return withLock_(() => {
        const sh = sheet_('CLIENTES');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const emailCol = headers.indexOf('email');
        const creditsCol = headers.indexOf('promo_free_delivery_credits');
        if (creditsCol < 0) return false;
        for (let i = 1; i < values.length; i++) {
          if (String(values[i][emailCol]).toLowerCase() === email) {
            const credits = Number(values[i][creditsCol] || 0);
            if (credits > 0) {
              sh.getRange(i + 1, creditsCol + 1).setValue(credits - 1);
              return true;
            }
            return false;
          }
        }
        return false;
      });
    }

    /**
     * Suma 1 al contador de pedidos entregados seguidos del cliente; si llega a
     * un múltiplo del umbral configurado, le otorga un crédito de envío gratis
     * y le avisa por correo (la campana lo recoge sola comparando el conteo de
     * créditos en cada poll de client.getProfile).
     */
    /** Único call site: action_orderUpdateStatus_, ya dentro de su propio withLock_ — no abre uno propio (ver nota de nested lock). */
    function awardPromoProgress_(email) {
      const config = action_configRead_().config;
      if (!config.promo_enabled) return;
      const threshold = Number(config.promo_orders_threshold || 0);
      if (!threshold) return;
      const sh = sheet_('CLIENTES');
      const values = sh.getDataRange().getValues();
      const headers = values[0];
      const emailCol = headers.indexOf('email');
      const consecCol = headers.indexOf('promo_consecutive_orders');
      const creditsCol = headers.indexOf('promo_free_delivery_credits');
      const nameCol = headers.indexOf('name');
      if (consecCol < 0 || creditsCol < 0) return;
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][emailCol]).toLowerCase() === email) {
          const consec = Number(values[i][consecCol] || 0) + 1;
          sh.getRange(i + 1, consecCol + 1).setValue(consec);
          if (consec % threshold === 0) {
            const credits = Number(values[i][creditsCol] || 0) + 1;
            sh.getRange(i + 1, creditsCol + 1).setValue(credits);
            notifyPromoEarned_(values[i][nameCol], email);
          }
          return;
        }
      }
    }

    function notifyPromoEarned_(name, email) {
      try {
        MailApp.sendEmail({
          to: email,
          subject: '¡Ganaste envío gratis! — La Tapatía Express',
          htmlBody: 'Hola ' + (name || '') + ',<br><br>Gracias por seguir pidiendo con nosotros — tu próximo pedido a domicilio trae el <strong>envío gratis</strong>. Se aplica solo, no necesitas ningún código.<br><br>— La Tapatía Express'
        });
      } catch (err) { /* MailApp puede fallar por cuota diaria — no debe tumbar order.updateStatus */ }
    }

    function findOrderRow_(orderId) {
      const sh = sheet_('PEDIDOS');
      const values = sh.getDataRange().getValues();
      const headers = values[0];
      const idCol = headers.indexOf('order_id');
      for (let i = 1; i < values.length; i++) {
        if (values[i][idCol] === orderId) return { rowIndex: i + 1, headers, row: values[i] };
      }
      return null;
    }

    /**
     * Snapshot compacto de un pedido (cliente, teléfono, qué pidió, cuándo,
     * dónde) a partir de un objeto plano estilo readSheetAsObjects_. Se guarda
     * en INCIDENCIAS al reportar — así el admin sigue viendo el historial del
     * pedido y el teléfono del cliente aunque luego se borre la fila de
     * PEDIDOS (ej. pedidos abandonados que se limpian). Nunca se inventa un
     * dato: si el campo no existía en el pedido, se queda vacío.
     */
    function orderSnapshotFromPlainOrder_(o) {
      let items = [];
      try { items = JSON.parse(o.items || '[]'); } catch (err) { items = []; }
      return {
        created_at: o.created_at || '',
        order_type: o.order_type || '',
        delivery_address: o.delivery_address || '',
        items: items,
        total: o.total,
        customer_name: o.customer_name || '',
        customer_phone: o.customer_phone || ''
      };
    }

    /** Misma snapshot que orderSnapshotFromPlainOrder_, a partir del shape {headers,row} que regresa findOrderRow_. */
    function orderSnapshotFromFoundRow_(found) {
      const obj = {};
      found.headers.forEach((h, i) => { obj[h] = found.row[i]; });
      return orderSnapshotFromPlainOrder_(obj);
    }

    function action_orderUpdateStatus_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        const sh = sheet_('PEDIDOS');
        const statusCol = found.headers.indexOf('status') + 1;
        const before = found.row[statusCol - 1];
        sh.getRange(found.rowIndex, statusCol).setValue(payload.status);
        if (payload.status === 'rechazado' && payload.reject_reason) {
          sh.getRange(found.rowIndex, requireCol_(found.headers, 'reject_reason')).setValue(sanitizeSheetText_(payload.reject_reason));
        }
        // El link de reparto (si lo hay) deja de funcionar en cuanto el pedido
        // termina su ciclo de entrega — es un acceso "mientras se entrega", no permanente.
        if (payload.status === 'entregado' || payload.status === 'cancelado' || payload.status === 'rechazado') {
          const tokenStatusCol = found.headers.indexOf('delivery_token_status') + 1;
          if (tokenStatusCol > 0 && found.row[tokenStatusCol - 1]) {
            sh.getRange(found.rowIndex, tokenStatusCol).setValue('used');
          }
        }
        if (payload.status === 'entregado') {
          const email = String(found.row[found.headers.indexOf('customer_email')] || '').toLowerCase();
          if (email) awardPromoProgress_(email);
          // El repartidor necesita que el negocio le pague el envío aparte (no lo
          // descuenta de efectivo cobrado al cliente) en dos casos: envío de
          // cortesía (tarjeta de sellos, el cliente no paga nada de envío) y
          // pedidos por transferencia (el cliente ya pagó todo en línea, no hay
          // efectivo que entregar). Se marca "pendiente" para el control de pagos.
          const promoAppliedCol = found.headers.indexOf('promo_applied');
          const paymentMethodCol = found.headers.indexOf('payment_method');
          const orderTypeCol = found.headers.indexOf('order_type');
          const isCourtesy = promoAppliedCol >= 0 && found.row[promoAppliedCol] === true;
          const isTransferDelivery = paymentMethodCol >= 0 && found.row[paymentMethodCol] === 'transferencia' &&
            orderTypeCol >= 0 && found.row[orderTypeCol] === 'delivery';
          if (isCourtesy || isTransferDelivery) {
            sh.getRange(found.rowIndex, requireCol_(found.headers, 'driver_payment_status')).setValue('pendiente');
          }
        }
        // Pedido cerrado (en cualquier sentido) — ya no hay razón de negocio para
        // conservar la captura del comprobante, se manda a la papelera de Drive.
        if (['entregado', 'cancelado', 'rechazado', 'abandonado'].indexOf(payload.status) >= 0) {
          const proofCol = found.headers.indexOf('payment_proof_url');
          if (proofCol >= 0 && found.row[proofCol]) {
            trashPaymentProofFolder_(payload.order_id);
            sh.getRange(found.rowIndex, proofCol + 1).setValue('');
          }
        }
        logAudit_(user.email, 'order.updateStatus', 'PEDIDOS', payload.order_id, { status: before }, { status: payload.status });
        return { ok: true };
      });
    }

    /** Admin marca pendiente/pagado la comisión de un envío de cortesía (lo cobra quien entregó, no el cliente). */
    function action_orderDriverPaymentUpdate_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        if (payload.status !== 'pendiente' && payload.status !== 'pagado') {
          throw new Error('Estado de pago inválido');
        }
        const sh = sheet_('PEDIDOS');
        const before = found.row[found.headers.indexOf('driver_payment_status')];
        sh.getRange(found.rowIndex, requireCol_(found.headers, 'driver_payment_status')).setValue(payload.status);
        logAudit_(user.email, 'order.driverPaymentUpdate', 'PEDIDOS', payload.order_id, { driver_payment_status: before }, { driver_payment_status: payload.status });
        return { ok: true };
      });
    }

    /**
     * Lista de envíos que el negocio le debe pagar aparte al repartidor (ya
     * entregados): cortesía (promo_applied=true, tarjeta de sellos) o pedidos
     * por transferencia a domicilio (el cliente ya pagó todo en línea, no hay
     * efectivo que entregar). Para /admin/pagos-repartidor/. Un pedido sin
     * driver_id (entregado por un link de reparto sin repartidor dado de alta en
     * DRIVERS) se agrupa aparte en el frontend — aquí se regresa tal cual viene.
     */
    function action_driverPaymentsList_() {
      const orders = readSheetAsObjects_('PEDIDOS').filter((o) => o.status === 'entregado' &&
        (o.promo_applied === true || (o.payment_method === 'transferencia' && o.order_type === 'delivery')));
      return {
        orders: orders.map((o) => ({
          order_id: o.order_id,
          created_at: o.created_at,
          driver_id: o.driver_id || '',
          driver_payment_status: o.driver_payment_status || 'pendiente',
          driver_payout: o.driver_payout || 0,
          promo_applied: o.promo_applied === true,
          payment_method: o.payment_method || ''
        }))
      };
    }

    /**
     * Valida un link de reparto sin login: el token debe coincidir, seguir
     * 'active', y el pedido no debe estar ya cerrado (entregado/cancelado). Se
     * usa tanto para leer el pedido (delivery.getByToken) como para autorizar
     * acciones del repartidor (actualizar estado, ping de ubicación, incidencia)
     * sin pedir cuenta de Google — es un acceso temporal "mientras se entrega".
     */
    function requireDeliveryToken_(orderId, token) {
      if (!orderId || !token) throw new Error('Este link ya no está disponible.');
      const found = findOrderRow_(orderId);
      if (!found) throw new Error('Este link ya no está disponible.');
      const storedToken = found.row[found.headers.indexOf('delivery_token')];
      const tokenStatus = found.row[found.headers.indexOf('delivery_token_status')];
      const orderStatus = found.row[found.headers.indexOf('status')];
      if (!storedToken || storedToken !== token || tokenStatus !== 'active') {
        throw new Error('Este link ya no está disponible.');
      }
      if (orderStatus === 'entregado' || orderStatus === 'cancelado' || orderStatus === 'abandonado' || orderStatus === 'rechazado') {
        throw new Error('Este link ya no está disponible.');
      }
      return found;
    }

    /** STAFF puede operar cualquier pedido; usado para eximir a STAFF de la validación de dueño del pedido. */
    function isStaff_(email) {
      return readSheetAsObjects_('STAFF').some((r) => String(r.email).toLowerCase() === email && r.active);
    }

    /** Un repartidor logueado (no STAFF) solo puede operar el pedido que tiene asignado. */
    function assertDriverOwnsOrder_(email, orderId) {
      const found = findOrderRow_(orderId);
      if (!found) throw new Error('Pedido no encontrado');
      const driverId = String(found.row[found.headers.indexOf('driver_id')] || '').toLowerCase();
      if (driverId !== email) throw new Error('No autorizado: este pedido no está asignado a tu cuenta');
    }

    /** Autoriza order.updateStatus: por link de reparto, por STAFF (cualquier pedido), o por el repartidor asignado a ESE pedido. */
    function resolveDeliveryActor_(payload, idToken) {
      if (payload.token) {
        requireDeliveryToken_(payload.order_id, payload.token);
        return { email: 'link:' + payload.order_id };
      }
      const user = requireAnyRole_(idToken, ['STAFF', 'DRIVERS']);
      if (!isStaff_(user.email)) assertDriverOwnsOrder_(user.email, payload.order_id);
      return user;
    }

    /** Autoriza driver.pingLocation / incident.report: por link de reparto, o por el repartidor asignado a ESE pedido. */
    function resolveDriverActor_(payload, idToken) {
      if (payload.token) {
        requireDeliveryToken_(payload.order_id, payload.token);
        return { email: 'link:' + payload.order_id };
      }
      const user = requireRole_(idToken, 'DRIVERS');
      assertDriverOwnsOrder_(user.email, payload.order_id);
      return user;
    }

    /** Genera (o regresa) el link de acceso sin login para un pedido — botón "Generar link de reparto" del Kanban. */
    function action_orderGenerateDeliveryLink_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        const token = Utilities.getUuid().replace(/-/g, '');
        const sh = sheet_('PEDIDOS');
        sh.getRange(found.rowIndex, requireCol_(found.headers, 'delivery_token')).setValue(token);
        sh.getRange(found.rowIndex, requireCol_(found.headers, 'delivery_token_status')).setValue('active');
        logAudit_(user.email, 'order.generateDeliveryLink', 'PEDIDOS', payload.order_id, null, { delivery_token_status: 'active' });
        return { ok: true, token: token };
      });
    }

    /**
     * Lo que ve quien abre el link de reparto — folio, cliente, dirección,
     * productos, lo que se cobra y lo que le corresponde al repartidor. Nunca
     * expone más que ESE pedido (nunca una lista de otros pedidos).
     */
    function action_deliveryGetByToken_(payload) {
      const found = requireDeliveryToken_(payload.order_id, payload.token);
      const get = (key) => found.row[found.headers.indexOf(key)];
      const branches = readSheetAsObjects_('SUCURSALES');
      const branch = branches.find((b) => b.branch_id === get('branch_id')) || branches[0];
      return {
        order: {
          order_id: get('order_id'),
          status: get('status'),
          order_type: get('order_type'),
          customer_name: get('customer_name'),
          customer_phone: get('customer_phone'),
          delivery_address: get('delivery_address'),
          delivery_lat: get('delivery_lat'),
          delivery_lng: get('delivery_lng'),
          notes: get('notes'),
          items: get('items'),
          total: get('total'),
          delivery_fee: get('delivery_fee'),
          driver_payout: get('driver_payout'),
          cash_denomination: get('cash_denomination'),
          promo_applied: get('promo_applied') === true,
          payment_method: get('payment_method') || '',
          address_reference: get('address_reference') || ''
        },
        pickup_address: branch ? branch.address : ''
      };
    }

    function action_orderDelete_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        const statusCol = found.headers.indexOf('status');
        const status = found.row[statusCol];
        if (status !== 'pendiente' && status !== 'abandonado') {
          throw new Error('Solo se pueden borrar pedidos pendientes o abandonados');
        }
        sheet_('PEDIDOS').deleteRow(found.rowIndex);
        logAudit_(user.email, 'order.delete', 'PEDIDOS', payload.order_id, { status }, null);
        return { ok: true };
      });
    }

    function action_orderAssignDriver_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        const sh = sheet_('PEDIDOS');
        const driverCol = found.headers.indexOf('driver_id') + 1;
        sh.getRange(found.rowIndex, driverCol).setValue(payload.driver_id);
        logAudit_(user.email, 'order.assignDriver', 'PEDIDOS', payload.order_id, null, { driver_id: payload.driver_id });
        return { ok: true };
      });
    }

    function action_driverList_() {
      const rows = readSheetAsObjects_('DRIVERS');
      const active = rows
        .filter((r) => r.active)
        .map((r) => ({ email: String(r.email).toLowerCase(), name: r.name || r.email }));
      return { drivers: active };
    }

    // Lista completa (activos e inactivos) para la tarjeta "Repartidores" del
    // admin — driver.list de arriba solo trae activos, es lo que usa el
    // selector de asignación del Kanban y no debe cambiar.
    function action_driverListAll_() {
      return { drivers: readSheetAsObjects_('DRIVERS') };
    }

    function action_driverCreate_(payload, user) {
      return withLock_(() => {
        const email = String(payload.email || '').trim().toLowerCase();
        const name = String(payload.name || '').trim();
        if (!email || !email.includes('@')) throw new Error('Email inválido');
        if (!name) throw new Error('Falta el nombre del repartidor');

        const existing = readSheetAsObjects_('DRIVERS');
        if (existing.some((r) => String(r.email).toLowerCase() === email)) {
          throw new Error('Ya existe un repartidor con ese email');
        }

        appendRow_('DRIVERS', { email: email, name: name, active: true }, ['email', 'name', 'active']);
        logAudit_(user.email, 'driver.create', 'DRIVERS', email, null, { email: email, name: name, active: true });
        return { ok: true, driver: { email: email, name: name, active: true } };
      });
    }

    function action_driverToggleActive_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('DRIVERS');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const emailCol = headers.indexOf('email');
        const activeCol = requireCol_(headers, 'active');
        const targetEmail = String(payload.email || '').trim().toLowerCase();
        for (let i = 1; i < values.length; i++) {
          if (String(values[i][emailCol]).toLowerCase() === targetEmail) {
            sh.getRange(i + 1, activeCol).setValue(payload.active);
            logAudit_(user.email, 'driver.toggleActive', 'DRIVERS', targetEmail, null, { active: payload.active });
            return { ok: true };
          }
        }
        throw new Error('Repartidor no encontrado');
      });
    }

    function action_driverMyOrders_(user) {
      const rows = readSheetAsObjects_('PEDIDOS');
      const mine = rows.filter((r) =>
        String(r.driver_id || '').toLowerCase() === user.email &&
        (r.status === 'listo' || r.status === 'en_reparto')
      );
      return { orders: mine };
    }

    function action_driverMyDeliveries_(user) {
      const rows = readSheetAsObjects_('PEDIDOS');
      const mine = rows.filter((r) =>
        String(r.driver_id || '').toLowerCase() === user.email && r.status === 'entregado'
      );
      return { orders: mine };
    }

    function action_driverPingLocation_(payload, user) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        const sh = sheet_('PEDIDOS');
        const latCol = found.headers.indexOf('driver_lat') + 1;
        const lngCol = found.headers.indexOf('driver_lng') + 1;
        const pingCol = found.headers.indexOf('driver_ping_at') + 1;
        sh.getRange(found.rowIndex, latCol).setValue(payload.lat);
        sh.getRange(found.rowIndex, lngCol).setValue(payload.lng);
        sh.getRange(found.rowIndex, pingCol).setValue(new Date().toISOString());
        return { ok: true };
      });
    }

    function action_orderList_(payload) {
      const rows = readSheetAsObjects_('PEDIDOS');
      const statusFilter = payload && payload.status;
      const filtered = statusFilter ? rows.filter((r) => r.status === statusFilter) : rows;
      return { orders: filtered };
    }

    function action_orderListMine_(user) {
      const rows = readSheetAsObjects_('PEDIDOS');
      const mine = rows.filter((r) => String(r.customer_email || '').toLowerCase() === user.email);
      return { orders: mine };
    }

    function action_orderTrackingRead_(payload) {
      checkRateLimit_('track_' + payload.order_id);
      const found = findOrderRow_(payload.order_id);
      if (!found) throw new Error('Pedido no encontrado');
      const get = (key) => found.row[found.headers.indexOf(key)];
      if (!payload.customer_phone || String(get('customer_phone')) !== String(payload.customer_phone)) {
        throw new Error('No autorizado');
      }
      const order = {
        order_id: get('order_id'),
        status: get('status'),
        created_at: get('created_at'),
        total: get('total'),
        subtotal: get('subtotal'),
        delivery_fee: get('delivery_fee'),
        order_type: get('order_type'),
        items: get('items'),
        reject_reason: get('reject_reason') || '',
        payment_method: get('payment_method') || '',
        payment_status: get('payment_status') || '',
        payment_proof_url: get('payment_proof_url') || ''
      };
      // Los datos bancarios y la referencia solo se vuelven a mostrar mientras el
      // pago siga pendiente — en cuanto el cliente confirma "Ya pagué"
      // (order.reportPayment) desaparecen también de esta misma consulta, no
      // solo de la pantalla que ya tenía abierta.
      if (order.payment_method === 'transferencia' && get('payment_status') === 'pendiente') {
        const config = action_configRead_().config;
        order.payment_reference = get('payment_reference') || '';
        order.bank_account_name = config.bank_account_name || '';
        order.bank_account_bank = config.bank_account_bank || '';
        order.bank_account_number = config.bank_account_number || '';
      }
      return { order: order };
    }

    /**
     * Cliente confirma que ya hizo la transferencia — folio+teléfono como llave,
     * igual que order.trackingRead. Oculta los datos bancarios del lado del
     * cliente desde ese momento. La captura ya llega en WebP comprimida por el
     * navegador (≤500KB) — toda imagen que sube el sitio sigue la misma regla.
     * Sin captura no hay "reportado": el pedido se queda pendiente de pago y el
     * admin no puede Aceptarlo todavía.
     */
    function action_orderReportPayment_(payload) {
      return withLock_(() => {
        const found = findOrderRow_(payload.order_id);
        if (!found) throw new Error('Pedido no encontrado');
        if (!payload.customer_phone || String(found.row[found.headers.indexOf('customer_phone')]) !== String(payload.customer_phone)) {
          throw new Error('No autorizado');
        }
        const statusCol = found.headers.indexOf('payment_status');
        if (statusCol < 0) throw new Error('Falta la columna "payment_status" en la hoja — revisa el esquema.');
        if (found.row[statusCol] !== 'pendiente') return { ok: true, payment_proof_url: found.row[found.headers.indexOf('payment_proof_url')] || '' }; // ya estaba reportado — idempotente

        if (payload.proof_mime_type !== 'image/webp') throw new Error('La captura debe mandarse en formato WebP');
        if (!payload.proof_base64Data) throw new Error('Falta adjuntar la captura del pago');
        const bytes = Utilities.base64Decode(payload.proof_base64Data);
        if (bytes.length > MAX_UPLOAD_IMAGE_BYTES) throw new Error('La imagen pesa demasiado (máx 500KB)');

        const folder = getOrCreateFolderPath_(['laTapatia', 'comprobantes', payload.order_id]);
        const blob = Utilities.newBlob(bytes, 'image/webp', payload.order_id + '-comprobante-' + Date.now() + '.webp');
        const file = folder.createFile(blob);
        Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.getId());
        const proofUrl = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';

        sh_setPaymentProofUrl_(found, proofUrl);
        sh_setPaymentStatus_(found, 'reportado');
        return { ok: true, payment_proof_url: proofUrl };
      });
    }

    function sh_setPaymentProofUrl_(found, url) {
      const sh = sheet_('PEDIDOS');
      sh.getRange(found.rowIndex, requireCol_(found.headers, 'payment_proof_url')).setValue(url);
    }

    function sh_setPaymentStatus_(found, status) {
      const sh = sheet_('PEDIDOS');
      sh.getRange(found.rowIndex, requireCol_(found.headers, 'payment_status')).setValue(status);
    }

    /**
     * Cancela pedidos por transferencia que llevan más de
     * PAYMENT_TIMEOUT_MINUTES sin comprobante de pago. Pensada para correr
     * sola cada 5 min vía trigger de tiempo (ver setupPaymentTimeoutTrigger) —
     * nunca cancela antes del minuto 10, puede tardar unos minutos de más
     * según cuándo caiga el trigger.
     */
    function action_checkPaymentTimeouts_() {
      const values = sheet_('PEDIDOS').getDataRange().getValues();
      const headers = values[0];
      const statusCol = headers.indexOf('status');
      const paymentMethodCol = headers.indexOf('payment_method');
      const paymentStatusCol = headers.indexOf('payment_status');
      const createdAtCol = headers.indexOf('created_at');
      const orderIdCol = headers.indexOf('order_id');
      const cutoffMs = PAYMENT_TIMEOUT_MINUTES * 60 * 1000;
      const now = Date.now();

      const timedOutIds = [];
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        if (row[paymentMethodCol] !== 'transferencia') continue;
        if (row[paymentStatusCol] !== 'pendiente') continue;
        if (row[statusCol] !== 'pendiente') continue;
        const createdAt = new Date(row[createdAtCol]).getTime();
        if (isNaN(createdAt)) continue;
        if (now - createdAt >= cutoffMs) timedOutIds.push(row[orderIdCol]);
      }

      timedOutIds.forEach((orderId) => {
        withLock_(() => {
          const found = findOrderRow_(orderId);
          if (!found) return;
          // Re-checa por si el comprobante llegó justo mientras se armaba esta lista.
          if (found.row[found.headers.indexOf('payment_status')] !== 'pendiente') return;
          if (found.row[found.headers.indexOf('status')] !== 'pendiente') return;
          const sh = sheet_('PEDIDOS');
          sh.getRange(found.rowIndex, requireCol_(found.headers, 'status')).setValue('cancelado');
          sh.getRange(found.rowIndex, requireCol_(found.headers, 'reject_reason')).setValue(
            'Cancelado automáticamente: no llegó el comprobante de pago dentro de los ' + PAYMENT_TIMEOUT_MINUTES + ' minutos.'
          );
          trashPaymentProofFolder_(orderId);
          logAudit_('system:paymentTimeout', 'order.updateStatus', 'PEDIDOS', orderId, { status: 'pendiente' }, { status: 'cancelado' });
        });
      });

      return { ok: true, cancelled: timedOutIds.length };
    }

    /** Wrapper sin "_" — necesario para el trigger de tiempo y para poder correrla a mano desde el editor. */
    function checkPaymentTimeouts() {
      action_checkPaymentTimeouts_();
    }

    /**
     * Correr UNA SOLA VEZ desde el editor (dropdown "Ejecutar") después de
     * pegar este archivo — instala el trigger de tiempo que cancela pedidos
     * con transferencia pendiente hace más de PAYMENT_TIMEOUT_MINUTES.
     * Idempotente: borra cualquier trigger previo de checkPaymentTimeouts
     * antes de crear uno nuevo, para que no queden duplicados si se vuelve a
     * correr por accidente (ej. tras repegar el archivo en un redeploy).
     */
    function setupPaymentTimeoutTrigger() {
      ScriptApp.getProjectTriggers().forEach((t) => {
        if (t.getHandlerFunction() === 'checkPaymentTimeouts') ScriptApp.deleteTrigger(t);
      });
      ScriptApp.newTrigger('checkPaymentTimeouts').timeBased().everyMinutes(5).create();
      Logger.log('Trigger instalado: checkPaymentTimeouts cada 5 min.');
    }

    function action_catalogUpdatePrice_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        const priceCol = headers.indexOf('price') + 1;
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            const before = values[i][priceCol - 1];
            sh.getRange(i + 1, priceCol).setValue(payload.price);
            logAudit_(user.email, 'catalog.updatePrice', 'CATALOGO', payload.product_id, { price: before }, { price: payload.price });
            return { ok: true };
          }
        }
        throw new Error('Producto no encontrado');
      });
    }

    function action_catalogUpdateDetails_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            const before = {};
            const after = {};
            ['name', 'category_id', 'category', 'price', 'short_description'].forEach((field) => {
              if (payload[field] === undefined) return;
              const col = headers.indexOf(field) + 1;
              if (col <= 0) return;
              before[field] = values[i][col - 1];
              after[field] = payload[field];
              sh.getRange(i + 1, col).setValue(payload[field]);
            });
            logAudit_(user.email, 'catalog.updateDetails', 'CATALOGO', payload.product_id, before, after);
            return { ok: true };
          }
        }
        throw new Error('Producto no encontrado');
      });
    }

    function action_catalogApprovePrice_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        const col = requireCol_(headers, 'requiresValidation');
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            sh.getRange(i + 1, col).setValue(false);
            logAudit_(user.email, 'catalog.approvePrice', 'CATALOGO', payload.product_id, { requiresValidation: true }, { requiresValidation: false });
            return { ok: true };
          }
        }
        throw new Error('Producto no encontrado');
      });
    }

    function action_catalogToggleAvailability_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        const col = requireCol_(headers, 'active');
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            sh.getRange(i + 1, col).setValue(payload.active);
            logAudit_(user.email, 'catalog.toggleAvailability', 'CATALOGO', payload.product_id, null, { active: payload.active });
            return { ok: true };
          }
        }
        throw new Error('Producto no encontrado');
      });
    }

    // Antojos del Home ("Favoritos de la Casa") se limitan a máx. 3 / mín. 1 —
    // validado aquí también porque el botón del admin no es la única puerta
    // (dos pestañas abiertas, o una llamada directa a la API, no deben poder
    // dejar la sección en 0 ni en 4+).
    function action_catalogToggleFeatured_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        const col = requireCol_(headers, 'featured');
        const currentCount = values.slice(1).filter((row) => row[col - 1] === true).length;
        let rowIndex = -1;
        let wasFeatured = false;
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            rowIndex = i;
            wasFeatured = values[i][col - 1] === true;
            break;
          }
        }
        if (rowIndex === -1) throw new Error('Producto no encontrado');

        if (payload.featured && !wasFeatured && currentCount >= 3) {
          throw new Error('Ya hay 3 antojos activos. Desactiva uno antes de agregar otro.');
        }
        if (!payload.featured && wasFeatured && currentCount <= 1) {
          throw new Error('Debe quedar al menos 1 antojo activo.');
        }

        sh.getRange(rowIndex + 1, col).setValue(payload.featured);
        logAudit_(user.email, 'catalog.toggleFeatured', 'CATALOGO', payload.product_id, { featured: wasFeatured }, { featured: payload.featured });
        return { ok: true };
      });
    }

    function action_catalogSeed_(payload, user) {
      return withLock_(() => {
        const products = payload.products || [];
        if (!products.length) throw new Error('Sin productos que precargar');
        const headers = ['product_id', 'category_id', 'category', 'name', 'short_description', 'description', 'price', 'image', 'active', 'featured', 'sort_order', 'tags', 'options', 'extras', 'branch_id', 'requiresValidation'];
        const sh = sheet_('CATALOGO');
        const existingIds = readSheetAsObjects_('CATALOGO').map((r) => r.product_id);
        let added = 0;
        products.forEach((p) => {
          if (existingIds.indexOf(p.product_id) !== -1) return;
          const row = headers.map((h) => {
            const v = p[h];
            if (v === undefined || v === null) return '';
            return Array.isArray(v) ? JSON.stringify(v) : v;
          });
          sh.appendRow(row);
          added++;
        });
        logAudit_(user.email, 'catalog.seed', 'CATALOGO', 'bulk', null, { added: added });
        return { ok: true, added: added };
      });
    }

    function action_catalogCreate_(payload, user) {
      return withLock_(() => {
        const name = String(payload.name || '').trim();
        const categoryId = String(payload.category_id || '').trim();
        const category = String(payload.category || '').trim();
        const price = Number(payload.price);
        if (!name) throw new Error('Falta el nombre del platillo');
        if (!categoryId || !category) throw new Error('Falta la categoría');
        if (!price || price <= 0) throw new Error('Precio inválido');

        const headers = ['product_id', 'category_id', 'category', 'name', 'short_description', 'description', 'price', 'image', 'active', 'featured', 'sort_order', 'tags', 'options', 'extras', 'branch_id', 'requiresValidation'];
        const existing = readSheetAsObjects_('CATALOGO');
        const existingIds = existing.map((r) => r.product_id);

        const baseSlug = slugify_(name);
        if (!baseSlug) throw new Error('Nombre inválido');
        let productId = baseSlug;
        let suffix = 2;
        while (existingIds.indexOf(productId) !== -1) {
          productId = baseSlug + '-' + suffix;
          suffix++;
        }

        const sameCategory = existing.filter((r) => r.category_id === categoryId);
        const maxSort = sameCategory.reduce((max, r) => Math.max(max, Number(r.sort_order) || 0), 0);

        const product = {
          product_id: productId,
          category_id: categoryId,
          category: category,
          name: name,
          short_description: String(payload.short_description || ''),
          description: String(payload.description || ''),
          price: price,
          image: String(payload.image || ''),
          active: true,
          featured: false,
          sort_order: maxSort + 1,
          tags: [],
          options: [],
          extras: [],
          branch_id: payload.branch_id || (existing.length ? existing[0].branch_id : 'morelia-san-juanito'),
          requiresValidation: true
        };

        const sh = sheet_('CATALOGO');
        const row = headers.map((h) => {
          const v = product[h];
          return Array.isArray(v) ? JSON.stringify(v) : v;
        });
        sh.appendRow(row);

        logAudit_(user.email, 'catalog.create', 'CATALOGO', productId, null, product);
        return { ok: true, product: product };
      });
    }

    function action_catalogDelete_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) {
            const before = {};
            headers.forEach((h, colIdx) => { before[h] = values[i][colIdx]; });
            sh.deleteRow(i + 1);
            logAudit_(user.email, 'catalog.delete', 'CATALOGO', payload.product_id, before, null);
            return { ok: true };
          }
        }
        throw new Error('Producto no encontrado');
      });
    }

    function action_catalogUploadPhoto_(payload, user) {
      return withLock_(() => {
        if (!payload.product_id || !payload.base64Data) throw new Error('Falta product_id o imagen');
        if (payload.mimeType !== 'image/webp') throw new Error('La foto debe mandarse en formato WebP');

        const bytes = Utilities.base64Decode(payload.base64Data);
        if (bytes.length > MAX_CATALOG_IMAGE_BYTES) throw new Error('Imagen demasiado pesada (máx 200KB)');

        const sh = sheet_('CATALOGO');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const idCol = headers.indexOf('product_id');
        const imgCol = headers.indexOf('image') + 1;
        let rowIndex = -1;
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol] === payload.product_id) { rowIndex = i + 1; break; }
        }
        if (rowIndex === -1) throw new Error('Producto no encontrado');

        const folder = getOrCreateFolderPath_(['laTapatia', 'imagenes', 'catalogo']);

        const blob = Utilities.newBlob(bytes, 'image/webp', payload.product_id + '-' + Date.now() + '.webp');
        const file = folder.createFile(blob);
        Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.getId());
        const imageUrl = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';

        sh.getRange(rowIndex, imgCol).setValue(imageUrl);
        logAudit_(user.email, 'catalog.uploadPhoto', 'CATALOGO', payload.product_id, null, { image: imageUrl });
        return { ok: true, imageUrl: imageUrl };
      });
    }

    function action_clientGetProfile_(user) {
      const rows = readSheetAsObjects_('CLIENTES');
      const match = rows.find((r) => String(r.email).toLowerCase() === user.email);
      return { profile: match || null };
    }

    function action_clientUpsertProfile_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CLIENTES');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const emailCol = headers.indexOf('email');
        const now = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
        for (let i = 1; i < values.length; i++) {
          if (String(values[i][emailCol]).toLowerCase() === user.email) {
            headers.forEach((h, colIdx) => {
              if (h === 'name' || h === 'phone' || h === 'address' || h === 'address_reference') {
                if (payload[h] !== undefined) sh.getRange(i + 1, colIdx + 1).setValue(sanitizeSheetText_(payload[h]));
              }
              if (h === 'address_lat' || h === 'address_lng') {
                if (payload[h] !== undefined) sh.getRange(i + 1, colIdx + 1).setValue(payload[h]);
              }
              if (h === 'updated_at') sh.getRange(i + 1, colIdx + 1).setValue(now);
            });
            return { ok: true, created: false };
          }
        }
        appendRow_('CLIENTES', {
          email: user.email,
          name: sanitizeSheetText_(payload.name || user.name),
          phone: sanitizeSheetText_(payload.phone),
          address: sanitizeSheetText_(payload.address),
          address_reference: sanitizeSheetText_(payload.address_reference),
          address_lat: payload.address_lat || '',
          address_lng: payload.address_lng || '',
          marketing_opt_in: false,
          accepted_terms_version: '',
          accepted_terms_at: '',
          promo_consecutive_orders: 0,
          promo_free_delivery_credits: 0,
          created_at: now,
          updated_at: now
        }, ['email', 'name', 'phone', 'address', 'address_reference', 'address_lat', 'address_lng', 'marketing_opt_in', 'accepted_terms_version', 'accepted_terms_at', 'promo_consecutive_orders', 'promo_free_delivery_credits', 'created_at', 'updated_at']);
        return { ok: true, created: true };
      });
    }

    function action_clientOptInMarketing_(payload, user) {
      return withLock_(() => {
        const sh = sheet_('CLIENTES');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const emailCol = headers.indexOf('email');
        const optCol = requireCol_(headers, 'marketing_opt_in');
        for (let i = 1; i < values.length; i++) {
          if (String(values[i][emailCol]).toLowerCase() === user.email) {
            sh.getRange(i + 1, optCol).setValue(!!payload.optIn);
            return { ok: true };
          }
        }
        throw new Error('Perfil de cliente no encontrado — llama client.upsertProfile primero');
      });
    }

    /**
     * Guarda la aceptación del Aviso de Privacidad + Términos y Condiciones de
     * un cliente logueado. Si todavía no tiene fila en CLIENTES (primera vez
     * que acepta, antes de llenar su perfil) se crea una mínima — el resto de
     * sus datos se completa después con client.upsertProfile normal.
     */
    function action_clientAcceptTerms_(payload, user) {
      return withLock_(() => {
        const version = String(payload.version || '').trim();
        if (!version) throw new Error('Falta la versión del aviso a aceptar');
        const now = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
        const sh = sheet_('CLIENTES');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const emailCol = headers.indexOf('email');
        for (let i = 1; i < values.length; i++) {
          if (String(values[i][emailCol]).toLowerCase() === user.email) {
            sh.getRange(i + 1, requireCol_(headers, 'accepted_terms_version')).setValue(version);
            sh.getRange(i + 1, requireCol_(headers, 'accepted_terms_at')).setValue(now);
            return { ok: true };
          }
        }
        appendRow_('CLIENTES', {
          email: user.email,
          name: user.name || '',
          phone: '',
          address: '',
          address_reference: '',
          address_lat: '',
          address_lng: '',
          marketing_opt_in: false,
          accepted_terms_version: version,
          accepted_terms_at: now,
          promo_consecutive_orders: 0,
          promo_free_delivery_credits: 0,
          created_at: now,
          updated_at: now
        }, ['email', 'name', 'phone', 'address', 'address_reference', 'address_lat', 'address_lng', 'marketing_opt_in', 'accepted_terms_version', 'accepted_terms_at', 'promo_consecutive_orders', 'promo_free_delivery_credits', 'created_at', 'updated_at']);
        return { ok: true };
      });
    }

    /**
     * Directorio completo de CLIENTES para el admin (STAFF-only) — a diferencia
     * de client.getProfile (self-service, un cliente solo ve su propio perfil)
     * y de analytics.read (solo top 5 por gasto). Reemplaza tener que abrir el
     * Sheet directo para consultar clientes.
     */
    function action_clientListAll_() {
      const clients = readSheetAsObjects_('CLIENTES');
      const orders = readSheetAsObjects_('PEDIDOS').filter((o) => o.status !== 'cancelado' && o.status !== 'abandonado' && o.status !== 'rechazado');

      const statsByEmail = {};
      orders.forEach((o) => {
        const email = String(o.customer_email || '').toLowerCase();
        if (!email) return;
        if (!statsByEmail[email]) statsByEmail[email] = { orders: 0, spend: 0, lastOrderAt: '' };
        statsByEmail[email].orders += 1;
        statsByEmail[email].spend += Number(o.total || 0);
        if (!statsByEmail[email].lastOrderAt || String(o.created_at) > String(statsByEmail[email].lastOrderAt)) {
          statsByEmail[email].lastOrderAt = o.created_at;
        }
      });

      const merged = clients.map((c) => {
        const email = String(c.email || '').toLowerCase();
        const stats = statsByEmail[email] || { orders: 0, spend: 0, lastOrderAt: '' };
        return {
          email: c.email || '',
          name: c.name || '',
          phone: c.phone || '',
          address: c.address || '',
          address_reference: c.address_reference || '',
          marketing_opt_in: !!c.marketing_opt_in,
          created_at: c.created_at || '',
          orders: stats.orders,
          spend: stats.spend,
          last_order_at: stats.lastOrderAt,
          promo_consecutive_orders: Number(c.promo_consecutive_orders || 0),
          promo_free_delivery_credits: Number(c.promo_free_delivery_credits || 0)
        };
      });

      return { clients: merged };
    }

    /** Historial de pedidos de un cliente puntual (STAFF-only), para el panel de detalle de admin/clientes. */
    function action_clientOrders_(payload) {
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) throw new Error('Falta email');
      const rows = readSheetAsObjects_('PEDIDOS').filter((o) => String(o.customer_email || '').toLowerCase() === email);
      rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return { orders: rows.slice(0, 20) };
    }

    const INCIDENCIAS_HEADERS = ['timestamp', 'order_id', 'driver_email', 'reason', 'resolved', 'reporter_type', 'reporter_email', 'photos', 'resolution', 'resolved_by', 'resolved_at', 'order_snapshot'];
    const MAX_INCIDENT_PHOTOS = 4;

    function action_incidentReport_(payload, user) {
      const found = findOrderRow_(payload.order_id);
      appendRow_('INCIDENCIAS', {
        timestamp: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
        order_id: payload.order_id,
        driver_email: user.email,
        reason: payload.reason,
        resolved: false,
        reporter_type: 'driver',
        reporter_email: user.email,
        photos: '',
        order_snapshot: found ? JSON.stringify(orderSnapshotFromFoundRow_(found)) : ''
      }, INCIDENCIAS_HEADERS);
      return { ok: true };
    }

    /**
     * Reporte de incidencia por el cliente sobre un pedido puntual — el folio lo
     * elige de su propio historial (order.listMine resuelve por ID token), nunca
     * un order_id de otra persona. Las fotos ya llegan en WebP comprimidas por el
     * navegador del cliente (≤200KB cada una) — esto solo repite el límite del
     * lado del servidor, nunca confía solo en lo que mandó el cliente.
     */
    function action_clientIncidentReport_(payload, user) {
      const reason = String(payload.reason || '').trim();
      if (!reason) throw new Error('Falta describir el problema');

      const found = findOrderRow_(payload.order_id);
      if (!found) throw new Error('Pedido no encontrado');
      const orderEmail = String(found.row[found.headers.indexOf('customer_email')] || '').toLowerCase();
      if (!orderEmail || orderEmail !== user.email) throw new Error('Ese pedido no pertenece a tu cuenta');

      const photos = Array.isArray(payload.photos) ? payload.photos.slice(0, MAX_INCIDENT_PHOTOS) : [];
      const urls = photos.map((p) => {
        if (p.mimeType !== 'image/webp') throw new Error('Las fotos deben mandarse en formato WebP');
        const bytes = Utilities.base64Decode(p.base64Data);
        if (bytes.length > MAX_INCIDENT_PHOTO_BYTES) throw new Error('Una foto pesa más de 200KB — vuelve a intentar');
        const folder = getOrCreateFolderPath_(['laTapatia', 'incidencias', payload.order_id]);
        const blob = Utilities.newBlob(bytes, 'image/webp', payload.order_id + '-' + Date.now() + '.webp');
        const file = folder.createFile(blob);
        Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.getId());
        return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';
      });

      appendRow_('INCIDENCIAS', {
        timestamp: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
        order_id: payload.order_id,
        driver_email: '',
        reason: sanitizeSheetText_(reason),
        resolved: false,
        reporter_type: 'cliente',
        reporter_email: user.email,
        photos: JSON.stringify(urls),
        order_snapshot: JSON.stringify(orderSnapshotFromFoundRow_(found))
      }, INCIDENCIAS_HEADERS);
      logAudit_(user.email, 'client.incidentReport', 'INCIDENCIAS', payload.order_id, null, { reason: reason, photos: urls.length });
      return { ok: true, photos: urls };
    }

    /**
     * Lista de incidencias (cliente o repartidor) para el panel admin. El
     * detalle del pedido (nombre/teléfono/qué pidió) sale primero de la
     * snapshot guardada al reportar (order_snapshot) — sobrevive aunque el
     * pedido ya no exista en PEDIDOS. Solo para incidencias reportadas antes de
     * que existiera la snapshot se intenta el cruce en vivo contra PEDIDOS como
     * respaldo; si esa fila también se borró, el dato ya no se puede recuperar
     * (nunca se inventa). No resueltas primero, luego más recientes primero.
     */
    function action_incidentList_() {
      const incidents = readSheetAsObjects_('INCIDENCIAS');
      const orders = readSheetAsObjects_('PEDIDOS');
      const orderByFolio = {};
      orders.forEach((o) => { orderByFolio[o.order_id] = o; });

      const enriched = incidents.map((inc) => {
        let orderInfo = null;
        try { orderInfo = inc.order_snapshot ? JSON.parse(inc.order_snapshot) : null; } catch (err) { orderInfo = null; }
        if (!orderInfo) {
          const liveOrder = orderByFolio[inc.order_id] || null;
          if (liveOrder) orderInfo = orderSnapshotFromPlainOrder_(liveOrder);
        }
        let photos = [];
        try { photos = inc.photos ? JSON.parse(inc.photos) : []; } catch (err) { photos = []; }
        return {
          order_id: inc.order_id,
          timestamp: inc.timestamp,
          reporter_type: inc.reporter_type,
          reporter_email: inc.reporter_email,
          reason: inc.reason,
          photos: photos,
          resolved: !!inc.resolved,
          resolution: inc.resolution || '',
          resolved_by: inc.resolved_by || '',
          resolved_at: inc.resolved_at || '',
          customer_name: orderInfo ? orderInfo.customer_name : '',
          customer_phone: orderInfo ? orderInfo.customer_phone : '',
          order: orderInfo
        };
      });

      enriched.sort((a, b) => {
        if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
        return String(b.timestamp).localeCompare(String(a.timestamp));
      });

      return { incidents: enriched };
    }

    /**
     * Marca una incidencia como resuelta con la nota real del staff — nunca un
     * motivo inventado. Identifica la fila por (order_id + timestamp): es la
     * llave natural del reporte, ya que INCIDENCIAS no tiene un id propio.
     */
    function action_incidentResolve_(payload, user) {
      return withLock_(() => {
        const resolution = String(payload.resolution || '').trim();
        if (!resolution) throw new Error('Falta la nota de resolución');

        const sh = sheet_('INCIDENCIAS');
        const values = sh.getDataRange().getValues();
        const headers = values[0];
        const orderCol = headers.indexOf('order_id');
        const tsCol = headers.indexOf('timestamp');
        // Comparar por tiempo real (getTime), no por tipo exacto: la columna
        // "timestamp" se autoformatea en Sheets como fecha/hora, así que
        // getValues() regresa un objeto Date — un "===" contra el string que
        // mandó el cliente nunca es true aunque sea la misma fila (por eso
        // "Incidencia no encontrada" salía siempre).
        const targetTime = new Date(String(payload.timestamp).replace(' ', 'T')).getTime();
        let rowIndex = -1;
        for (let i = 1; i < values.length; i++) {
          if (values[i][orderCol] !== payload.order_id) continue;
          const rowTime = new Date(values[i][tsCol]).getTime();
          if (rowTime === targetTime) { rowIndex = i + 1; break; }
        }
        if (rowIndex < 0) throw new Error('Incidencia no encontrada');

        sh.getRange(rowIndex, requireCol_(headers, 'resolved')).setValue(true);
        sh.getRange(rowIndex, requireCol_(headers, 'resolution')).setValue(sanitizeSheetText_(resolution));
        sh.getRange(rowIndex, requireCol_(headers, 'resolved_by')).setValue(user.email);
        sh.getRange(rowIndex, requireCol_(headers, 'resolved_at')).setValue(Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'));
        logAudit_(user.email, 'incident.resolve', 'INCIDENCIAS', payload.order_id, null, { resolution: resolution });
        return { ok: true };
      });
    }

    function action_analyticsRead_(payload) {
      const orders = readSheetAsObjects_('PEDIDOS').filter((o) => o.status !== 'cancelado' && o.status !== 'abandonado' && o.status !== 'rechazado');
      const clients = readSheetAsObjects_('CLIENTES');
      const range = (payload && payload.range) || '30d';
      const isAllTime = range === 'all';
      const rangeDays = { today: 1, week: 7, '30d': 30 }[range] || 30;
      const cutoff = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000);
      const inRange = isAllTime ? orders : orders.filter((o) => new Date(o.created_at) >= cutoff);

      const deliveryOrders = inRange.filter((o) => o.order_type === 'delivery');
      const withPin = deliveryOrders.filter((o) => o.delivery_lat && o.delivery_lng);

      // El tarifario cambió de 3 zonas fijas (Z1/Z2/Z3) a costo por km
      // (resolveDeliveryTariff_ guarda delivery_zone como "2km", "3km", etc.)
      // — agrupar por esas 3 etiquetas fijas nunca volvía a coincidir con
      // nada real desde ese cambio, por eso esta sección siempre daba $0.
      const zoneStats = {};
      deliveryOrders.forEach((o) => {
        const key = o.delivery_zone || 'Sin zona';
        if (!zoneStats[key]) zoneStats[key] = { zone: key, orders: 0, revenue: 0 };
        zoneStats[key].orders += 1;
        zoneStats[key].revenue += Number(o.total || 0);
      });
      Object.values(zoneStats).forEach((z) => { z.avgTicket = z.orders ? Math.round(z.revenue / z.orders) : 0; });
      const zonesSorted = Object.values(zoneStats).sort((a, b) => {
        const kmA = parseFloat(a.zone);
        const kmB = parseFloat(b.zone);
        if (!isNaN(kmA) && !isNaN(kmB)) return kmA - kmB;
        return String(a.zone).localeCompare(String(b.zone));
      });

      // Clientes registrados se agrupan por email; invitados (sin cuenta Google)
      // por teléfono — el nombre y teléfono ya se capturan en todo pedido desde
      // order.create, no es un dato nuevo que haya que empezar a guardar.
      const byClient = {};
      inRange.forEach((o) => {
        const isGuest = !o.customer_email;
        const key = isGuest ? 'guest:' + String(o.customer_phone || '').trim() : o.customer_email;
        if (isGuest && !String(o.customer_phone || '').trim()) return;
        if (!byClient[key]) byClient[key] = { key: key, email: isGuest ? '' : o.customer_email, name: o.customer_name || '', is_guest: isGuest, orders: 0, spend: 0 };
        byClient[key].orders += 1;
        byClient[key].spend += Number(o.total || 0);
      });
      const topClients = Object.values(byClient)
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 5)
        .map((c) => {
          if (c.is_guest) return { name: c.name || 'Invitado', orders: c.orders, spend: c.spend, is_guest: true };
          const profile = clients.find((cl) => String(cl.email).toLowerCase() === c.email);
          return { email: c.email, name: (profile && profile.name) || c.name || c.email, orders: c.orders, spend: c.spend, is_guest: false };
        });

      // Top 5 productos más vendidos — suma cantidades por product_id a partir
      // del snapshot de items guardado en cada pedido (nunca se vuelve a leer
      // CATALOGO, así un producto borrado sigue contando en el histórico).
      const byProduct = {};
      inRange.forEach((o) => {
        let items;
        try { items = JSON.parse(o.items || '[]'); } catch (e) { items = []; }
        items.forEach((it) => {
          if (!byProduct[it.product_id]) byProduct[it.product_id] = { product_id: it.product_id, name: it.name, quantity: 0, revenue: 0 };
          byProduct[it.product_id].quantity += Number(it.quantity || 0);
          byProduct[it.product_id].revenue += Number(it.price || 0) * Number(it.quantity || 0);
        });
      });
      const topProducts = Object.values(byProduct)
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 5);

      const hourly = new Array(24).fill(0);
      inRange.forEach((o) => {
        const h = new Date(o.created_at).getHours();
        if (!isNaN(h)) hourly[h] += 1;
      });

      const points = withPin.map((o) => ({ lat: Number(o.delivery_lat), lng: Number(o.delivery_lng), total: Number(o.total || 0) }));

      const revenue = inRange.reduce((sum, o) => sum + Number(o.total || 0), 0);
      const recurringEmails = Object.values(byClient).filter((c) => c.orders > 1).length;
      const totalClientsInRange = Object.keys(byClient).length;

      return {
        range_days: isAllTime ? null : rangeDays,
        kpis: {
          total_orders: inRange.length,
          delivery_orders: deliveryOrders.length,
          delivery_orders_with_pin: withPin.length,
          delivery_pin_rate: deliveryOrders.length ? Math.round((withPin.length / deliveryOrders.length) * 100) : 0,
          revenue: revenue,
          avg_ticket: inRange.length ? Math.round(revenue / inRange.length) : 0,
          recurring_client_rate: totalClientsInRange ? Math.round((recurringEmails / totalClientsInRange) * 100) : 0
        },
        zones: zonesSorted,
        top_clients: topClients,
        top_products: topProducts,
        hourly_demand: hourly,
        points: points
      };
    }

    // TODO (fuera del scaffolding inicial, se completa en un pase de CRM):
    // action_campaignSendEmail_

    // ---------------------------------------------------------------------------
    // Router
    // ---------------------------------------------------------------------------

    // geo.reverseGeocode y geo.search se quitaron de este allowlist a propósito:
    // son las únicas acciones públicas que algún día le pegan a un proveedor de
    // pago (ver fase "hibrido acotado" de geocodificación). doGet() expone
    // acción+sessionId como parámetros de URL en texto plano — trivialmente
    // cursables por script/curl sin pasar por el navegador. Quedan solo
    // accesibles por doPost() (igual que order.create), que exige armar un
    // body JSON — no frena un atacante decidido, pero sí sube el costo de
    // scrapearlas a escala y las saca de logs/URLs/caches de terceros.
    const PUBLIC_ACTIONS = ['catalog.read', 'config.read', 'order.create', 'order.trackingRead', 'delivery.quote'];

    function route_(action, payload, idToken, sessionId) {
      switch (action) {
        case 'catalog.read': return action_catalogRead_();
        case 'config.read': return action_configReadPublic_();
        case 'config.readFull': return action_configRead_(requireRole_(idToken, 'STAFF'));
        case 'order.create': return action_orderCreate_(payload, sessionId, idToken);
        case 'order.trackingRead': return action_orderTrackingRead_(payload);
        case 'order.reportPayment': return action_orderReportPayment_(payload);
        case 'geo.reverseGeocode': return action_geoReverseGeocode_(payload, sessionId);
        case 'geo.search': return action_geoSearch_(payload, sessionId);
        case 'delivery.quote': return action_deliveryQuote_(payload);
        case 'order.listMine': return action_orderListMine_(requireRole_(idToken, 'ANY'));
        case 'client.getProfile': return action_clientGetProfile_(requireRole_(idToken, 'ANY'));

        case 'catalog.readAll': return action_catalogReadAll_(requireRole_(idToken, 'STAFF'));
        case 'config.update': return action_configUpdate_(payload, requireRole_(idToken, 'STAFF'));
        case 'analytics.read': return action_analyticsRead_(payload, requireRole_(idToken, 'ADDV'));
        case 'order.list': return action_orderList_(payload, requireRole_(idToken, 'STAFF'));
        case 'order.updateStatus': return action_orderUpdateStatus_(payload, resolveDeliveryActor_(payload, idToken));
        case 'order.driverPaymentUpdate': return action_orderDriverPaymentUpdate_(payload, requireRole_(idToken, 'STAFF'));
        case 'driverPayments.list': return action_driverPaymentsList_(requireRole_(idToken, 'STAFF'));
        case 'order.delete': return action_orderDelete_(payload, requireRole_(idToken, 'STAFF'));
        case 'order.assignDriver': return action_orderAssignDriver_(payload, requireRole_(idToken, 'STAFF'));
        case 'order.generateDeliveryLink': return action_orderGenerateDeliveryLink_(payload, requireRole_(idToken, 'STAFF'));
        case 'delivery.getByToken': return action_deliveryGetByToken_(payload);
        case 'driver.list': return action_driverList_(requireRole_(idToken, 'STAFF'));
        case 'driver.listAll': return action_driverListAll_(requireRole_(idToken, 'STAFF'));
        case 'driver.create': return action_driverCreate_(payload, requireRole_(idToken, 'STAFF'));
        case 'driver.toggleActive': return action_driverToggleActive_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.updatePrice': return action_catalogUpdatePrice_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.updateDetails': return action_catalogUpdateDetails_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.approvePrice': return action_catalogApprovePrice_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.toggleAvailability': return action_catalogToggleAvailability_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.toggleFeatured': return action_catalogToggleFeatured_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.seed': return action_catalogSeed_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.create': return action_catalogCreate_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.uploadPhoto': return action_catalogUploadPhoto_(payload, requireRole_(idToken, 'STAFF'));
        case 'catalog.delete': return action_catalogDelete_(payload, requireRole_(idToken, 'STAFF'));
        case 'client.listAll': return action_clientListAll_(requireRole_(idToken, 'STAFF'));
        case 'client.orders': return action_clientOrders_(payload, requireRole_(idToken, 'STAFF'));

        case 'driver.myOrders': return action_driverMyOrders_(requireRole_(idToken, 'DRIVERS'));
        case 'driver.myDeliveries': return action_driverMyDeliveries_(requireRole_(idToken, 'DRIVERS'));
        case 'driver.pingLocation': return action_driverPingLocation_(payload, resolveDriverActor_(payload, idToken));
        case 'incident.report': return action_incidentReport_(payload, resolveDriverActor_(payload, idToken));
        case 'client.incidentReport': return action_clientIncidentReport_(payload, requireRole_(idToken, 'ANY'));
        case 'incident.list': return action_incidentList_(requireRole_(idToken, 'STAFF'));
        case 'incident.resolve': return action_incidentResolve_(payload, requireRole_(idToken, 'STAFF'));

        case 'client.upsertProfile': return action_clientUpsertProfile_(payload, requireRole_(idToken, 'ANY'));
        case 'client.optInMarketing': return action_clientOptInMarketing_(payload, requireRole_(idToken, 'ANY'));
        case 'client.acceptTerms': return action_clientAcceptTerms_(payload, requireRole_(idToken, 'ANY'));

        default:
          throw new Error('Acción no reconocida: ' + action);
      }
    }

    function jsonResponse_(obj) {
      return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
    }

    function doGet(e) {
      try {
        const action = e.parameter.action;
        if (!PUBLIC_ACTIONS.includes(action)) throw new Error('Acción no permitida por GET');
        const result = route_(action, e.parameter, null, e.parameter.sessionId);
        return jsonResponse_({ ok: true, data: result });
      } catch (err) {
        return jsonResponse_({ ok: false, error: err.message });
      }
    }

    function doPost(e) {
      try {
        const body = JSON.parse(e.postData.contents);
        const result = route_(body.action, body.payload || {}, body.idToken, body.sessionId);
        return jsonResponse_({ ok: true, data: result });
      } catch (err) {
        return jsonResponse_({ ok: false, error: err.message });
      }
    }
