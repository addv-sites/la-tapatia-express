/**
 * Campana de notificaciones del cliente: avisa cuando el estado de uno
 * de sus pedidos cambia. Solo aplica si el cliente inició sesión con
 * Google (checkout o cuenta/perfil) — sin eso no hay forma de saber
 * cuáles son "sus" pedidos (order.listMine resuelve por ID token, nunca
 * por dato declarado por el cliente).
 *
 * Los avisos persisten en localStorage (no solo en memoria) para que
 * sobrevivan a un cambio de pantalla, y se agrupan por folio: el grupo
 * de un pedido se borra solo en cuanto ese pedido queda "entregado" —
 * ya no hay nada más que avisar de él. Un pedido rechazado/cancelado sí
 * se conserva, porque ahí el cliente necesita ver el motivo.
 */
(function () {
  const POLL_MS = 25000;
  const SEEN_KEY = 'lta_order_status_seen';
  const PROMO_SEEN_KEY = 'lta_promo_credits_seen';
  const NOTIFS_KEY = 'lta_order_notifs';
  const MAX_NOTIFS = 20;

  const STATUS_LABELS = {
    pendiente: 'Pendiente de confirmar',
    confirmado: 'Confirmado',
    en_cocina: 'En cocina',
    listo: 'Listo',
    en_reparto: 'En camino',
    cancelado: 'Cancelado',
    abandonado: 'Cancelado',
    rechazado: 'No se pudo aceptar'
  };

  /**
   * Copy del motivo real que eligió el staff al rechazar (nunca un texto
   * inventado) — urgencia + reassurance + invitación a reintentar.
   */
  const REJECT_REASON_COPY = {
    saturados: 'Ahorita estamos a tope en cocina 😔 — no te quedes con el antojo, vuelve a intentar tu pedido en unos minutos.',
    por_cerrar: 'Ya estamos por cerrar por hoy 🕗 — te esperamos mañana a primera hora, guardamos tu antojo.',
    agotado: 'Se nos agotó un producto justo ahora — arma de nuevo tu pedido, seguro encuentras algo igual de rico.',
    otro: 'Inténtalo de nuevo en unos minutos o escríbenos por WhatsApp — con gusto te atendemos.'
  };

  let notifications = [];
  let pollTimer = null;

  // El script se incluye con distinta profundidad relativa según la página
  // (src/js/... en la raíz, ../../src/js/... en cuenta/*) — se deriva el
  // prefijo hacia la raíz del propio src del script, nunca a mano.
  function rootPrefix_() {
    const scripts = document.getElementsByTagName('script');
    for (let i = 0; i < scripts.length; i++) {
      const src = scripts[i].getAttribute('src') || '';
      const idx = src.indexOf('src/js/order-notifications.js');
      if (idx !== -1) return src.slice(0, idx);
    }
    return '';
  }

  function readSeen() {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch (e) { return {}; }
  }
  function writeSeen(map) {
    localStorage.setItem(SEEN_KEY, JSON.stringify(map));
  }

  function loadNotifications_() {
    try { return JSON.parse(localStorage.getItem(NOTIFS_KEY)) || []; } catch (e) { return []; }
  }
  function saveNotifications_() {
    localStorage.setItem(NOTIFS_KEY, JSON.stringify(notifications));
  }

  function relativeTime_(ts) {
    const diffMin = Math.round((Date.now() - ts) / 60000);
    if (diffMin < 1) return 'hace un momento';
    if (diffMin < 60) return 'hace ' + diffMin + ' min';
    const diffH = Math.round(diffMin / 60);
    if (diffH < 24) return 'hace ' + diffH + (diffH === 1 ? ' hora' : ' horas');
    const diffD = Math.round(diffH / 24);
    return 'hace ' + diffD + (diffD === 1 ? ' día' : ' días');
  }

  // ---- Ding suave, una sola vez — distinto de las alarmas de KDS/repartidor ----
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  (function primeAudioOnFirstGesture() {
    const unlock = () => {
      ensureAudio();
      document.removeEventListener('click', unlock);
      document.removeEventListener('touchend', unlock);
    };
    document.addEventListener('click', unlock);
    document.addEventListener('touchend', unlock);
  })();
  function playChime() {
    const ctx = ensureAudio();
    const t = ctx.currentTime + 0.02;
    const fundamental = 660;
    const partials = [
      { ratio: 1,    gain: 0.26, decay: 1.1 },
      { ratio: 2.01, gain: 0.14, decay: 0.9 },
      { ratio: 3.0,  gain: 0.08, decay: 0.7 }
    ];
    partials.forEach((p) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fundamental * p.ratio, t);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(p.gain, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + p.decay);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + p.decay + 0.05);
    });
  }

  // Agrupa por folio (orden de llegada del grupo más reciente primero) y
  // deja aparte los avisos sin folio (promos) al final.
  function groupedNotifications_() {
    const groups = [];
    const byOrder = {};
    const loose = [];
    notifications.forEach((n) => {
      if (!n.orderId) { loose.push(n); return; }
      if (!byOrder[n.orderId]) {
        byOrder[n.orderId] = { orderId: n.orderId, items: [] };
        groups.push(byOrder[n.orderId]);
      }
      byOrder[n.orderId].items.push(n);
    });
    return { groups, loose };
  }

  function notifRowHtml_(n) {
    return '<div data-notif-id="' + n.id + '" class="flex gap-2.5 p-3 border-t border-surface-container-low first:border-t-0' +
      (n.orderId ? ' cursor-pointer hover:bg-surface-container-low transition-colors' : '') + '">' +
      '  <span class="w-2 h-2 rounded-full ' + (n.urgent ? 'bg-error' : 'bg-tertiary') + ' shrink-0 mt-1.5"></span>' +
      '  <div class="min-w-0">' +
      '    <p class="font-label-sm text-label-sm font-bold text-on-surface">' + n.title + '</p>' +
      '    <p class="font-label-sm text-[10.5px] text-on-surface-variant mt-0.5">' + (n.subtitle || relativeTime_(n.ts)) + '</p>' +
      '  </div>' +
      '</div>';
  }

  function renderPanel() {
    const list = document.getElementById('bell-notif-list');
    if (!list) return;
    if (!notifications.length) {
      list.innerHTML = '<div class="p-6 text-center font-body-sm text-body-sm text-on-surface-variant">Sin novedades por ahora.</div>';
      return;
    }
    const { groups, loose } = groupedNotifications_();
    list.innerHTML =
      groups.map((g) =>
        '<div class="bg-error-container/40">' +
        '  <div class="flex items-center gap-1.5 px-3 py-2 bg-error-container/70">' +
        '    <span class="w-1.5 h-1.5 rounded-full bg-primary animate-pulse"></span>' +
        '    <b class="font-label-sm text-[10px] font-bold text-primary uppercase tracking-wide">Pedido activo · ' + g.orderId + '</b>' +
        '  </div>' +
        g.items.map(notifRowHtml_).join('') +
        '</div>'
      ).join('') +
      loose.map(notifRowHtml_).join('');
  }

  function updateBadge() {
    const badge = document.getElementById('bell-badge');
    if (!badge) return;
    const unread = notifications.filter((n) => !n.read).length;
    badge.textContent = unread;
    badge.classList.toggle('hidden', unread === 0);
    badge.classList.toggle('flex', unread > 0);
  }

  function pushNotification_(title, opts) {
    opts = opts || {};
    notifications.unshift({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title,
      ts: Date.now(),
      subtitle: opts.subtitle,
      urgent: !!opts.urgent,
      orderId: opts.orderId,
      read: false
    });
    notifications = notifications.slice(0, MAX_NOTIFS);
    saveNotifications_();
    updateBadge();
    renderPanel();

    const badge = document.getElementById('bell-badge');
    if (badge) { badge.classList.remove('cart-bump'); void badge.offsetWidth; badge.classList.add('cart-bump'); }
    const bellIcon = document.getElementById('bell-icon');
    if (bellIcon) { bellIcon.classList.remove('bell-ring'); void bellIcon.offsetWidth; bellIcon.classList.add('bell-ring'); }
    playChime();
    try { if ('vibrate' in navigator) navigator.vibrate([400, 150, 400]); } catch (e) {}
  }

  // El pedido ya se entregó — no queda nada más que avisar de él, así que
  // su grupo completo desaparece del panel (no solo se marca leído).
  function pruneOrder_(orderId) {
    const before = notifications.length;
    notifications = notifications.filter((n) => n.orderId !== orderId);
    if (notifications.length !== before) {
      saveNotifications_();
      updateBadge();
      renderPanel();
    }
  }

  function addNotification(orderId, status, rejectReason) {
    if (status === 'rechazado') {
      const subtitle = REJECT_REASON_COPY[rejectReason] || REJECT_REASON_COPY.otro;
      pushNotification_('Pedido ' + orderId + ' no se pudo aceptar 😔', { subtitle, urgent: true, orderId });
      return;
    }
    const label = status === 'en_reparto' ? 'Tu pedido va en camino 🛵' : (STATUS_LABELS[status] || status);
    pushNotification_('Pedido ' + orderId + ' — ' + label, { orderId });
  }

  function addPromoNotification() {
    pushNotification_('¡Ganaste envío gratis! 🎉 Se aplica en tu próximo pedido a domicilio.');
  }

  async function poll(token) {
    let data;
    try {
      data = await window.LTA_API.callAction('order.listMine', {}, token);
    } catch (err) {
      return; // sin conexión o token vencido — se reintenta en el próximo poll
    }
    const orders = data.orders || [];
    const seen = readSeen();
    let changed = false;
    orders.forEach((o) => {
      const prev = seen[o.order_id];
      if (prev !== undefined && prev !== o.status) {
        if (o.status === 'entregado') {
          pruneOrder_(o.order_id);
        } else {
          addNotification(o.order_id, o.status, o.reject_reason);
        }
      }
      if (prev !== o.status) { seen[o.order_id] = o.status; changed = true; }
    });
    if (changed) writeSeen(seen);

    // Reconciliación: por si una sesión anterior se cerró justo antes de
    // que corriera el poll que detectó la entrega — nunca debe quedar un
    // grupo de un pedido que ya consta como entregado.
    orders.filter((o) => o.status === 'entregado').forEach((o) => pruneOrder_(o.order_id));

    try {
      const profileData = await window.LTA_API.callAction('client.getProfile', {}, token);
      const credits = Number((profileData.profile || {}).promo_free_delivery_credits || 0);
      const seenCredits = Number(localStorage.getItem(PROMO_SEEN_KEY) || 0);
      if (credits > seenCredits) addPromoNotification();
      if (credits !== seenCredits) localStorage.setItem(PROMO_SEEN_KEY, String(credits));
    } catch (err) { /* sin perfil todavía o token vencido — se reintenta en el próximo poll */ }
  }

  function togglePanel() {
    const panel = document.getElementById('bell-panel');
    if (!panel) return;
    const opening = panel.classList.contains('hidden') || panel.classList.contains('opacity-0');
    if (opening) {
      panel.classList.remove('hidden', 'opacity-0', 'scale-95', 'pointer-events-none');
      if (notifications.some((n) => !n.read)) {
        notifications.forEach((n) => { n.read = true; });
        saveNotifications_();
      }
      updateBadge();
    } else {
      panel.classList.add('opacity-0', 'scale-95', 'pointer-events-none');
    }
  }

  function init() {
    const token = localStorage.getItem('lta_id_token');
    const bellWrap = document.getElementById('bell-wrap');
    if (!token || !bellWrap) return; // sin sesión, no hay campana que mostrar

    notifications = loadNotifications_();
    updateBadge();
    renderPanel();

    bellWrap.classList.remove('hidden');
    document.getElementById('bell-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      togglePanel();
    });
    document.addEventListener('click', (e) => {
      const panel = document.getElementById('bell-panel');
      if (panel && !panel.classList.contains('hidden') && !panel.classList.contains('opacity-0') && !bellWrap.contains(e.target)) {
        togglePanel();
      }
    });
    document.getElementById('bell-notif-list').addEventListener('click', (e) => {
      const row = e.target.closest('[data-notif-id]');
      if (!row) return;
      const n = notifications.find((x) => x.id === row.getAttribute('data-notif-id'));
      if (n && n.orderId) location.href = rootPrefix_() + 'cuenta/historial/?highlight=' + encodeURIComponent(n.orderId);
    });

    poll(token);
    pollTimer = setInterval(() => poll(token), POLL_MS);
  }

  window.addEventListener('beforeunload', () => { if (pollTimer) clearInterval(pollTimer); });

  document.addEventListener('DOMContentLoaded', init);
  window.LTA_ORDER_NOTIFS = { init };
})();
