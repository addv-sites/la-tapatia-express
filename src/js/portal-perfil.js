(function () {
  let idToken = null;
  let editing = false;
  let promoThreshold = 0;

  const editableFields = () => [
    document.getElementById('field-name'),
    document.getElementById('field-phone'),
    document.getElementById('field-address'),
    document.getElementById('field-address-ref'),
    document.getElementById('field-opt-in'),
    document.getElementById('btn-search-address')
  ];

  // --- Dirección: buscador + mapa + GPS (mismo patrón que menu-page.js, un
  // solo campo en vez de calle+número+CP+colonia — aquí no hay esa
  // granularidad previa que preservar). ---
  const MORELIA_CENTER = [19.7008, -101.1844];
  let addressMap = null;
  let addressMarker = null;

  function debounce_(fn, ms) {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  /**
   * Antes el mapa aparecía recién cuando ya había un resultado — mientras
   * tanto no había ningún indicio de qué iba a pasar ni de que algo estaba
   * buscando. Ahora el recuadro del mapa vive siempre visible en 3 estados:
   * 'idle' (invita a escribir), 'loading' (esqueleto mientras se busca) y
   * 'ready' (el mapa real de Leaflet, ya con pin).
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

  /** El mapa real (Leaflet) solo se activa cuando ya hay un pin que mostrar. */
  function revealMap() {
    showMapWrap();
    initAddressMap();
    setMapAreaState('ready');
    setTimeout(() => { if (addressMap) addressMap.invalidateSize(); }, 50);
  }

  function hideMap() {
    const wrap = document.getElementById('address-map-wrap');
    wrap.classList.add('hidden');
    wrap.classList.remove('flex');
  }

  function toggleVisible_(el, visible, displayClass) {
    el.classList.toggle('hidden', !visible);
    el.classList.toggle(displayClass, visible);
  }

  function setAddressState(state, message) {
    const badge = document.getElementById('address-map-badge');
    const dot = document.getElementById('address-map-badge-dot');
    const text = document.getElementById('address-map-badge-text');
    const feedback = document.getElementById('address-feedback');
    const styles = {
      ok: { dot: 'bg-tertiary', label: 'Dirección guardada', msg: message || 'Ubicación confirmada — así se entrega tu pedido.' },
      approx: { dot: 'bg-secondary', label: 'Ubicación aproximada', msg: message || 'Ajusta el pin a tu casa si no quedó exacto.' }
    };
    const s = styles[state] || styles.approx;
    badge.classList.remove('hidden');
    badge.classList.add('flex');
    dot.className = 'w-1.5 h-1.5 rounded-full ' + s.dot;
    text.textContent = s.label;
    feedback.textContent = s.msg;
  }

  function moveMarkerTo(lat, lng, zoom) {
    document.getElementById('field-address-lat').value = lat;
    document.getElementById('field-address-lng').value = lng;
    if (!addressMap) return;
    addressMap.setView([lat, lng], zoom || 16);
    addressMarker.setLatLng([lat, lng]);
  }

  async function onAddressPinDragEnd() {
    const ll = addressMarker.getLatLng();
    document.getElementById('field-address-lat').value = ll.lat;
    document.getElementById('field-address-lng').value = ll.lng;
    const addressEl = document.getElementById('field-address');
    const previous = addressEl.value;
    setAddressState('approx', 'Buscando dirección de ese punto…');
    try {
      const data = await window.LTA_API.readAction('geo.reverseGeocode', { lat: ll.lat, lng: ll.lng });
      addressEl.value = data.address;
      setAddressState('ok', 'Pin ajustado a mano — así se entrega tu pedido.');
    } catch (err) {
      addressEl.value = previous;
      setAddressState('approx', 'Pin ajustado a mano — no pudimos traducirlo a texto, pero la ubicación sí quedó guardada.');
    }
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
  }

  function pinIconSvg_() {
    return '<svg viewBox="0 0 24 24" fill="none"><path d="M12 2C7.6 2 4 5.6 4 10c0 6 8 12 8 12s8-6 8-12c0-4.4-3.6-8-8-8z" fill="currentColor"/><circle cx="12" cy="10" r="3" fill="#fff"/></svg>';
  }

  /** Misma fila enriquecida (colonia + precisión) que el checkout — ver menu-page.js. */
  function renderPredictionRow(r, i) {
    const label = window.LTA_ESCAPE.html(r.label);
    const colonia = r.colonia ? window.LTA_ESCAPE.html(r.colonia) : '';
    const tag = r.precise
      ? '<span class="shrink-0 font-label-sm text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-tertiary-container/20 text-tertiary">Precisión de calle</span>'
      : '<span class="shrink-0 font-label-sm text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-secondary-container/30 text-secondary">Zona aproximada</span>';
    return '<button type="button" data-i="' + i + '" class="w-full text-left px-3 py-2.5 flex items-center gap-2.5 border-t border-surface-container-high first:border-t-0 hover:bg-surface-container-low">' +
      '<svg class="w-4 h-4 shrink-0 text-primary" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-pin"/></svg>' +
      '<span class="min-w-0 flex-1"><span class="block font-body-sm text-body-sm text-on-surface truncate">' + label + '</span>' +
      (colonia ? '<span class="block font-label-sm text-[11px] text-on-surface-variant">' + colonia + '</span>' : '') + '</span>' +
      tag +
      '</button>';
  }

  async function runAddressSearchNow(query) {
    const q = query.trim();
    if (q.length < 4) return [];
    try {
      const data = await window.LTA_API.readAction('geo.search', { q: q + ', Morelia, Michoacán' });
      return data.results || [];
    } catch (err) {
      return [];
    }
  }

  function pickAddressResult(r) {
    document.getElementById('field-address').value = r.label;
    document.getElementById('address-predictions').classList.add('hidden');
    toggleVisible_(document.getElementById('address-empty-help'), false, 'flex');
    revealMap();
    moveMarkerTo(r.lat, r.lng, r.precise ? 17 : 15);
    setAddressState(r.precise ? 'ok' : 'approx');
  }

  async function performAddressSearch(query) {
    const box = document.getElementById('address-predictions');
    if (query.trim().length < 4) { box.classList.add('hidden'); setMapAreaState('idle'); toggleVisible_(document.getElementById('address-empty-help'), false, 'flex'); return; }
    const results = await runAddressSearchNow(query);
    if (!results.length) {
      box.classList.add('hidden');
      revealMap();
      toggleVisible_(document.getElementById('address-empty-help'), true, 'flex');
      setAddressState('approx', 'No encontramos esa calle — toca el mapa donde está tu casa.');
      return;
    }
    setMapAreaState('idle');
    toggleVisible_(document.getElementById('address-empty-help'), false, 'flex');
    box.innerHTML = results.map(renderPredictionRow).join('');
    box.classList.remove('hidden');
    Array.from(box.children).forEach((btn, i) => btn.addEventListener('click', () => pickAddressResult(results[i])));
  }

  const runAddressSearchDebounced = debounce_(performAddressSearch, 500);

  /** Feedback instantáneo al teclear — no espera el debounce para avisar que algo pasa. */
  function onAddressInput(value) {
    const q = value.trim();
    showMapWrap();
    if (q.length >= 4) {
      setMapAreaState('loading');
    } else {
      setMapAreaState('idle');
      document.getElementById('address-predictions').classList.add('hidden');
    }
    runAddressSearchDebounced(value);
  }

  /** Lupa / Enter: busca ya, sin esperar el debounce — el botón debe sentirse inmediato. */
  function triggerAddressSearchNow() {
    const input = document.getElementById('field-address');
    showMapWrap();
    if (input.value.trim().length >= 4) setMapAreaState('loading');
    performAddressSearch(input.value);
  }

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
        toggleVisible_(document.getElementById('address-empty-help'), false, 'flex');
        onAddressPinDragEnd().finally(() => { btn.disabled = false; });
      },
      () => {
        btn.disabled = false;
        setAddressState('approx', 'No pudimos acceder a tu ubicación — toca el mapa donde está tu casa.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  function setEditing(value) {
    editing = value;
    const btn = document.getElementById('save-profile');
    editableFields().forEach((f) => { f.disabled = !editing; });
    btn.textContent = editing ? 'Guardar' : 'Editar';
    btn.classList.toggle('bg-secondary', editing);
    btn.classList.toggle('bg-primary', !editing);

    if (editing) {
      const lat = document.getElementById('field-address-lat').value;
      const lng = document.getElementById('field-address-lng').value;
      if (lat && lng) {
        revealMap();
        moveMarkerTo(Number(lat), Number(lng), 16);
        setAddressState('ok');
      } else {
        showMapWrap();
        setMapAreaState('idle');
      }
    } else {
      document.getElementById('address-predictions').classList.add('hidden');
      toggleVisible_(document.getElementById('address-empty-help'), false, 'flex');
      hideMap();
    }
  }

  async function loadProfile() {
    const data = await window.LTA_API.callAction('client.getProfile', {}, idToken);
    const p = data.profile || {};
    document.getElementById('field-name').value = p.name || '';
    document.getElementById('field-phone').value = p.phone || '';
    document.getElementById('field-address').value = p.address || '';
    document.getElementById('field-address-ref').value = p.address_reference || '';
    document.getElementById('field-address-lat').value = p.address_lat || '';
    document.getElementById('field-address-lng').value = p.address_lng || '';
    document.getElementById('field-opt-in').checked = !!p.marketing_opt_in;
    renderPromo(p);
  }

  /** Tarjeta de sellos: cada pedido entregado llena un sello; el siguiente queda marcado como "meta". */
  function renderPromo(p) {
    const card = document.getElementById('promo-card');
    if (!promoThreshold) { card.classList.add('hidden'); card.classList.remove('flex'); return; }
    card.classList.remove('hidden');
    card.classList.add('flex');

    const credits = Number(p.promo_free_delivery_credits || 0);
    const consecutive = Number(p.promo_consecutive_orders || 0);
    const progressInCycle = consecutive % promoThreshold;

    const row = document.getElementById('promo-stamp-row');
    row.innerHTML = '';
    for (let i = 0; i < promoThreshold; i++) {
      const stamp = document.createElement('div');
      stamp.className = 'w-9 h-9 rounded-full flex items-center justify-center shrink-0';
      if (i < progressInCycle) {
        stamp.style.background = '#006d30';
        stamp.innerHTML = '<svg class="w-4 h-4" style="color:#8bed9d" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-check"/></svg>';
      } else if (i === progressInCycle) {
        stamp.style.cssText = 'border:2px dashed #93000b;background:#ffdad633';
        stamp.innerHTML = '<svg class="w-4 h-4" style="color:#93000b" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-navigation"/></svg>';
      } else {
        stamp.style.cssText = 'border:2px dashed #e4beb9';
      }
      row.appendChild(stamp);
    }

    const chip = document.getElementById('promo-credits-chip');
    const progressText = document.getElementById('promo-progress-text');
    if (credits > 0) {
      chip.textContent = credits + (credits === 1 ? ' disponible' : ' disponibles');
      chip.style.background = '#ffdad6';
      chip.style.color = '#93000b';
      chip.classList.remove('hidden');
      progressText.innerHTML = 'Ya tienes <strong>' + credits + (credits === 1 ? ' crédito' : ' créditos') +
        '</strong> de envío gratis — se aplica solo en tu próximo pedido a domicilio.';
    } else {
      chip.classList.add('hidden');
      const remaining = promoThreshold - progressInCycle;
      progressText.textContent = remaining + (remaining === 1 ? ' pedido más' : ' pedidos más') + ' y tu envío es gratis.';
    }
  }

  async function save() {
    const btn = document.getElementById('save-profile');
    btn.disabled = true;
    try {
      const lat = document.getElementById('field-address-lat').value;
      const lng = document.getElementById('field-address-lng').value;
      await window.LTA_API.callAction('client.upsertProfile', {
        name: document.getElementById('field-name').value.trim(),
        phone: document.getElementById('field-phone').value.trim(),
        address: document.getElementById('field-address').value.trim(),
        address_reference: document.getElementById('field-address-ref').value.trim(),
        address_lat: lat || undefined,
        address_lng: lng || undefined
      }, idToken);
      await window.LTA_API.callAction('client.optInMarketing', {
        optIn: document.getElementById('field-opt-in').checked
      }, idToken);
      window.LTA_TOAST.show('Perfil guardado.');
      setEditing(false);
    } catch (err) {
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
    btn.disabled = false;
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('save-profile').addEventListener('click', () => {
      if (editing) {
        save();
      } else {
        setEditing(true);
      }
    });
    document.getElementById('profile-form').addEventListener('submit', (e) => e.preventDefault());

    const addressInput = document.getElementById('field-address');
    addressInput.addEventListener('input', (e) => onAddressInput(e.target.value));
    addressInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      triggerAddressSearchNow();
    });
    document.getElementById('btn-search-address').addEventListener('click', triggerAddressSearchNow);
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#field-address') && !e.target.closest('#address-predictions') && !e.target.closest('#btn-search-address')) {
        document.getElementById('address-predictions').classList.add('hidden');
      }
    });
    document.getElementById('btn-geo-fallback').addEventListener('click', usarMiUbicacionFallback);

    document.getElementById('btn-signout').addEventListener('click', () => {
      localStorage.removeItem('lta_id_token');
      window.LTA_AUTH.signOut();
      location.reload();
    });

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Mi Cuenta',
      subtitle: 'Inicia sesión con tu cuenta de Google para ver y editar tus datos guardados.',
      keepAliveDays: 5,
      onTokenRefreshed: (token) => { idToken = token; },
      onSignedIn: async (token, profile) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('profile-content').classList.remove('hidden');
        document.getElementById('account-email').textContent = profile.email || '';
        try {
          const configData = await window.LTA_API.callAction('config.read', {}, token);
          const config = configData.config || {};
          promoThreshold = config.promo_enabled ? Number(config.promo_orders_threshold || 0) : 0;
        } catch (err) { promoThreshold = 0; }
        try {
          await loadProfile();
        } catch (err) {
          window.LTA_TOAST.show('No se pudo cargar tu perfil: ' + err.message, 'error');
        }
        document.getElementById('profile-skeleton').classList.add('hidden');
        document.getElementById('profile-form').classList.remove('hidden');
        document.getElementById('profile-form').classList.add('flex');
      }
    });
  });
})();
