(function () {
  let idToken = null;
  let drivers = [];

  const UNASSIGNED_KEY = '__sin_repartidor__';

  function money(n) {
    return window.LTA_CATALOG.formatPrice(n);
  }

  function driverLabel(driverId) {
    if (!driverId || driverId === UNASSIGNED_KEY) return 'Entregas por link sin repartidor registrado';
    const d = drivers.find((x) => x.email === driverId);
    return d ? d.name : driverId;
  }

  function initials(label) {
    const parts = label.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  function groupByDriver(orders) {
    const groups = {};
    orders.forEach((o) => {
      const key = o.driver_id || UNASSIGNED_KEY;
      if (!groups[key]) groups[key] = [];
      groups[key].push(o);
    });
    return groups;
  }

  function renderGroups(orders) {
    const wrap = document.getElementById('driver-groups');
    wrap.innerHTML = '';

    if (!orders.length) {
      document.getElementById('empty-state').classList.remove('hidden');
      updateGrandTotal(orders);
      return;
    }
    document.getElementById('empty-state').classList.add('hidden');

    const groups = groupByDriver(orders);
    // El bucket "sin repartidor" (entregas por link) al final — son las que
    // necesitan más contexto manual del admin para saber a quién pagarle.
    const keys = Object.keys(groups).sort((a, b) => {
      if (a === UNASSIGNED_KEY) return 1;
      if (b === UNASSIGNED_KEY) return -1;
      return driverLabel(a).localeCompare(driverLabel(b));
    });

    keys.forEach((key) => {
      wrap.appendChild(driverCard(key, groups[key]));
    });

    updateGrandTotal(orders);
  }

  function sumPayout(orders) {
    return orders.reduce((sum, o) => sum + Number(o.driver_payout || 0), 0);
  }

  function updateGrandTotal(orders) {
    const pending = orders.filter((o) => o.driver_payment_status !== 'pagado');
    document.getElementById('grand-total').textContent = money(sumPayout(pending));
    document.getElementById('grand-count').textContent = pending.length + (pending.length === 1 ? ' envío' : ' envíos');
  }

  function driverCard(key, items) {
    const label = driverLabel(key);
    const unassigned = key === UNASSIGNED_KEY;
    const pendingItems = items.filter((o) => o.driver_payment_status !== 'pagado');
    const debt = sumPayout(pendingItems);

    const card = document.createElement('div');
    card.className = 'bg-surface-container-lowest rounded-2xl p-4 shadow-sm flex flex-col gap-2.5' +
      (unassigned ? ' border-l-4 border-secondary' : '');

    const top = document.createElement('div');
    top.className = 'flex items-center gap-3';
    top.innerHTML =
      '<div class="w-10 h-10 rounded-full flex items-center justify-center font-bold text-[13px] shrink-0 ' +
      (unassigned ? 'bg-secondary-container text-on-secondary-container' : 'bg-primary-fixed text-on-primary-fixed-variant') + '">' +
      (unassigned ? '🔗' : initials(label)) + '</div>' +
      '<div class="min-w-0 flex-1">' +
      '  <p class="font-label-md text-label-md font-bold text-on-surface truncate">' + window.LTA_ESCAPE.html(label) + '</p>' +
      '  <p class="font-body-sm text-[12px] ' + (debt > 0 ? 'text-error' : 'text-tertiary') + '">' +
      (debt > 0 ? 'Le debes ' + money(debt) + ' · ' + pendingItems.length + (pendingItems.length === 1 ? ' envío' : ' envíos') : 'Al corriente — $0 pendiente') +
      '  </p>' +
      '</div>';

    if (debt > 0) {
      const markAllBtn = document.createElement('button');
      markAllBtn.type = 'button';
      markAllBtn.className = 'shrink-0 font-label-sm text-[11px] font-bold bg-surface-container text-on-surface px-3 py-1.5 rounded-lg';
      markAllBtn.textContent = 'Marcar pagado';
      markAllBtn.addEventListener('click', () => markAll(pendingItems, card, key, items));
      top.appendChild(markAllBtn);
    }
    card.appendChild(top);

    if (unassigned) {
      const warn = document.createElement('p');
      warn.className = 'font-label-sm text-[10.5px] text-on-secondary-container bg-secondary-container/20 rounded-lg px-2.5 py-1.5';
      warn.textContent = 'Se entregaron por link sin asignar un repartidor dado de alta — confirma a mano a quién corresponde cada uno antes de pagar.';
      card.appendChild(warn);
    }

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'text-left font-label-sm text-[11px] font-bold text-primary';
    expandBtn.textContent = 'Ver detalle ▾';
    card.appendChild(expandBtn);

    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'hidden flex-col gap-1.5 pt-1';
    items
      .slice()
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .forEach((o) => itemsWrap.appendChild(orderRow(o)));
    card.appendChild(itemsWrap);

    expandBtn.addEventListener('click', () => {
      const open = itemsWrap.classList.toggle('flex');
      itemsWrap.classList.toggle('hidden', !open);
      expandBtn.textContent = open ? 'Ocultar detalle ▴' : 'Ver detalle ▾';
    });

    return card;
  }

  function reasonLabel(order) {
    return order.promo_applied ? 'Cortesía' : (order.payment_method === 'transferencia' ? 'Transferencia' : 'Otro');
  }

  function orderRow(order) {
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-2 border-t border-dashed border-outline-variant pt-1.5 text-[11.5px]';
    const isPaid = order.driver_payment_status === 'pagado';
    row.innerHTML =
      '<span class="text-on-surface-variant">' + order.order_id + ' · ' + window.LTA_DATE.formatDateOnly(order.created_at) +
      ' · <span class="font-bold">' + reasonLabel(order) + '</span></span>' +
      '<span class="font-bold">' + money(order.driver_payout || 0) + '</span>';

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'font-label-sm text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ' +
      (isPaid ? 'bg-tertiary-container text-on-tertiary-container' : 'bg-error-container text-on-error-container');
    pill.textContent = isPaid ? 'Pagado' : 'Pendiente';
    pill.addEventListener('click', () => togglePayment(order, pill));
    row.appendChild(pill);
    return row;
  }

  async function togglePayment(order, pill) {
    const nextStatus = order.driver_payment_status === 'pagado' ? 'pendiente' : 'pagado';
    pill.disabled = true;
    try {
      await window.LTA_API.callAction('order.driverPaymentUpdate', { order_id: order.order_id, status: nextStatus }, idToken);
      order.driver_payment_status = nextStatus;
      window.LTA_TOAST.show(order.order_id + ' → ' + nextStatus);
      loadAndRender();
    } catch (err) {
      pill.disabled = false;
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
  }

  async function markAll(pendingItems, card, key, allItemsInGroup) {
    try {
      await Promise.all(pendingItems.map((o) =>
        window.LTA_API.callAction('order.driverPaymentUpdate', { order_id: o.order_id, status: 'pagado' }, idToken)
      ));
      window.LTA_TOAST.show(driverLabel(key) + ': marcado todo como pagado.');
      loadAndRender();
    } catch (err) {
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
  }

  let cachedOrders = [];

  async function loadAndRender() {
    const data = await window.LTA_API.callAction('driverPayments.list', {}, idToken);
    cachedOrders = data.orders || [];
    renderGroups(cachedOrders);
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.LTA_AUTH_GATE.wireSignOutButton(document.getElementById('btn-signout-header'));

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Pagos a repartidor',
      subtitle: 'Acceso solo para staff autorizado de La Tapatía Express.',
      watchSessionExpiry: true,
      onTokenRefreshed: (token) => { idToken = token; },
      onSignedIn: async (token) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('admin-content').classList.remove('hidden');
        try {
          const driversData = await window.LTA_API.callAction('driver.listAll', {}, token);
          drivers = driversData.drivers || [];
          await loadAndRender();
        } catch (err) {
          document.getElementById('admin-content').classList.add('hidden');
          document.getElementById('auth-gate').classList.remove('hidden');
          window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
        }
      }
    });
  });
})();
