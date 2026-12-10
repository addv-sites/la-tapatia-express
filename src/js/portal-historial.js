(function () {
  const TERMINAL_STATUSES = ['entregado', 'cancelado', 'abandonado', 'rechazado'];
  const CANCEL_LABEL = { cancelado: 'Cancelado', abandonado: 'Cancelado', rechazado: 'No aceptado' };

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

  // Línea de estado del pedido en curso — "listo" significa cosas distintas
  // para pickup (recoger en sucursal) que para domicilio (sale a reparto).
  function statusLine(order) {
    switch (order.status) {
      case 'pendiente': return 'Pendiente de confirmar';
      case 'confirmado': return 'Confirmado, va a cocina';
      case 'en_cocina': return '👨‍🍳 En cocina';
      case 'listo': return order.order_type === 'pickup' ? '📦 Listo para recoger' : '✅ Listo, sale a reparto';
      case 'en_reparto': return '🛵 Va en camino';
      default: return order.status;
    }
  }

  function heroCard(order) {
    const items = parseItems(order);
    const itemsText = items.map((it) => it.quantity + 'x ' + escapeHtml(it.name)).join(', ');
    const card = document.createElement('a');
    card.href = '../rastreo/?folio=' + encodeURIComponent(order.order_id) + '&tel=' + encodeURIComponent(order.customer_phone);
    card.dataset.orderId = order.order_id;
    card.className = 'block rounded-2xl p-4 shadow-md flex flex-col gap-2';
    card.style.background = 'linear-gradient(135deg, #b91c1c, #93000b)';
    card.innerHTML =
      '<div class="flex items-center gap-1.5">' +
      '  <span class="w-2 h-2 rounded-full bg-tertiary-fixed animate-pulse"></span>' +
      '  <span class="font-label-sm text-label-sm font-bold text-primary-fixed uppercase tracking-wider">Pedido en curso</span>' +
      '</div>' +
      '<div class="flex items-center justify-between gap-2">' +
      '  <span class="font-headline-sm text-headline-sm text-on-primary">' + escapeHtml(order.order_id) + '</span>' +
      '  <span class="font-price-md text-price-md text-on-primary shrink-0">' + window.LTA_CATALOG.formatPrice(order.total) + '</span>' +
      '</div>' +
      '<p class="font-headline-sm text-headline-sm text-on-primary">' + statusLine(order) + '</p>' +
      '<p class="font-body-sm text-body-sm text-primary-fixed truncate">' + itemsText + '</p>' +
      '<span class="self-start mt-1 px-3.5 py-1.5 rounded-full bg-on-primary text-primary font-label-sm text-label-sm font-bold">Ver detalles →</span>';
    return card;
  }

  function pastRow(order) {
    const row = document.createElement('a');
    row.href = '../rastreo/?folio=' + encodeURIComponent(order.order_id) + '&tel=' + encodeURIComponent(order.customer_phone);
    row.dataset.orderId = order.order_id;
    row.className = 'flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-container-low first:border-t-0';
    const cancelLabel = CANCEL_LABEL[order.status];
    row.innerHTML =
      '<div class="min-w-0 flex flex-col">' +
      '  <span class="font-headline-sm text-headline-sm text-on-surface-variant">' + escapeHtml(order.order_id) + '</span>' +
      '  <span class="font-label-sm text-label-sm text-on-surface-variant">' + humanizeDate(order.created_at) +
           (cancelLabel ? ' · <span class="text-error font-bold">' + cancelLabel + '</span>' : '') + '</span>' +
      '</div>' +
      '<span class="font-price-md text-price-md text-on-surface shrink-0">' + window.LTA_CATALOG.formatPrice(order.total) + '</span>';
    return row;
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

    active.forEach((order) => list.appendChild(heroCard(order)));

    if (past.length) {
      if (active.length) {
        // Con pedido en curso, lo anterior se pliega — no compite con el
        // héroe por atención, pero sigue a un toque de distancia.
        const details = document.createElement('details');
        details.open = true;
        details.className = 'rounded-2xl bg-surface-container-lowest shadow-sm overflow-hidden';
        details.innerHTML =
          '<summary class="list-none flex items-center justify-between px-4 py-3 font-label-md text-label-md font-bold text-on-surface-variant cursor-pointer">' +
          '  <span>Pedidos anteriores (' + past.length + ')</span>' +
          '  <svg class="w-4 h-4 transition-transform open:rotate-180" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-chevron-down"/></svg>' +
          '</summary>';
        past.forEach((order) => details.appendChild(pastRow(order)));
        list.appendChild(details);
      } else {
        // Sin pedido en curso no hay nada que "proteger" — se muestra plano.
        const flat = document.createElement('div');
        flat.className = 'rounded-2xl bg-surface-container-lowest shadow-sm overflow-hidden';
        past.forEach((order) => flat.appendChild(pastRow(order)));
        list.appendChild(flat);
      }
    }

    // Si llegaron desde la notificación de la campana, resalta y centra
    // el pedido correspondiente — así no tienen que buscarlo en la lista.
    const highlight = new URLSearchParams(location.search).get('highlight');
    if (highlight) {
      const target = list.querySelector('[data-order-id="' + CSS.escape(highlight) + '"]');
      if (target) {
        const details = target.closest('details');
        if (details) details.open = true;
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
