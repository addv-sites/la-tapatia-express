(function () {
  let idToken = null;
  let allClients = [];
  let filteredClients = [];
  let activeEmail = null;
  let lastQuery = '';
  let promoFilterOn = false;
  const ordersCache = {};

  const COLUMNS = [
    { key: 'name', label: 'Nombre' },
    { key: 'phone', label: 'Teléfono' },
    { key: 'email', label: 'Email' },
    { key: 'address', label: 'Dirección' },
    { key: 'address_reference', label: 'Referencias' },
    { key: 'orders', label: 'Pedidos' },
    { key: 'spend', label: 'Gasto total' },
    { key: 'marketing_opt_in', label: 'Opt-in marketing' },
    { key: 'created_at', label: 'Cliente desde' },
    { key: 'last_order_at', label: 'Última visita' }
  ];

  /** Quita acentos para comparar "gonzalez" contra "González" — sin esto el buscador parecía no hacer nada con nombres acentuados. */
  const COMBINING_MARKS_RE = new RegExp('[' + String.fromCharCode(0x0300) + '-' + String.fromCharCode(0x036f) + ']', 'g');
  function stripAccents_(s) {
    return String(s || '').normalize('NFD').replace(COMBINING_MARKS_RE, '');
  }
  function norm_(s) {
    return stripAccents_(s).toLowerCase();
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }
  function money(n) {
    return window.LTA_CATALOG ? window.LTA_CATALOG.formatPrice(Number(n) || 0) : '$' + (Number(n) || 0);
  }

  function renderList() {
    const el = document.getElementById('client-list');
    const unit = (n) => (n === 1 ? ' cliente' : ' clientes');
    document.getElementById('client-count').textContent = lastQuery
      ? filteredClients.length + ' de ' + allClients.length + unit(allClients.length)
      : filteredClients.length + unit(filteredClients.length);
    if (!filteredClients.length) {
      el.innerHTML =
        '<div class="flex flex-col items-center text-center gap-1.5 px-4 py-8">' +
        '<svg class="w-7 h-7 text-outline-variant" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-search"/></svg>' +
        '<p class="font-body-sm text-body-sm text-on-surface-variant">Sin coincidencias.</p>' +
        '<p class="font-label-sm text-[11px] text-on-surface-variant max-w-[22ch]">Prueba solo con el apellido, o busca por los últimos dígitos del teléfono.</p>' +
        (lastQuery ? '<button type="button" id="client-search-reset" class="mt-1 font-label-sm text-label-sm font-bold text-primary">Limpiar búsqueda</button>' : '') +
        '</div>';
      const resetBtn = document.getElementById('client-search-reset');
      if (resetBtn) resetBtn.addEventListener('click', resetSearch_);
      return;
    }
    el.innerHTML = filteredClients.map((c) => (
      '<button type="button" data-email="' + window.LTA_ESCAPE.html(c.email) + '" class="client-row w-full flex items-center gap-2.5 px-3.5 py-2.5 border-b border-surface-container-high last:border-b-0 text-left ' +
      (c.email === activeEmail ? 'bg-primary-fixed' : 'hover:bg-surface-container-low') + '">' +
      '<span class="w-7 h-7 rounded-full bg-surface-container-high flex items-center justify-center font-label-sm text-[10px] font-bold text-on-surface-variant shrink-0">' + window.LTA_ESCAPE.html(initials(c.name)) + '</span>' +
      '<span class="min-w-0 flex-1"><span class="block font-label-sm text-label-sm font-bold text-on-surface truncate">' + window.LTA_ESCAPE.html(c.name || c.email) + '</span>' +
      '<span class="block font-label-sm text-[10px] text-on-surface-variant">' + c.orders + ' pedidos · ' + money(c.spend) + '</span></span>' +
      (Number(c.promo_free_delivery_credits || 0) > 0
        ? '<span class="shrink-0 font-label-sm text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed-variant whitespace-nowrap">Envío gratis</span>'
        : '') +
      '</button>'
    )).join('');
    Array.from(el.querySelectorAll('.client-row')).forEach((btn) => {
      btn.addEventListener('click', () => selectClient(btn.dataset.email));
    });
  }

  /**
   * Qué compró + desglose comida/envío por pedido — para que el staff pueda
   * sugerir platillos basándose en el historial real del cliente, no solo
   * ver el total cobrado.
   */
  function orderDetailRow(o) {
    let items;
    try { items = JSON.parse(o.items || '[]'); } catch (e) { items = []; }
    const itemsSummary = items.map((it) => it.quantity + 'x ' + window.LTA_ESCAPE.html(it.name)).join(', ') || '—';
    const deliveryFee = Number(o.delivery_fee || 0);
    const breakdownLine = deliveryFee > 0
      ? '<p class="font-label-sm text-[10.5px] text-on-surface-variant">Comida ' + money(o.subtotal) + ' · Envío ' + money(deliveryFee) + '</p>'
      : '';
    return '<div class="flex flex-col gap-0.5 border-b border-surface-container-high py-2 last:border-b-0">' +
      '<div class="flex items-center justify-between font-body-sm text-body-sm">' +
      '<span class="text-on-surface-variant">' + window.LTA_ESCAPE.html(o.order_id) + ' · ' + window.LTA_DATE.formatDateOnly(o.created_at) + '</span>' +
      '<span class="font-bold text-on-surface">' + money(o.total) + '</span>' +
      '</div>' +
      '<p class="font-label-sm text-[11px] text-on-surface">' + itemsSummary + '</p>' +
      breakdownLine +
      '</div>';
  }

  async function selectClient(email) {
    activeEmail = email;
    renderList();
    const client = allClients.find((c) => c.email === email);
    const detail = document.getElementById('client-detail');
    if (!client) return;
    detail.className = 'bg-surface-container-lowest border border-outline-variant rounded-2xl p-5';
    detail.innerHTML =
      '<div class="flex items-center gap-3 mb-5">' +
      '  <span class="w-12 h-12 rounded-full bg-primary-fixed text-primary flex items-center justify-center font-headline-sm text-headline-sm shrink-0">' + window.LTA_ESCAPE.html(initials(client.name)) + '</span>' +
      '  <div class="min-w-0"><h2 class="font-headline-sm text-headline-sm text-on-surface truncate">' + window.LTA_ESCAPE.html(client.name || 'Sin nombre') + '</h2>' +
      '  <p class="font-body-sm text-body-sm text-on-surface-variant truncate">' + window.LTA_ESCAPE.html(client.email) + ' · ' + window.LTA_ESCAPE.html(client.phone || 'sin teléfono') + '</p></div>' +
      '</div>' +
      '<div class="grid grid-cols-3 gap-2.5 mb-5">' +
      '  <div class="bg-surface-container-low rounded-xl p-3"><p class="font-headline-sm text-headline-sm text-on-surface">' + client.orders + '</p><p class="font-label-sm text-[10px] uppercase tracking-wide text-on-surface-variant">Pedidos</p></div>' +
      '  <div class="bg-surface-container-low rounded-xl p-3"><p class="font-headline-sm text-headline-sm text-on-surface">' + money(client.spend) + '</p><p class="font-label-sm text-[10px] uppercase tracking-wide text-on-surface-variant">Gasto total</p></div>' +
      '  <div class="bg-surface-container-low rounded-xl p-3"><p class="font-headline-sm text-headline-sm text-on-surface">' + (client.last_order_at ? window.LTA_DATE.formatDateOnly(client.last_order_at) : '—') + '</p><p class="font-label-sm text-[10px] uppercase tracking-wide text-on-surface-variant">Última visita</p></div>' +
      '</div>' +
      '<div class="mb-4"><h3 class="font-label-sm text-[10.5px] uppercase tracking-wide text-on-surface-variant mb-1">Dirección guardada</h3>' +
      '  <p class="font-body-md text-body-md text-on-surface">' + window.LTA_ESCAPE.html(client.address || 'Sin dirección guardada') + '</p>' +
      (client.address_reference ? '  <p class="font-body-sm text-body-sm text-on-surface-variant">' + window.LTA_ESCAPE.html(client.address_reference) + '</p>' : '') +
      '</div>' +
      '<div class="mb-4"><h3 class="font-label-sm text-[10.5px] uppercase tracking-wide text-on-surface-variant mb-1">Marketing</h3>' +
      '  <span class="inline-flex items-center px-2.5 py-0.5 rounded-full font-label-sm text-[10px] font-bold ' +
      (client.marketing_opt_in ? 'bg-tertiary-fixed text-on-tertiary-fixed' : 'bg-surface-container-high text-on-surface-variant') + '">' +
      (client.marketing_opt_in ? 'Acepta mensajes' : 'No acepta mensajes') + '</span></div>' +
      '<div class="mb-4"><h3 class="font-label-sm text-[10.5px] uppercase tracking-wide text-on-surface-variant mb-1.5">Tarjeta de sellos</h3>' +
      renderPromoStamps(client) +
      '</div>' +
      '<div><h3 class="font-label-sm text-[10.5px] uppercase tracking-wide text-on-surface-variant mb-1.5">Últimos pedidos</h3>' +
      '  <div id="client-orders" class="flex flex-col gap-1.5"><p class="font-body-sm text-body-sm text-on-surface-variant">Cargando…</p></div></div>';

    try {
      if (!ordersCache[email]) {
        const data = await window.LTA_API.callAction('client.orders', { email }, idToken);
        ordersCache[email] = data.orders || [];
      }
      const orders = ordersCache[email];
      const ordersEl = document.getElementById('client-orders');
      if (ordersEl) {
        ordersEl.innerHTML = orders.length
          ? orders.slice(0, 8).map(orderDetailRow).join('')
          : '<p class="font-body-sm text-body-sm text-on-surface-variant">Sin pedidos registrados.</p>';
      }
    } catch (err) {
      const ordersEl = document.getElementById('client-orders');
      if (ordersEl) ordersEl.innerHTML = '<p class="font-body-sm text-body-sm text-error">No se pudo cargar el historial.</p>';
    }
  }

  /** Mismos sellos visuales que ve el cliente en /cuenta/perfil/ — el admin ve lo mismo, no una interpretación en texto aparte. */
  function renderPromoStamps(client) {
    const threshold = Number(document.getElementById('promo-threshold').value) || 3;
    const credits = Number(client.promo_free_delivery_credits || 0);
    const consecutive = Number(client.promo_consecutive_orders || 0);
    const progressInCycle = consecutive % threshold;

    let stamps = '<div class="flex gap-1.5 mb-2">';
    for (let i = 0; i < threshold; i++) {
      if (i < progressInCycle) {
        stamps += '<div class="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style="background:#006d30;">' +
          '<svg class="w-3.5 h-3.5" style="color:#8bed9d" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-check"/></svg></div>';
      } else if (i === progressInCycle) {
        stamps += '<div class="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style="border:2px dashed #93000b;background:#ffdad633;">' +
          '<svg class="w-3.5 h-3.5" style="color:#93000b" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-navigation"/></svg></div>';
      } else {
        stamps += '<div class="w-7 h-7 rounded-full shrink-0" style="border:2px dashed #e4beb9;"></div>';
      }
    }
    stamps += '</div>';

    const chip = credits > 0
      ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full font-label-sm text-[10px] font-bold bg-primary-fixed text-on-primary-fixed-variant">' +
        credits + (credits === 1 ? ' envío gratis disponible' : ' envíos gratis disponibles') + '</span>'
      : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full font-label-sm text-[10px] font-bold bg-surface-container-high text-on-surface-variant">Sin envío gratis disponible</span>';

    const progressText = consecutive + (consecutive === 1 ? ' pedido entregado seguido en su racha actual.' : ' pedidos entregados seguidos en su racha actual.');

    return stamps + chip + '<p class="font-label-sm text-[10px] text-on-surface-variant mt-1">' + progressText + '</p>';
  }

  function applyFilter(query) {
    lastQuery = query.trim();
    document.getElementById('client-search-clear').classList.toggle('hidden', !lastQuery);
    recomputeFilteredClients();
  }

  function recomputeFilteredClients() {
    const q = lastQuery;
    const nq = norm_(q);
    filteredClients = allClients.filter((c) => {
      const matchesQuery = !q ||
        norm_(c.name).includes(nq) ||
        (c.phone || '').includes(q) ||
        norm_(c.email).includes(nq);
      const matchesPromo = !promoFilterOn || Number(c.promo_free_delivery_credits || 0) > 0;
      return matchesQuery && matchesPromo;
    });
    renderList();
  }

  function resetSearch_() {
    const input = document.getElementById('client-search');
    input.value = '';
    input.focus();
    applyFilter('');
  }

  function togglePromoFilter() {
    promoFilterOn = !promoFilterOn;
    const chip = document.getElementById('promo-filter-chip');
    chip.classList.toggle('bg-primary', promoFilterOn);
    chip.classList.toggle('text-on-primary', promoFilterOn);
    chip.classList.toggle('border-primary', promoFilterOn);
    chip.classList.toggle('bg-surface-container', !promoFilterOn);
    chip.classList.toggle('text-on-surface-variant', !promoFilterOn);
    recomputeFilteredClients();
  }

  function updatePromoFilterCount() {
    const count = allClients.filter((c) => Number(c.promo_free_delivery_credits || 0) > 0).length;
    document.getElementById('promo-filter-count').textContent = '(' + count + ')';
  }

  function downloadCsv(cols, rows, filename) {
    const header = cols.map((c) => c.label).join(',');
    const body = rows.map((r) => cols.map((c) => {
      let v = r[c.key];
      if (c.key === 'marketing_opt_in') v = v ? 'Sí' : 'No';
      if (c.key === 'spend') v = Number(v || 0);
      return '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
    }).join(',')).join('\n');
    const blob = new Blob(['﻿' + header + '\n' + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }

  const PRESETS = {
    all: COLUMNS.map((c) => c.key),
    contact: ['name', 'phone', 'email', 'address'],
    marketing: ['name', 'phone', 'marketing_opt_in']
  };

  function wireExportMenu() {
    const openBtn = document.getElementById('export-open');
    const menu = document.getElementById('export-menu');
    openBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
    document.addEventListener('click', (e) => { if (!e.target.closest('.relative')) menu.classList.add('hidden'); });

    document.querySelectorAll('.export-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        const cols = COLUMNS.filter((c) => PRESETS[key].includes(c.key));
        const rows = key === 'marketing' ? allClients.filter((c) => c.marketing_opt_in) : allClients;
        downloadCsv(cols, rows, 'clientes_la_tapatia_' + key + '.csv');
        menu.classList.add('hidden');
      });
    });

    const customCols = document.getElementById('export-custom-cols');
    customCols.innerHTML = COLUMNS.map((c) =>
      '<label class="flex items-center gap-1.5 font-body-sm text-[11.5px] text-on-surface px-2 py-1.5 rounded-lg bg-surface-container-low">' +
      '<input type="checkbox" value="' + c.key + '" checked class="accent-primary">' + c.label + '</label>'
    ).join('');
    document.getElementById('export-custom-trigger').addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('export-custom-panel').classList.toggle('hidden');
    });
    document.getElementById('export-custom-run').addEventListener('click', (e) => {
      e.stopPropagation();
      const keys = Array.from(customCols.querySelectorAll('input:checked')).map((i) => i.value);
      const cols = COLUMNS.filter((c) => keys.includes(c.key));
      downloadCsv(cols, filteredClients.length ? filteredClients : allClients, 'clientes_la_tapatia_personalizado.csv');
      menu.classList.add('hidden');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.LTA_AUTH_GATE.wireSignOutButton(document.getElementById('btn-signout-header'));
    wireExportMenu();

    document.getElementById('client-search').addEventListener('input', (e) => applyFilter(e.target.value));
    document.getElementById('client-search-clear').addEventListener('click', resetSearch_);
    document.getElementById('promo-filter-chip').addEventListener('click', togglePromoFilter);
    document.getElementById('promo-save').addEventListener('click', savePromoConfig);
    document.getElementById('promo-enabled').addEventListener('change', (e) => togglePromoEnabled(e.target.checked));
    document.getElementById('promo-threshold-minus').addEventListener('click', () => stepThreshold(-1));
    document.getElementById('promo-threshold-plus').addEventListener('click', () => stepThreshold(1));

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Clientes',
      subtitle: 'Acceso solo para staff autorizado de La Tapatía Express.',
      watchSessionExpiry: true,
      onTokenRefreshed: (token) => { idToken = token; },
      onSignedIn: async (token) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('admin-content').classList.remove('hidden');
        document.getElementById('client-list').innerHTML = '<div class="skeleton rounded-xl h-14 m-2"></div>'.repeat(4);
        try {
          const data = await window.LTA_API.callAction('client.listAll', {}, token);
          allClients = (data.clients || []).sort((a, b) => b.spend - a.spend);
          filteredClients = allClients.slice();
          renderList();
          updatePromoFilterCount();
        } catch (err) {
          document.getElementById('admin-content').classList.add('hidden');
          document.getElementById('auth-gate').classList.remove('hidden');
          window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
          return;
        }
        try {
          const configData = await window.LTA_API.callAction('config.read', {}, token);
          const config = configData.config || {};
          document.getElementById('promo-enabled').checked = !!config.promo_enabled;
          document.getElementById('promo-threshold').value = config.promo_orders_threshold || 3;
          updatePromoBanner(!!config.promo_enabled);
        } catch (err) { /* panel de promos no bloquea el resto del admin */ }
      }
    });
  });

  function updatePromoBanner(enabled) {
    const banner = document.getElementById('promo-banner');
    const icon = document.getElementById('promo-banner-icon');
    const title = document.getElementById('promo-banner-title');
    const sub = document.getElementById('promo-banner-sub');
    const stepperWrap = document.getElementById('promo-stepper-wrap');
    const labels = stepperWrap.querySelectorAll('label');
    const minusBtn = document.getElementById('promo-threshold-minus');
    const plusBtn = document.getElementById('promo-threshold-plus');
    const input = document.getElementById('promo-threshold');
    const saveBtn = document.getElementById('promo-save');
    const threshold = input.value || 3;

    if (enabled) {
      banner.style.background = 'linear-gradient(135deg, #b91c1c, #93000b)';
      icon.style.color = '#fff';
      title.style.color = '#fff'; title.textContent = 'Promociones activas';
      sub.style.color = '#ffffffd9'; sub.textContent = 'Envío gratis cada ' + threshold + ' pedidos entregados seguidos';
      stepperWrap.style.background = '#ffffff22';
      labels.forEach((l) => l.style.color = '#fff');
      [minusBtn, plusBtn].forEach((b) => { b.style.background = '#ffffff33'; b.style.color = '#fff'; });
      input.style.background = '#ffffff22'; input.style.color = '#fff';
      saveBtn.style.background = '#fff'; saveBtn.style.color = '#93000b';
    } else {
      banner.style.background = '#eae7eb';
      icon.style.color = '#5b403d';
      title.style.color = '#1b1b1e'; title.textContent = 'Promociones desactivadas';
      sub.style.color = '#5b403d'; sub.textContent = 'Actívalas para premiar a tus clientes frecuentes';
      stepperWrap.style.background = 'transparent';
      labels.forEach((l) => l.style.color = '#5b403d');
      [minusBtn, plusBtn].forEach((b) => { b.style.background = '#f0edf1'; b.style.color = '#93000b'; });
      input.style.background = '#f6f2f7'; input.style.color = '#1b1b1e';
      saveBtn.style.background = '#93000b'; saveBtn.style.color = '#fff';
    }
  }

  async function togglePromoEnabled(checked) {
    const checkbox = document.getElementById('promo-enabled');
    updatePromoBanner(checked);
    try {
      await window.LTA_API.callAction('config.update', { promo_enabled: checked }, idToken);
      window.LTA_TOAST.show(checked ? 'Promociones activadas.' : 'Promociones desactivadas.');
    } catch (err) {
      checkbox.checked = !checked;
      updatePromoBanner(!checked);
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
  }

  function stepThreshold(delta) {
    const input = document.getElementById('promo-threshold');
    const next = Math.max(1, (Number(input.value) || 3) + delta);
    input.value = next;
    updatePromoBanner(document.getElementById('promo-enabled').checked);
  }

  async function savePromoConfig() {
    try {
      await window.LTA_API.callAction('config.update', {
        promo_enabled: document.getElementById('promo-enabled').checked,
        promo_orders_threshold: Number(document.getElementById('promo-threshold').value) || 3
      }, idToken);
      window.LTA_TOAST ? window.LTA_TOAST.show('Promociones guardadas.') : null;
    } catch (err) {
      window.LTA_TOAST ? window.LTA_TOAST.show('Error: ' + err.message, 'error') : alert(err.message);
    }
  }
})();
