(function () {
  const CATEGORY_ORDER = ['tortas', 'tacos', 'tostadas', 'combo-infantil', 'extras', 'postres'];
  const FALLBACK_IMAGE = '../assets/img/catalogo/imagen-no-disponible.jpg';

  // Solo para la cuenta regresiva que ve el cliente — la autoridad real es
  // Apps Script (checkPaymentTimeouts), que puede tardar unos minutos de más
  // según cuándo caiga su trigger de cada 5 min.
  const PAYMENT_TIMEOUT_MS = 10 * 60 * 1000;
  let paymentCountdownTimer = null;

  function clearPaymentCountdown_() {
    if (paymentCountdownTimer) { clearInterval(paymentCountdownTimer); paymentCountdownTimer = null; }
  }

  function renderPaymentBanner_(msRemaining) {
    const el = document.getElementById('payment-banner');
    if (!el) return;
    if (msRemaining <= 0) {
      el.innerHTML =
        '<div class="rounded-xl p-3.5 flex items-start gap-2.5 bg-primary text-on-primary mb-2">' +
        '  <svg class="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true"><use href="../assets/icons/sprite.svg#icon-alert"/></svg>' +
        '  <p class="font-label-sm text-[13px] font-bold">Se acabó el tiempo — si no llegó tu comprobante, el pedido se cancela en los próximos minutos.</p>' +
        '</div>';
      return;
    }
    const urgent = msRemaining <= 2 * 60 * 1000;
    const m = Math.floor(msRemaining / 60000);
    const s = Math.floor((msRemaining % 60000) / 1000);
    const countdown = m + ':' + String(s).padStart(2, '0');
    el.innerHTML =
      '<div class="rounded-xl p-3.5 flex items-start gap-2.5 mb-2 ' + (urgent ? 'bg-primary text-on-primary' : 'bg-secondary-fixed text-on-secondary-fixed') + '">' +
      '  <svg class="w-5 h-5 shrink-0 mt-0.5' + (urgent ? ' animate-pulse' : '') + '" aria-hidden="true"><use href="../assets/icons/sprite.svg#icon-' + (urgent ? 'alert' : 'clock') + '"/></svg>' +
      '  <p class="font-label-sm text-[13px] font-bold">' + (urgent ? 'Quedan' : 'Tienes') + ' <span class="font-headline-sm text-headline-sm">' + countdown + '</span> para enviar tu comprobante de pago — si no llega a tiempo, el pedido se cancela automáticamente.</p>' +
      '</div>';
  }

  function startPaymentCountdown_(deadline) {
    clearPaymentCountdown_();
    renderPaymentBanner_(deadline - Date.now());
    paymentCountdownTimer = setInterval(() => renderPaymentBanner_(deadline - Date.now()), 1000);
  }

  function toggleVisible(el, visible, displayClass) {
    el.classList.toggle('hidden', !visible);
    el.classList.toggle(displayClass, visible);
  }

  // Vive a este nivel (no dentro del listener de DOMContentLoaded más abajo)
  // porque refreshDeliveryQuote()/renderCartTotals() también la necesitan y
  // están declaradas aquí arriba — de lo contrario el "Total" del carrito
  // nunca se calcula (ReferenceError silencioso en una promesa no esperada).
  function currentOrderType() {
    const checked = document.querySelector('input[name="order_type"]:checked');
    return checked ? checked.value : 'pickup';
  }

  function currentPaymentMethod() {
    const checked = document.querySelector('input[name="payment_method"]:checked');
    return checked ? checked.value : '';
  }

  // Visor de imagen a detalle: tap en la miniatura abre grande + descripción.
  // El botón atrás del navegador/celular también lo cierra (popstate), en
  // vez de sacar al usuario de la página.
  let lightboxOpen = false;
  let lightboxProduct = null;
  let lightboxOnAdd = null;

  function openImageLightbox(product, onAdd) {
    lightboxProduct = product;
    lightboxOnAdd = onAdd;
    document.getElementById('image-lightbox-img').src = product.image || FALLBACK_IMAGE;
    document.getElementById('image-lightbox-name').textContent = product.name;
    document.getElementById('image-lightbox-price').textContent = window.LTA_CATALOG.formatPrice(product.price);
    document.getElementById('image-lightbox-desc').textContent = product.description || product.short_description || '';
    document.getElementById('image-lightbox').classList.remove('pointer-events-none', 'opacity-0');
    document.getElementById('image-lightbox-card').classList.remove('scale-95', 'translate-y-2');
    lightboxOpen = true;
    history.pushState({ ltaLightbox: true }, '', location.href);
  }
  function hideImageLightbox() {
    document.getElementById('image-lightbox').classList.add('opacity-0', 'pointer-events-none');
    document.getElementById('image-lightbox-card').classList.add('scale-95', 'translate-y-2');
    lightboxOpen = false;
    lightboxProduct = null;
    lightboxOnAdd = null;
  }
  function closeImageLightbox() {
    if (!lightboxOpen) return;
    history.back();
  }

  // Carrito como pantalla propia (overlay de pantalla completa) en vez de
  // ser el final del scroll del menú — mismo patrón de historial que el
  // visor de imagen, para que el botón atrás cierre en vez de salir de la
  // página. skipPush evita un 2do back innecesario cuando se llega ya con
  // #pedido en la URL (ej. desde el tab "Pedido" de Home).
  // En escritorio (lg+) el carrito deja de ser overlay y se vuelve sidebar
  // fija (ver clases lg: en #cart-overlay) — aquí solo se evita que el
  // aria-hidden/estado de "abierto" del patrón mobile quede inconsistente
  // con algo que visualmente ya siempre está a la vista.
  const desktopCartQuery = window.matchMedia('(min-width: 1024px)');
  function isDesktopCart() { return desktopCartQuery.matches; }

  let cartOverlayOpen = false;
  function openCartOverlay(opts) {
    if (cartOverlayOpen) return;
    cartOverlayOpen = true;
    document.getElementById('cart-overlay').classList.remove('translate-y-[calc(100%+4rem)]');
    document.getElementById('cart-overlay').setAttribute('aria-hidden', 'false');
    if (!(opts && opts.skipPush)) history.pushState({ ltaCart: true }, '', location.href);
  }
  function hideCartOverlay() {
    document.getElementById('cart-overlay').classList.add('translate-y-[calc(100%+4rem)]');
    if (!isDesktopCart()) document.getElementById('cart-overlay').setAttribute('aria-hidden', 'true');
    cartOverlayOpen = false;
  }
  function closeCartOverlay() {
    if (!cartOverlayOpen) return;
    history.back();
  }

  function renderProductCard(product, onAdd) {
    const article = document.createElement('article');
    article.className = 'bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm flex flex-col';
    const badge = product.requiresValidation
      ? '<span class="inline-block px-2 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-label-sm text-[10px] uppercase tracking-wider">Precio requiere validación</span>'
      : '<span></span>';
    const unavailable = product.active === false;
    const thumb = '<img class="thumb-img w-14 h-14 rounded-xl object-cover shrink-0 cursor-pointer" src="' + (product.image || FALLBACK_IMAGE) + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'' + FALLBACK_IMAGE + '\';">';
    article.innerHTML =
      '<div class="p-4 flex items-center justify-between gap-3' + (unavailable ? ' opacity-50' : '') + '">' +
      '  <div class="flex items-center gap-3 min-w-0">' +
      thumb +
      '  <div class="min-w-0">' +
      '    <h3 class="font-headline-sm text-headline-sm text-on-surface leading-tight">' + product.name + '</h3>' +
      '    <p class="font-body-sm text-body-sm text-on-surface-variant line-clamp-1">' + (product.short_description || '') + '</p>' +
      '    <div class="pt-1">' + badge + '</div>' +
      '  </div>' +
      '  </div>' +
      '  <div class="flex flex-col items-end gap-1.5 shrink-0">' +
      '    <span class="font-price-md text-price-md text-primary font-bold">' + window.LTA_CATALOG.formatPrice(product.price) + '</span>' +
      (unavailable
        ? '    <span class="font-label-sm text-label-sm text-error font-bold">Agotado</span>'
        : '    <button class="w-10 h-10 rounded-lg bg-primary text-on-primary flex items-center justify-center shadow-sm active:scale-90 transition-transform" type="button" aria-label="Agregar ' + product.name + '"><svg class="w-[18px] h-[18px]" aria-hidden="true"><use href="../assets/icons/sprite.svg#icon-plus"/></svg></button>') +
      '  </div>' +
      '</div>';
    if (!unavailable) {
      const addBtn = article.querySelector('button');
      addBtn.addEventListener('click', () => onAdd(product, addBtn));
    }
    article.querySelector('.thumb-img').addEventListener('click', () => openImageLightbox(product, onAdd));
    return article;
  }

  function renderCartLine(item, index, onRemove) {
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-2 p-3 rounded-xl bg-surface-container-low';
    row.innerHTML =
      '<div class="min-w-0">' +
      '  <p class="font-label-md text-label-md text-on-surface font-bold truncate">' + item.quantity + 'x ' + item.name + '</p>' +
      (item.salsa ? '  <p class="font-body-sm text-body-sm text-on-surface-variant">' + item.salsa + '</p>' : '') +
      '</div>' +
      '<div class="flex items-center gap-2 shrink-0">' +
      '  <span class="font-price-md text-price-md text-on-surface">' + window.LTA_CATALOG.formatPrice(item.price * item.quantity) + '</span>' +
      '  <button class="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface flex items-center justify-center" aria-label="Quitar" type="button"><svg class="w-4 h-4" aria-hidden="true"><use href="../assets/icons/sprite.svg#icon-close"/></svg></button>' +
      '</div>';
    row.querySelector('button').addEventListener('click', () => onRemove(index));
    return row;
  }

  let currentIdToken = null;
  let currentProfile = null;
  const TERMS_LS_KEY = 'lta_terms_accepted_version';
  let addressMap = null;
  let addressMarker = null;
  // 'empty' (nada capturado aún) | 'approx' (colonia/centro, nunca bloquea) | 'ok' (precisión de calle o pin confirmado)
  let addressState = 'empty';
  let addressLocked = false;
  let currentDeliveryFee = 0;
  let deliveryUnavailable = false;

  // Centro aproximado de Morelia — mismo fallback que ya usa analitica-panel.js
  // cuando no hay una ubicación más precisa disponible.
  const MORELIA_CENTER = [19.7008, -101.1844];

  function debounce_(fn, ms) {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  /** Toda imagen que sube el sitio se manda en WebP ≤500KB, sin importar el formato original. */
  const MAX_UPLOAD_BYTES_ = 500 * 1024;
  function compressImageToWebp500kb_(file, maxDim) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Archivo de imagen inválido'));
        img.onload = () => {
          let width = img.width, height = img.height;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width; canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);

          let quality = 0.85;
          let dataUrl = canvas.toDataURL('image/webp', quality);
          while (dataUrl.length * 0.75 > MAX_UPLOAD_BYTES_ && quality > 0.1) {
            quality -= 0.1;
            dataUrl = canvas.toDataURL('image/webp', quality);
          }
          resolve({ base64Data: dataUrl.split(',')[1], mimeType: 'image/webp' });
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * El recuadro del mapa vive en 3 estados: 'idle' (invita a escribir, antes
   * no había ningún indicio de que ahí iba a aparecer algo), 'loading'
   * (esqueleto mientras se busca — antes se quedaba en silencio los ~500ms+
   * de la búsqueda) y 'ready' (el mapa real de Leaflet, ya con pin).
   */
  function setMapAreaState(state) {
    document.getElementById('address-map-idle').classList.toggle('hidden', state !== 'idle');
    document.getElementById('address-map-loading').classList.toggle('hidden', state !== 'loading');
  }

  function showMapWrap() {
    const wrap = document.getElementById('address-map-wrap');
    wrap.classList.remove('hidden');
    wrap.classList.add('flex');
  }

  function revealMap() {
    showMapWrap();
    initAddressMap();
    setMapAreaState('ready');
    setTimeout(() => { if (addressMap) addressMap.invalidateSize(); }, 50);
  }

  /** El mapa nunca se queda sin pin — 'ok' (precisión de calle/pin ajustado) o 'approx' (colonia/centro) son los únicos estados finales; nunca bloquea el envío. */
  function setAddressState(state, message) {
    addressState = state;
    const badge = document.getElementById('address-map-badge');
    const dot = document.getElementById('address-map-badge-dot');
    const text = document.getElementById('address-map-badge-text');
    const feedback = document.getElementById('address-feedback');
    const styles = {
      ok: { dot: 'bg-tertiary', label: 'Precisión de calle', msg: message || 'Ubicación confirmada — el pin está en el lugar correcto.' },
      approx: { dot: 'bg-secondary', label: 'Ubicación aproximada', msg: message || 'No encontramos la calle exacta — ajusta el pin a tu casa.' },
      empty: { dot: 'bg-outline', label: '', msg: message || '' }
    };
    const s = styles[state] || styles.empty;
    if (state === 'empty') {
      badge.classList.add('hidden'); badge.classList.remove('flex');
    } else {
      badge.classList.remove('hidden'); badge.classList.add('flex');
      dot.className = 'w-1.5 h-1.5 rounded-full ' + s.dot;
      text.textContent = s.label;
    }
    feedback.textContent = s.msg;
    feedback.className = 'font-label-sm text-[11px] ' + (state === 'ok' ? 'text-tertiary font-semibold' : 'text-on-surface-variant');
    const confirmBtn = document.getElementById('btn-confirmar-direccion');
    if (confirmBtn) {
      confirmBtn.classList.toggle('hidden', state === 'empty');
      confirmBtn.disabled = state === 'empty';
    }
    refreshDeliveryQuote();
    if (window.LTA_updateSubmitState) window.LTA_updateSubmitState();
  }

  /** Vista fija: dirección ya confirmada (cuenta guardada o ya la confirmaste en este pedido). */
  function showLockedAddress(lat, lng) {
    addressLocked = true;
    document.getElementById('field-address-lat').value = lat;
    document.getElementById('field-address-lng').value = lng;
    document.getElementById('address-form').classList.add('hidden');
    document.getElementById('address-form').classList.remove('flex-col');
    document.getElementById('address-locked').classList.remove('hidden');
    document.getElementById('address-locked').classList.add('flex');
    document.getElementById('address-locked-text').textContent = document.getElementById('field-address-input').value;
    document.getElementById('address-locked-meta').textContent = currentIdToken
      ? 'Guardada en tu cuenta — la próxima vez no la vuelves a escribir.'
      : 'Confirmada para este pedido.';
    document.getElementById('address-locked-maps-link').href = 'https://maps.google.com/?q=' + lat + ',' + lng;
    if (window.LTA_updateSubmitState) window.LTA_updateSubmitState();
  }

  function enterEditAddress() {
    addressLocked = false;
    document.getElementById('address-locked').classList.add('hidden');
    document.getElementById('address-locked').classList.remove('flex');
    document.getElementById('address-form').classList.remove('hidden');
    document.getElementById('address-form').classList.add('flex-col');
    const lat = Number(document.getElementById('field-address-lat').value);
    const lng = Number(document.getElementById('field-address-lng').value);
    if (lat && lng) {
      revealMap();
      moveMarkerTo(lat, lng, 16);
    }
  }

  /**
   * Cotiza el envío en vivo (delivery.quote) antes de que el cliente pague —
   * el cálculo real y autoritativo se repite server-side en order.create;
   * esto solo evita que el costo "aparezca" hasta después de pagar.
   */
  async function refreshDeliveryQuote() {
    const feeRow = document.getElementById('delivery-fee-row');
    const feeValue = document.getElementById('delivery-fee-value');
    const externalNote = document.getElementById('delivery-external-note');
    deliveryUnavailable = false;

    if (currentOrderType() !== 'delivery') {
      currentDeliveryFee = 0;
      renderCartTotals();
      return;
    }
    const lat = document.getElementById('field-address-lat').value;
    const lng = document.getElementById('field-address-lng').value;
    if (!lat || !lng || (!addressLocked && addressState !== 'ok' && addressState !== 'approx')) {
      currentDeliveryFee = 0;
      feeValue.textContent = 'Se calcula al confirmar tu dirección';
      externalNote.classList.add('hidden');
      renderCartTotals();
      return;
    }
    feeValue.textContent = 'Calculando…';
    try {
      const data = await window.LTA_API.readAction('delivery.quote', {
        branch_id: window.SITE_CONFIG.branchId, lat: lat, lng: lng
      });
      if (currentOrderType() !== 'delivery') return; // el cliente cambió de opción mientras cotizaba
      if (!data.available) {
        deliveryUnavailable = true;
        currentDeliveryFee = 0;
        feeValue.textContent = 'Fuera de zona de cobertura';
        externalNote.classList.add('hidden');
      } else {
        const realFee = Number(data.cost) || 0;
        const hasFreeDeliveryCredit = Number((currentProfile || {}).promo_free_delivery_credits || 0) > 0;
        if (hasFreeDeliveryCredit) {
          // El crédito se aplica solo al confirmar (tryRedeemFreeDelivery_ en
          // Code.gs) — aquí solo se anticipa el mismo resultado para que el
          // cliente vea el ahorro antes de pagar, no después.
          currentDeliveryFee = 0;
          feeValue.innerHTML = '<span class="line-through opacity-60 mr-1">' + window.LTA_CATALOG.formatPrice(realFee) + '</span>' +
            '<span class="text-tertiary font-bold">GRATIS 🎁</span>';
          externalNote.classList.add('hidden');
        } else {
          currentDeliveryFee = realFee;
          feeValue.textContent = window.LTA_CATALOG.formatPrice(currentDeliveryFee) + ' (' + data.distance_km + ' km)';
          externalNote.classList.remove('hidden');
        }
      }
    } catch (err) {
      currentDeliveryFee = 0;
      feeValue.textContent = 'No se pudo calcular — intenta de nuevo';
      externalNote.classList.add('hidden');
    }
    renderCartTotals();
    if (window.LTA_updateSubmitState) window.LTA_updateSubmitState();
  }

  /** Subtotal + envío (si aplica) — separado de renderCart() para no repintar todo el carrito solo por una cotización. */
  function renderCartTotals() {
    const subtotal = window.LTA_CART.subtotal();
    const isDelivery = currentOrderType() === 'delivery';
    const total = subtotal + (isDelivery ? currentDeliveryFee : 0);
    document.getElementById('cart-total').textContent = window.LTA_CATALOG.formatPrice(total);
  }

  async function onAddressPinDragEnd() {
    const ll = addressMarker.getLatLng();
    document.getElementById('field-address-lat').value = ll.lat;
    document.getElementById('field-address-lng').value = ll.lng;
    const addressEl = document.getElementById('field-address-input');
    const previous = addressEl.value;
    setAddressState('approx', 'Buscando dirección de ese punto…');
    try {
      const data = await window.LTA_API.callAction('geo.reverseGeocode', { lat: ll.lat, lng: ll.lng });
      addressEl.value = data.address;
      setAddressState('ok', 'Pin ajustado a mano — así se entrega tu pedido.');
    } catch (err) {
      addressEl.value = previous;
      // Aunque falle el reverse-geocode, el pin ya quedó donde el cliente lo
      // puso a mano — eso sigue siendo válido para calcular el envío.
      setAddressState('approx', 'Pin ajustado a mano — no pudimos traducirlo a texto, pero la ubicación sí quedó guardada.');
    }
  }

  function moveMarkerTo(lat, lng, zoom) {
    document.getElementById('field-address-lat').value = lat;
    document.getElementById('field-address-lng').value = lng;
    if (!addressMap) return;
    addressMap.setView([lat, lng], zoom || 16);
    addressMarker.setLatLng([lat, lng]);
  }

  function initAddressMap() {
    if (addressMap || !window.L) return;
    addressMap = L.map('address-map', { zoomControl: true }).setView(MORELIA_CENTER, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(addressMap);
    addressMarker = L.marker(MORELIA_CENTER, { draggable: true }).addTo(addressMap);
    addressMarker.on('dragend', onAddressPinDragEnd);

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        const ll = [pos.coords.latitude, pos.coords.longitude];
        addressMap.setView(ll, 15);
        addressMarker.setLatLng(ll);
      }, () => { /* sin permiso o sin señal — se queda el centro de Morelia */ }, { enableHighAccuracy: true, timeout: 5000 });
    }
  }

  async function runAddressSearchNow(query) {
    const box = document.getElementById('address-predictions');
    const q = query.trim();
    if (q.length < 4) { box.classList.add('hidden'); return []; }
    try {
      const data = await window.LTA_API.callAction('geo.search', { q: q + ', Morelia, Michoacán' });
      return data.results || [];
    } catch (err) {
      return [];
    }
  }

  /**
   * Fila de sugerencia enriquecida con colonia (subtítulo) y precisión
   * ("Precisión de calle" vs "Zona aproximada") usando solo lo que geo.search
   * ya regresa (r.colonia, r.precise) — sin inventar un dato de cobertura
   * que no se puede calcular barato por cada sugerencia mientras se escribe.
   */
  function renderPredictionRow(r, i) {
    const label = window.LTA_ESCAPE.html(r.label);
    const colonia = r.colonia ? window.LTA_ESCAPE.html(r.colonia) : '';
    const tag = r.precise
      ? '<span class="shrink-0 font-label-sm text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-tertiary-container/20 text-tertiary">Precisión de calle</span>'
      : '<span class="shrink-0 font-label-sm text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-secondary-container/30 text-secondary">Zona aproximada</span>';
    return '<button type="button" data-i="' + i + '" class="w-full text-left px-3 py-2.5 flex items-center gap-2.5 border-t border-surface-container-high first:border-t-0 hover:bg-surface-container-low">' +
      '<svg class="w-4 h-4 shrink-0 text-primary" aria-hidden="true"><use href="../assets/icons/sprite.svg#icon-pin"/></svg>' +
      '<span class="min-w-0 flex-1"><span class="block font-body-sm text-body-sm text-on-surface truncate">' + label + '</span>' +
      (colonia ? '<span class="block font-label-sm text-[11px] text-on-surface-variant">' + colonia + '</span>' : '') + '</span>' +
      tag +
      '</button>';
  }

  /** Mismo patrón de búsqueda que /cuenta/perfil/ — un solo campo, nada que decomponer ni recomponer. */
  async function performAddressSearch(query) {
    const box = document.getElementById('address-predictions');
    if (query.trim().length < 4) { box.classList.add('hidden'); setMapAreaState('idle'); toggleVisible(document.getElementById('address-empty-help'), false, 'flex'); return; }
    const results = await runAddressSearchNow(query);
    if (!results.length) {
      box.classList.add('hidden');
      revealMap();
      toggleVisible(document.getElementById('address-empty-help'), true, 'flex');
      setAddressState('approx', 'No encontramos esa calle — toca el mapa donde está tu casa.');
      return;
    }
    setMapAreaState('idle');
    toggleVisible(document.getElementById('address-empty-help'), false, 'flex');
    box.innerHTML = results.map(renderPredictionRow).join('');
    box.classList.remove('hidden');
    Array.from(box.children).forEach((btn, i) => btn.addEventListener('click', () => pickAddressResult(results[i])));
  }

  const runAddressSearchDebounced = debounce_(performAddressSearch, 500);

  /** Feedback instantáneo al teclear — antes no había ningún indicio de que algo pasaba durante el debounce + la red. */
  function onAddressInput(value) {
    showMapWrap();
    if (value.trim().length >= 4) setMapAreaState('loading'); else { setMapAreaState('idle'); document.getElementById('address-predictions').classList.add('hidden'); }
    runAddressSearchDebounced(value);
  }

  /** Lupa / Enter: busca ya, sin esperar el debounce. */
  function triggerAddressSearchNow() {
    const value = document.getElementById('field-address-input').value;
    showMapWrap();
    if (value.trim().length >= 4) setMapAreaState('loading');
    performAddressSearch(value);
  }

  /**
   * r.label de geo.search ya es la dirección completa y final (calle, colonia,
   * ciudad, CP) — se bloquea de inmediato (mismo camino que una dirección
   * guardada de perfil), igual que /cuenta/perfil/.
   */
  function pickAddressResult(r) {
    document.getElementById('field-address-input').value = r.label;
    document.getElementById('address-predictions').classList.add('hidden');
    toggleVisible(document.getElementById('address-empty-help'), false, 'flex');
    moveMarkerTo(r.lat, r.lng, r.precise ? 17 : 15);
    showLockedAddress(r.lat, r.lng);
    setAddressState(r.precise ? 'ok' : 'approx');
  }

  async function restoreSession() {
    const token = localStorage.getItem('lta_id_token');
    if (!token) return;
    try {
      const data = await window.LTA_API.callAction('client.getProfile', {}, token);
      currentIdToken = token;
      applyProfile(data.profile);
      document.getElementById('signin-invite-checkout').hidden = true;
    } catch (err) {
      localStorage.removeItem('lta_id_token');
    }
  }

  function applyProfile(profile) {
    if (!profile) return;
    currentProfile = profile;
    // Si ya había una cotización de envío en pantalla, se repite ahora que
    // se sabe si tiene crédito de envío gratis — para que el precio tachado
    // aparezca aunque haya iniciado sesión después de elegir su dirección.
    if (currentOrderType() === 'delivery') refreshDeliveryQuote();
    const nameEl = document.getElementById('field-name');
    const phoneEl = document.getElementById('field-phone');
    if (!nameEl.value && profile.name) nameEl.value = profile.name;
    if (!phoneEl.value && profile.phone) phoneEl.value = profile.phone;
    if (!addressLocked && !document.getElementById('field-address-input').value && profile.address) {
      document.getElementById('field-address-input').value = profile.address;
      if (profile.address_lat && profile.address_lng) {
        // Ya tiene un pin confirmado de una sesión anterior — directo a la
        // vista fija, sin pedirle que lo vuelva a buscar.
        showLockedAddress(profile.address_lat, profile.address_lng);
      }
      // Sin lat/lng guardado (perfil viejo), el texto ya quedó precargado en
      // field-address-input — el cliente solo tiene que tocar la lupa.
    }
    const refEl = document.getElementById('field-address-reference');
    if (refEl && !refEl.value && profile.address_reference) refEl.value = profile.address_reference;
  }

  async function saveProfileFromForm() {
    if (!currentIdToken) return;
    try {
      const payload = {
        name: document.getElementById('field-name').value.trim(),
        phone: document.getElementById('field-phone').value.trim(),
        address: document.getElementById('field-address-input').value.trim(),
        address_reference: document.getElementById('field-address-reference').value.trim()
      };
      const lat = document.getElementById('field-address-lat').value;
      const lng = document.getElementById('field-address-lng').value;
      if (lat && lng) { payload.address_lat = lat; payload.address_lng = lng; }
      await window.LTA_API.callAction('client.upsertProfile', payload, currentIdToken);
    } catch (err) {
      console.warn('No se pudo guardar el perfil:', err.message);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
    window.LTA_PWA_INSTALL.setup(document.getElementById('btn-install'), null);
    restoreSession();

    document.getElementById('image-lightbox-close').addEventListener('click', closeImageLightbox);
    document.getElementById('image-lightbox').addEventListener('click', (e) => {
      if (e.target.id === 'image-lightbox') closeImageLightbox();
    });
    document.getElementById('image-lightbox-add').addEventListener('click', () => {
      if (lightboxOnAdd && lightboxProduct) lightboxOnAdd(lightboxProduct, document.getElementById('image-lightbox-add'));
      closeImageLightbox();
    });
    window.addEventListener('popstate', () => {
      if (lightboxOpen) hideImageLightbox();
      if (cartOverlayOpen) hideCartOverlay();
    });

    document.getElementById('cart-back').addEventListener('click', closeCartOverlay);
    document.getElementById('nav-pedido').addEventListener('click', (e) => {
      e.preventDefault();
      if (isDesktopCart()) {
        document.getElementById('cart-overlay').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      openCartOverlay();
    });
    if (location.hash === '#pedido' && !isDesktopCart()) openCartOverlay({ skipPush: true });

    // La sidebar de escritorio siempre está visible — aria-hidden nunca debe
    // quedarse en "true" ahí, ni al cargar ni si el viewport cruza 1024px
    // (ej. al rotar una tablet grande o redimensionar la ventana).
    function syncCartA11y() {
      const overlay = document.getElementById('cart-overlay');
      overlay.setAttribute('aria-hidden', isDesktopCart() ? 'false' : (cartOverlayOpen ? 'false' : 'true'));
    }
    desktopCartQuery.addEventListener('change', syncCartA11y);
    syncCartA11y();

    window.LTA_INLINE_SIGNIN.render(document.getElementById('signin-invite-checkout'), {
      key: 'checkout',
      message: 'Guarda tu dirección y pide en 10 segundos la próxima vez.',
      iconBase: '../assets/icons/',
      onSignedIn: async (idToken, profile) => {
        currentIdToken = idToken;
        try {
          const data = await window.LTA_API.callAction('client.getProfile', {}, idToken);
          applyProfile(data.profile);
        } catch (err) { /* seguimos con lo que ya escribió */ }
        await saveProfileFromForm();
        window.LTA_TOAST && window.LTA_TOAST.show('Cuenta vinculada. Guardamos tus datos.');
      }
    });

    const sections = document.getElementById('category-sections');
    const cartList = document.getElementById('cart-list');
    const cartEmpty = document.getElementById('cart-empty');
    const cartSubtotal = document.getElementById('cart-subtotal');
    const cartTotal = document.getElementById('cart-total');
    const deliveryFeeRow = document.getElementById('delivery-fee-row');
    const deliveryFeeValue = document.getElementById('delivery-fee-value');
    const addressField = document.getElementById('field-address');
    const orderTypeRadios = document.querySelectorAll('input[name="order_type"]');
    const deliveryOption = document.getElementById('delivery-option');
    const form = document.getElementById('checkout-form');
    const submitBtn = document.getElementById('submit-order');

    let runtimeConfig = { delivery_enabled: window.SITE_CONFIG.featureFlags.deliveryEnabled };

    let cartHasItems = false;
    // Se pone en true justo antes de limpiar el carrito tras un pedido exitoso,
    // para que renderCart() no repinte "carrito vacío" / Subtotal $0 encima del
    // panel de éxito — eso es lo que generaba desconfianza (ver captura del bug).
    let justSubmitted = false;
    const cartShoppingView = document.getElementById('cart-shopping-view');

    /** Repartidor no puede navegar sin un pin — el submit exige carrito con
     * productos y, si es entrega, una dirección confirmada o bloqueada
     * (nunca se queda en un estado sin salida: 'ok'/'approx' siempre tienen
     * algún pin puesto, aunque sea aproximado). */
    function updateSubmitState() {
      const isDelivery = currentOrderType() === 'delivery';
      const addressOk = !isDelivery || addressLocked || addressState === 'ok' || addressState === 'approx';
      submitBtn.disabled = !cartHasItems || !addressOk || !currentPaymentMethod() || (isDelivery && deliveryUnavailable);
    }
    window.LTA_updateSubmitState = updateSubmitState;

    function renderCart() {
      const items = window.LTA_CART.read();
      cartList.innerHTML = '';
      cartHasItems = items.length > 0;
      if (items.length === 0) {
        if (justSubmitted) {
          // El carrito se vació por el pedido recién enviado, no porque esté
          // genuinamente vacío — el panel de éxito ya muestra el costo real,
          // así que este bloque (que volvería a mostrar $0) se mantiene oculto.
          cartShoppingView.classList.add('hidden');
          return;
        }
        cartShoppingView.classList.remove('hidden');
        cartEmpty.hidden = false;
      } else {
        justSubmitted = false;
        cartShoppingView.classList.remove('hidden');
        cartEmpty.hidden = true;
        form.classList.remove('hidden');
        document.getElementById('order-sending').classList.add('hidden');
        document.getElementById('order-sending').classList.remove('flex');
        document.getElementById('order-success').classList.add('hidden');
        document.getElementById('order-success').classList.remove('flex');
        items.forEach((item, i) => cartList.appendChild(renderCartLine(item, i, (idx) => {
          window.LTA_CART.removeAt(idx);
          window.LTA_CART_FLY.bumpBadge(document.getElementById('nav-cart-badge'), window.LTA_CART.count());
          renderCart();
        })));
      }
      const subtotal = window.LTA_CART.subtotal();
      cartSubtotal.textContent = window.LTA_CATALOG.formatPrice(subtotal);
      const isDelivery = currentOrderType() === 'delivery';
      toggleVisible(deliveryFeeRow, isDelivery, 'flex');
      toggleVisible(addressField, isDelivery, 'flex-col');
      if (isDelivery && addressState === 'empty' && !addressLocked) {
        showMapWrap();
        setMapAreaState('idle');
      }
      if (isDelivery && (addressState === 'ok' || addressState === 'approx') && document.getElementById('address-map-wrap').classList.contains('flex')) {
        setTimeout(() => { if (addressMap) addressMap.invalidateSize(); }, 50);
      }
      refreshDeliveryQuote();
      updateSubmitState();
    }

    // Sincroniza el badge del tab "Pedido" con lo que ya traiga el carrito
    // (ej. si vienes de Home con productos agregados). Aparte del flujo de
    // agregar/quitar — no cuelga de "cart-changed" para no adelantarse a la
    // animación de vuelo, que es la que actualiza el número al agregar.
    window.LTA_CART_FLY.setBadge(document.getElementById('nav-cart-badge'), window.LTA_CART.count());

    orderTypeRadios.forEach((r) => r.addEventListener('change', renderCart));
    document.querySelectorAll('input[name="payment_method"]').forEach((r) => r.addEventListener('change', updateSubmitState));
    document.addEventListener('cart-changed', renderCart);

    /** Salida directa cuando la búsqueda no encontró nada — evita que el cliente se quede solo con "arrastra el pin" como única pista. */
    function usarMiUbicacionFallback() {
      const btn = document.getElementById('btn-geo-fallback');
      if (!('geolocation' in navigator)) {
        window.LTA_TOAST.show('Tu navegador no ofrece ubicación — ajusta el pin a mano.', 'error');
        return;
      }
      btn.disabled = true;
      setAddressState('approx', 'Obteniendo tu ubicación…');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          moveMarkerTo(pos.coords.latitude, pos.coords.longitude, 17);
          toggleVisible(document.getElementById('address-empty-help'), false, 'flex');
          onAddressPinDragEnd().finally(() => { btn.disabled = false; });
        },
        () => {
          btn.disabled = false;
          setAddressState('approx', 'No pudimos acceder a tu ubicación — toca el mapa donde está tu casa.');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }

    document.getElementById('btn-geo-fallback').addEventListener('click', usarMiUbicacionFallback);
    document.getElementById('btn-confirmar-direccion').addEventListener('click', () => {
      const lat = document.getElementById('field-address-lat').value;
      const lng = document.getElementById('field-address-lng').value;
      if (lat && lng) showLockedAddress(lat, lng);
    });
    document.getElementById('btn-edit-address').addEventListener('click', enterEditAddress);

    const addressInput = document.getElementById('field-address-input');
    addressInput.addEventListener('input', (e) => onAddressInput(e.target.value));
    addressInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // no mandar el form — este input vive dentro de <form>
      triggerAddressSearchNow();
    });
    document.getElementById('btn-search-address').addEventListener('click', triggerAddressSearchNow);
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#field-address')) document.getElementById('address-predictions').classList.add('hidden');
    });

    function renderMenu(data) {
      runtimeConfig = Object.assign(runtimeConfig, data.config || {});
      toggleVisible(deliveryOption, !!runtimeConfig.delivery_enabled, 'grid');
      toggleVisible(document.getElementById('pickup-only-banner'), !runtimeConfig.delivery_enabled, 'flex');

      const groups = window.LTA_CATALOG.byCategory((data.products || []).sort((a, b) => a.sort_order - b.sort_order));
      const orderedGroups = CATEGORY_ORDER
        .map((id) => groups.find((g) => g.category_id === id))
        .filter(Boolean)
        .concat(groups.filter((g) => !CATEGORY_ORDER.includes(g.category_id)));

      // Las pastillas de filtro salen del mismo catálogo que las secciones —
      // antes vivían hardcodeadas en el HTML y una categoría nueva (ej.
      // "Bebidas") nunca aparecía ahí aunque sus platillos sí se listaran.
      const pillRow = document.getElementById('category-pill-row');
      pillRow.innerHTML = orderedGroups.map((group, i) =>
        '<a href="#' + group.category_id + '" class="category-pill shrink-0 px-3 py-1.5 rounded-full border-[1.5px] font-label-md text-label-md transition-colors' +
        (i === 0 ? ' bg-primary text-on-primary border-primary shadow-sm' : ' text-on-surface-variant border-outline-variant') + '">' +
        window.LTA_ESCAPE.html(group.category) + '</a>'
      ).join('');

      sections.innerHTML = '';
      orderedGroups.forEach((group) => {
        const section = document.createElement('section');
        section.id = group.category_id;
        section.className = 'px-margin lg:px-0 py-3 scroll-mt-32';
        const heading = document.createElement('h2');
        heading.className = 'font-headline-md text-headline-md text-on-surface mb-3';
        heading.textContent = group.category;
        section.appendChild(heading);
        const list = document.createElement('div');
        list.className = 'flex flex-col gap-2.5 md:grid md:grid-cols-2 md:gap-3';
        group.items.forEach((product) => {
          list.appendChild(renderProductCard(product, (p, btn) => {
            window.LTA_CART.addItem(p, {});
            window.LTA_CART_FLY.fly(btn, document.getElementById('nav-pedido'), () => {
              window.LTA_CART_FLY.bumpBadge(document.getElementById('nav-cart-badge'), window.LTA_CART.count());
            });
          }));
        });
        section.appendChild(list);
        sections.appendChild(section);
      });

      setupCategorySpy();
      renderCart();
    }

    // Scroll-spy: la pastilla de categoría se resalta sola según qué
    // sección está en pantalla — antes ninguna reflejaba el scroll.
    let categorySpyObserver = null;
    // En escritorio las categorías cortas (Combo infantil, Extras, Postres)
    // caben enteras en pantalla junto con la anterior — varias secciones
    // quedan "visibles" a la vez y el spy podía regresar la pastilla a una
    // sección previa justo después de que el cliente tocó otra (parecía que
    // el click no hacía nada). suppressSpyUntil congela el resaltado
    // automático un instante tras un click manual en una pastilla.
    let suppressSpyUntil = 0;
    let setActivePillRef = null;
    function setupCategorySpy() {
      if (categorySpyObserver) categorySpyObserver.disconnect();
      const pillRow = document.getElementById('category-pill-row');
      const pills = Array.from(document.querySelectorAll('.category-pill'));
      if (!pills.length) return;

      function setActivePill(id) {
        pills.forEach((p) => {
          const active = p.getAttribute('href') === '#' + id;
          p.classList.toggle('bg-primary', active);
          p.classList.toggle('text-on-primary', active);
          p.classList.toggle('border-primary', active);
          p.classList.toggle('shadow-sm', active);
          p.classList.toggle('text-on-surface-variant', !active);
          p.classList.toggle('border-outline-variant', !active);
          if (active) p.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        });
      }
      setActivePillRef = setActivePill;

      // Delegado en el contenedor (no en cada <a>): las pastillas se vuelven a
      // generar por completo en cada renderMenu (revalidación incluida), un
      // listener por elemento se perdería en la siguiente recarga de datos.
      if (!pillRow.dataset.clickBound) {
        pillRow.dataset.clickBound = '1';
        pillRow.addEventListener('click', (e) => {
          const p = e.target.closest('.category-pill');
          if (!p) return;
          suppressSpyUntil = Date.now() + 400;
          if (setActivePillRef) setActivePillRef(p.getAttribute('href').slice(1));
        });
      }

      // La decisión no usa entry.isIntersecting directamente: con categorías
      // cortas (Combo infantil, Extras, Postres) dos o tres secciones caben
      // visibles a la vez y "la primera visible en orden de documento" caía
      // casi siempre en la sección anterior, nunca en la corta de verdad
      // tocada. En su lugar se recalcula la geometría en cada disparo del
      // observer: la activa es la última sección (más abajo) cuyo borde
      // superior ya cruzó la línea del header — la sección en la que el
      // cliente realmente está parado, sin importar qué tan corta sea.
      const SPY_LINE = 140;
      categorySpyObserver = new IntersectionObserver(() => {
        if (Date.now() < suppressSpyUntil) return;
        const secs = Array.from(sections.children);
        let current = secs.length ? secs[0].id : null;
        for (const sec of secs) {
          if (sec.getBoundingClientRect().top <= SPY_LINE) current = sec.id;
          else break;
        }
        if (current) setActivePill(current);
      }, { rootMargin: '-130px 0px -60% 0px', threshold: 0 });

      Array.from(sections.children).forEach((sec) => categorySpyObserver.observe(sec));
      setActivePill(pills[0].getAttribute('href').slice(1));
    }

    // Pinta rápido con el snapshot (no bloquea el LCP) y, apenas llegue,
    // vuelve a pintar con el refresco en vivo del Sheet — sin recargar la
    // página ni esperar al próximo build/deploy.
    window.LTA_CATALOG.onUpdate(renderMenu);
    window.LTA_CATALOG.load().then(renderMenu);

    const sendingEl = document.getElementById('order-sending');

    async function submitOrder() {
      submitBtn.disabled = true;
      form.classList.add('hidden');
      sendingEl.classList.remove('hidden');
      sendingEl.classList.add('flex');

      const items = window.LTA_CART.read();
      const customer = {
        name: document.getElementById('field-name').value.trim(),
        phone: document.getElementById('field-phone').value.trim(),
        address: document.getElementById('field-address-input').value.trim(),
        addressReference: document.getElementById('field-address-reference').value.trim(),
        lat: document.getElementById('field-address-lat').value,
        lng: document.getElementById('field-address-lng').value,
        notes: document.getElementById('field-notes').value.trim(),
        orderType: currentOrderType(),
        paymentMethod: currentPaymentMethod()
      };

      let result;
      try {
        result = await window.LTA_API.callAction('order.create', {
          branch_id: window.SITE_CONFIG.branchId,
          customer_name: customer.name,
          customer_phone: customer.phone,
          order_type: customer.orderType,
          delivery_address: customer.address,
          address_reference: customer.addressReference,
          delivery_lat: customer.lat,
          delivery_lng: customer.lng,
          notes: customer.notes,
          payment_method: customer.paymentMethod,
          items: items
        }, currentIdToken);
      } catch (err) {
        sendingEl.classList.add('hidden');
        sendingEl.classList.remove('flex');
        form.classList.remove('hidden');
        submitBtn.disabled = false;
        const msg = (err && err.message) || 'No se pudo enviar tu pedido — revisa tu conexión e intenta de nuevo.';
        window.LTA_TOAST && window.LTA_TOAST.show(msg, 'error');
        return;
      }

      const folio = result.order_id;

      if (currentIdToken) await saveProfileFromForm();
      justSubmitted = true;
      window.LTA_CART.clear();

      sendingEl.classList.add('hidden');
      sendingEl.classList.remove('flex');
      const successEl = document.getElementById('order-success');
      successEl.classList.remove('hidden');
      successEl.classList.add('flex');
      document.getElementById('success-folio').textContent = folio;
      const trackingUrl = new URL('../cuenta/rastreo/?folio=' + encodeURIComponent(folio) + '&tel=' + encodeURIComponent(customer.phone), location.href).href;
      document.getElementById('success-tracking-link').href = trackingUrl;

      const saveTrackingResult = document.getElementById('save-tracking-result');
      document.getElementById('btn-save-tracking').addEventListener('click', async () => {
        saveTrackingResult.textContent = '';
        const shareData = {
          title: 'Mi pedido La Tapatía Express',
          text: 'Así sigo mi pedido ' + folio + ':',
          url: trackingUrl
        };
        if (navigator.share) {
          try {
            await navigator.share(shareData);
          } catch (err) {
            if (err.name !== 'AbortError') saveTrackingResult.textContent = 'No se completó — inténtalo de nuevo.';
          }
          return;
        }
        try {
          await navigator.clipboard.writeText(trackingUrl);
          saveTrackingResult.textContent = '✓ Link copiado — pégalo donde lo vuelvas a encontrar fácil.';
        } catch (err) {
          saveTrackingResult.textContent = 'No se pudo copiar — anota tu folio: ' + folio;
        }
      });

      if (result.payment_method === 'transferencia') {
        const transferEl = document.getElementById('success-payment-transfer');
        transferEl.classList.remove('hidden');
        transferEl.classList.add('flex');
        startPaymentCountdown_(Date.now() + PAYMENT_TIMEOUT_MS);
        document.getElementById('transfer-reference').textContent = result.payment_reference || '';
        document.getElementById('transfer-name').textContent = result.bank_account_name || '';
        document.getElementById('transfer-bank').textContent = result.bank_account_bank || '';
        document.getElementById('transfer-number').textContent = result.bank_account_number || '';

        const fullText = 'Referencia: ' + (result.payment_reference || '') +
          '\nTitular: ' + (result.bank_account_name || '') +
          '\nBanco: ' + (result.bank_account_bank || '') +
          '\nCLABE/tarjeta: ' + (result.bank_account_number || '') +
          '\nMonto: ' + window.LTA_CATALOG.formatPrice(result.total);
        const autoNote = document.getElementById('transfer-autocopy-note');
        navigator.clipboard.writeText(fullText)
          .then(() => { autoNote.textContent = 'Ya lo copiamos por ti al portapapeles.'; })
          .catch(() => { /* el navegador bloqueó el copiado sin un toque directo — los botones de abajo sí funcionan */ });

        document.querySelectorAll('.transfer-copy-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const value = document.getElementById(btn.dataset.target).textContent;
            try {
              await navigator.clipboard.writeText(value);
              const original = btn.textContent;
              btn.textContent = '✓';
              setTimeout(() => { btn.textContent = original; }, 1400);
            } catch (err) { /* permiso de portapapeles bloqueado en este contexto */ }
          });
        });

        const yaPagueBtn = document.getElementById('btn-ya-pague');
        const yaPagueZone = document.getElementById('ya-pague-zone');
        yaPagueBtn.addEventListener('click', () => {
          yaPagueZone.innerHTML =
            '<div class="flex flex-col gap-2 p-3 bg-surface-container rounded-lg mt-1">' +
            '  <p class="font-body-sm text-[12.5px] font-bold text-on-surface">Adjunta la captura de tu transferencia</p>' +
            '  <p class="font-label-sm text-[11px] text-on-surface-variant -mt-1">El negocio confirma tu pedido en cuanto la revise.</p>' +
            '  <div id="proof-drop" class="border-2 border-dashed border-outline-variant rounded-lg p-3 text-center font-label-sm text-[11.5px] text-on-surface-variant cursor-pointer">📷 Toca para elegir la captura</div>' +
            '  <input type="file" accept="image/*" id="proof-file" class="hidden">' +
            '  <div id="proof-preview" class="hidden"></div>' +
            '  <button type="button" id="proof-send" disabled class="min-h-[40px] rounded-lg bg-primary text-on-primary font-label-sm text-label-sm font-bold disabled:opacity-40">Enviar comprobante</button>' +
            '</div>';
          yaPagueBtn.classList.add('hidden');

          let proofFile = null;
          const dropEl = document.getElementById('proof-drop');
          const fileInput = document.getElementById('proof-file');
          const previewEl = document.getElementById('proof-preview');
          const sendBtn = document.getElementById('proof-send');

          dropEl.addEventListener('click', () => fileInput.click());
          fileInput.addEventListener('change', () => {
            const file = fileInput.files[0];
            if (!file) return;
            if (!file.type.startsWith('image/')) {
              window.LTA_TOAST.show('Selecciona una imagen.', 'error');
              return;
            }
            proofFile = file;
            const url = URL.createObjectURL(file);
            previewEl.innerHTML = '<img src="' + url + '" class="w-full max-h-48 object-contain rounded-lg" alt="Vista previa del comprobante">';
            previewEl.classList.remove('hidden');
            sendBtn.disabled = false;
          });

          sendBtn.addEventListener('click', async () => {
            if (!proofFile) return;
            sendBtn.disabled = true;
            sendBtn.textContent = 'Enviando…';
            window.LTA_TOAST.showLoading('Enviando comprobante…');
            try {
              const { base64Data, mimeType } = await compressImageToWebp500kb_(proofFile, 1600);
              await window.LTA_API.callAction('order.reportPayment', {
                order_id: folio,
                customer_phone: customer.phone,
                proof_base64Data: base64Data,
                proof_mime_type: mimeType
              }, null);
              clearPaymentCountdown_();
              document.getElementById('payment-banner').innerHTML = '';
              document.getElementById('transfer-fields').style.display = 'none';
              yaPagueZone.innerHTML =
                '<p class="font-label-sm text-[12.5px] font-bold text-tertiary mt-1">✓ Comprobante enviado — el negocio confirma tu pedido en cuanto lo revise.</p>';
              window.LTA_TOAST.show('Comprobante enviado.');
            } catch (err) {
              sendBtn.disabled = false;
              sendBtn.textContent = 'Enviar comprobante';
              window.LTA_TOAST.show('Error: ' + ((err && err.message) || 'no se pudo enviar'), 'error');
            }
          });
        });
      }

      // El fee de envío se calcula server-side (geocoding + zona) — aquí solo
      // mostramos lo que Code.gs ya regresó en la respuesta de order.create.
      // Desglose completo (comida + envío + total) para que el cliente vea de
      // dónde sale el cobro, nunca solo un número combinado.
      if (result.total != null) {
        const breakdown = document.getElementById('success-breakdown');
        breakdown.classList.remove('hidden');
        breakdown.classList.add('flex');

        if (result.subtotal != null) {
          document.getElementById('success-subtotal-value').textContent = window.LTA_CATALOG.formatPrice(result.subtotal);
        }

        document.getElementById('success-total-value').textContent = window.LTA_CATALOG.formatPrice(result.total);
        const totalRow = document.getElementById('success-total-row');
        totalRow.classList.remove('hidden');
        totalRow.classList.add('flex');

        if (customer.orderType === 'delivery' && result.delivery_fee) {
          document.getElementById('success-total-label').textContent = 'Total a pagar (incluye envío)';
          const deliveryRow = document.getElementById('success-delivery-row');
          document.getElementById('success-delivery-value').textContent = window.LTA_CATALOG.formatPrice(result.delivery_fee);
          deliveryRow.classList.remove('hidden');
          deliveryRow.classList.add('flex');
        }
      }

      if (!currentIdToken) {
        window.LTA_INLINE_SIGNIN.render(document.getElementById('signin-invite-postorder'), {
          key: 'postorder',
          message: '¿Guardamos estos datos para tu próximo pedido?',
          iconBase: '../assets/icons/',
          onSignedIn: async (idToken) => {
            currentIdToken = idToken;
            await window.LTA_API.callAction('client.upsertProfile', {
              name: customer.name, phone: customer.phone, address: customer.address, address_reference: customer.addressReference
            }, idToken).catch(() => {});
            window.LTA_TOAST && window.LTA_TOAST.show('¡Guardado! La próxima vez pides más rápido.');
          }
        });
      }
    }

    function hasAcceptedTerms() {
      const version = runtimeConfig.terms_version;
      if (!version) return true; // sin versión configurada todavía, no hay nada que pedir
      if (currentIdToken) return !!(currentProfile && currentProfile.accepted_terms_version === version);
      return localStorage.getItem(TERMS_LS_KEY) === version;
    }

    async function recordTermsAccepted() {
      const version = runtimeConfig.terms_version;
      if (currentIdToken) {
        try { await window.LTA_API.callAction('client.acceptTerms', { version }, currentIdToken); } catch (err) { /* no bloquea el pedido por esto */ }
        currentProfile = Object.assign({}, currentProfile, { accepted_terms_version: version });
      } else {
        localStorage.setItem(TERMS_LS_KEY, version);
      }
    }

    function showTermsGate() {
      document.getElementById('terms-gate-modal').classList.remove('hidden');
      document.getElementById('terms-gate-modal').classList.add('flex');
    }
    function hideTermsGate() {
      document.getElementById('terms-gate-modal').classList.add('hidden');
      document.getElementById('terms-gate-modal').classList.remove('flex');
    }

    document.getElementById('terms-gate-check').addEventListener('change', (e) => {
      document.getElementById('terms-gate-continue').disabled = !e.target.checked;
    });
    document.getElementById('terms-gate-cancel').addEventListener('click', hideTermsGate);
    document.getElementById('terms-gate-continue').addEventListener('click', async () => {
      await recordTermsAccepted();
      hideTermsGate();
      await submitOrder();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!hasAcceptedTerms()) { showTermsGate(); return; }
      await submitOrder();
    });
  });
})();
