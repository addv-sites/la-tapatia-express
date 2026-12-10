(function () {
  const TERMINAL_STATUSES = ['entregado', 'cancelado', 'abandonado', 'rechazado'];

  const STATUS_META = {
    pendiente:  { label: 'Pendiente',   badge: 'bg-surface-container-high text-on-surface-variant' },
    confirmado: { label: 'Confirmado',  badge: 'bg-secondary-container text-on-secondary-container' },
    en_cocina:  { label: 'En cocina',   badge: 'bg-secondary text-on-secondary' },
    listo:      { label: 'Listo',       badge: 'bg-tertiary-container text-on-tertiary-container' },
    en_reparto: { label: 'En camino',   badge: 'bg-primary text-on-primary', pulse: true },
    entregado:  { label: 'Entregado',   badge: 'bg-surface-container-high text-on-surface-variant' },
    cancelado:  { label: 'Cancelado',   badge: 'bg-error-container text-on-error-container' },
    abandonado: { label: 'Cancelado',   badge: 'bg-error-container text-on-error-container' },
    rechazado:  { label: 'No aceptado', badge: 'bg-error-container text-on-error-container' }
  };

  function parseItems(order) {
    try { return JSON.parse(order.items || '[]'); } catch (e) { return []; }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // "Hoy"/"Ayer" en vez de ISO crudo — el ISO no deja ver de un vistazo
  // cuál pedido es reciente sin hacer el cálculo mental de la fecha.
  function humanizeDate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const time = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'Hoy · ' + time;
    if (d.toDateString() === yesterday.toDateString()) return 'Ayer · ' + time;
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) + ' · ' + time;
  }

  function statusBadge(status) {
    const meta = STATUS_META[status] || { label: status, badge: 'bg-surface-container-high text-on-surface-variant' };
    return '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-label-sm text-[11px] font-bold shrink-0 ' + meta.badge + '">' +
      (meta.pulse ? '<span class="w-1.5 h-1.5 rounded-full bg-on-primary animate-pulse"></span>' : '') +
      escapeHtml(meta.label) + '</span>';
  }

  function orderCard(order, opts) {
    opts = opts || {};
    const items = parseItems(order);
    const itemsText = items.map((it) => it.quantity + 'x ' + escapeHtml(it.name)).join(', ');
    const card = document.createElement('a');
    card.href = '../rastreo/?folio=' + encodeURIComponent(order.order_id) + '&tel=' + encodeURIComponent(order.customer_phone);
    card.dataset.orderId = order.order_id;
    card.className = 'block bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col gap-1.5' +
      (opts.active ? ' border-l-4 border-primary' : '');
    card.innerHTML =
      '<div class="flex items-center justify-between gap-2">' +
      '  <span class="font-headline-sm text-headline-sm text-primary">' + escapeHtml(order.order_id) + '</span>' +
      '  <span class="font-price-md text-price-md text-on-surface shrink-0">' + window.LTA_CATALOG.formatPrice(order.total) + '</span>' +
      '</div>' +
      '<p class="font-body-sm text-body-sm text-on-surface-variant truncate">' + itemsText + '</p>' +
      '<div class="flex items-center justify-between gap-2 mt-0.5">' +
      '  <span class="font-label-sm text-label-sm text-on-surface-variant">' + humanizeDate(order.created_at) + '</span>' +
      statusBadge(order.status) +
      '</div>';
    return card;
  }

  function sectionHeader(text) {
    const h = document.createElement('p');
    h.className = 'font-label-sm text-label-sm font-bold text-on-surface-variant uppercase tracking-wider mt-1 first:mt-0';
    h.textContent = text;
    return h;
  }

  function renderOrders(orders) {
    const list = document.getElementById('orders-list');
    const empty = document.getElementById('orders-empty');
    list.innerHTML = '';
    if (!orders.length) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    const sorted = orders.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const active = sorted.filter((o) => !TERMINAL_STATUSES.includes(o.status));
    const past = sorted.filter((o) => TERMINAL_STATUSES.includes(o.status));

    if (active.length) {
      list.appendChild(sectionHeader(active.length > 1 ? 'Pedidos activos' : 'Pedido activo'));
      active.forEach((order) => list.appendChild(orderCard(order, { active: true })));
    }
    if (past.length) {
      list.appendChild(sectionHeader('Pedidos anteriores'));
      past.forEach((order) => list.appendChild(orderCard(order)));
    }

    // Si llegaron desde la notificación de la campana, resalta y centra
    // el pedido correspondiente — así no tienen que buscarlo en la lista.
    const highlight = new URLSearchParams(location.search).get('highlight');
    if (highlight) {
      const target = list.querySelector('[data-order-id="' + CSS.escape(highlight) + '"]');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('order-card-highlight');
        setTimeout(() => target.classList.remove('order-card-highlight'), 2600);
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Historial de Pedidos',
      subtitle: 'Inicia sesión con tu cuenta de Google para ver tus pedidos anteriores.',
      onSignedIn: async (token) => {
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('history-content').classList.remove('hidden');
        document.getElementById('orders-list').innerHTML =
          '<div class="skeleton rounded-xl h-20"></div>'.repeat(3);
        try {
          const data = await window.LTA_API.callAction('order.listMine', {}, token);
          renderOrders(data.orders || []);
        } catch (err) {
          document.getElementById('orders-list').innerHTML = '';
          window.LTA_TOAST.show('No se pudo cargar tu historial: ' + err.message, 'error');
        }
      }
    });
  });
})();
