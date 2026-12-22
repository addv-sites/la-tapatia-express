(function () {
  const POLL_MS = 15000;
  let idToken = null;
  let pollTimer = null;
  let drivers = [];
  let deliveryWhatsapp = '';

  const COLUMNS = [
    { id: 'pendiente', title: 'Por Confirmar', statuses: ['pendiente'] },
    { id: 'cocina', title: 'En Cocina', statuses: ['confirmado', 'en_cocina'] },
    { id: 'listo', title: 'Listo / En Reparto', statuses: ['listo', 'en_reparto'] }
  ];

  function parseItems(order) {
    try { return JSON.parse(order.items || '[]'); } catch (e) { return []; }
  }

  function orderCard(order) {
    const items = parseItems(order);
    const summary = items.map((it) => it.quantity + 'x ' + it.name).join(', ');
    const card = document.createElement('div');
    card.className = 'bg-[#eef3f6] rounded-xl p-4 shadow-sm flex flex-col gap-2';
    card.innerHTML =
      '<div class="rounded-lg border-l-4 border-tertiary bg-tertiary-container/10 p-2.5 flex flex-col gap-1.5">' +
      '  <span class="font-label-sm text-[10px] font-bold uppercase tracking-wide text-tertiary">Cliente</span>' +
      '  <div class="flex items-start justify-between">' +
      '    <span class="font-headline-sm text-headline-sm text-primary">' + order.order_id + '</span>' +
      '    <span class="font-label-sm text-label-sm text-on-surface-variant">' + (order.order_type === 'delivery' ? 'A domicilio' : 'Para llevar') + '</span>' +
      '  </div>' +
      '  <p class="font-label-md text-label-md font-bold text-on-surface">' + window.LTA_ESCAPE.html(order.customer_name) + '</p>' +
      '  <p class="font-body-sm text-body-sm text-on-surface-variant">' + summary + '</p>' +
      '  <div class="flex items-center justify-between pt-1">' +
      '    <span class="font-price-md text-price-md text-on-surface font-bold">' + window.LTA_CATALOG.formatPrice(order.total) + '</span>' +
      '    <a href="https://wa.me/' + String(order.customer_phone).replace(/\D/g, '') + '" target="_blank" rel="noopener" aria-label="Escribir al cliente por WhatsApp" class="text-whatsapp-green"><svg class="w-5 h-5" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-whatsapp"/></svg></a>' +
      '  </div>' +
      '</div>' +
      (order.payment_method === 'transferencia'
        ? '<div class="rounded-lg ' + (order.payment_status === 'reportado' ? 'bg-tertiary text-on-tertiary' : 'bg-secondary-container text-on-secondary-container') + ' px-3 py-2.5 flex flex-col gap-1.5">' +
          '  <div class="flex items-center gap-1.5 font-label-sm text-label-sm">' +
          '    <span aria-hidden="true">💳</span>' +
          '    <span>' + (order.payment_status === 'reportado' ? 'Pago reportado' : 'Transferencia pendiente') + '</span>' +
          '  </div>' +
          '  <div class="flex items-center justify-between gap-2 font-body-sm text-body-sm opacity-90">' +
          '    <span>' + (order.payment_status === 'reportado' ? 'Ref. ' + window.LTA_ESCAPE.html(order.payment_reference || '') + ' · checa tu banco' : 'Esperando que el cliente pague') + '</span>' +
          (order.payment_proof_url
            ? '    <a href="' + order.payment_proof_url + '" target="_blank" rel="noopener" class="shrink-0 underline font-bold">Ver captura</a>'
            : '') +
          '  </div>' +
          '</div>'
        : '') +
      (order.promo_applied
        ? '<div class="rounded-lg bg-tertiary text-on-tertiary px-3 py-2 flex items-center gap-2 font-label-sm text-label-sm font-bold">' +
          '  <svg class="w-4 h-4 shrink-0" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-cake"/></svg>' +
          '  Envío de cortesía — lo paga el negocio, no el cliente' +
          '</div>'
        : '') +
      '<div class="flex items-center gap-2 pt-2 action-slot"></div>';

    const actionSlot = card.querySelector('.action-slot');

    if (order.status === 'pendiente') {
      const waitingOnProof = order.payment_method === 'transferencia' && order.payment_status !== 'reportado';
      if (waitingOnProof) {
        const waitBtn = document.createElement('button');
        waitBtn.type = 'button';
        waitBtn.disabled = true;
        waitBtn.className = 'flex-1 py-1.5 px-3 rounded-lg font-label-sm text-label-sm font-bold bg-surface-container text-on-surface-variant opacity-70 cursor-not-allowed';
        waitBtn.textContent = 'Esperando comprobante de pago';
        actionSlot.appendChild(waitBtn);
      } else {
        actionSlot.appendChild(actionBtn('Aceptar', 'bg-tertiary text-on-tertiary', () => updateStatus(order.order_id, 'confirmado')));
      }
      actionSlot.appendChild(actionBtn('Rechazar', 'bg-surface-container text-error', () => openRejectPopover(order.order_id)));
    } else if (order.status === 'confirmado' || order.status === 'en_cocina') {
      actionSlot.appendChild(actionBtn('Marcar Listo', 'bg-secondary text-on-secondary w-full', () => updateStatus(order.order_id, 'listo')));
    } else if (order.status === 'listo' || order.status === 'en_reparto') {
      const finalizeBtn = actionBtn('Finalizar y Entregar', 'bg-tertiary text-on-tertiary w-full', () => updateStatus(order.order_id, 'entregado'));
      if (order.order_type === 'delivery') {
        const repartidorBlock = document.createElement('div');
        repartidorBlock.className = 'rounded-lg border-l-4 border-secondary bg-secondary-container/15 p-2.5 flex flex-col gap-2 w-full';
        const label = document.createElement('span');
        label.className = 'font-label-sm text-[10px] font-bold uppercase tracking-wide text-on-secondary-container';
        label.textContent = 'Repartidor';
        repartidorBlock.appendChild(label);
        repartidorBlock.appendChild(driverSelect(order));
        repartidorBlock.appendChild(deliveryLinkBlock(order));

        const stack = document.createElement('div');
        stack.className = 'flex flex-col gap-2 w-full';
        stack.appendChild(repartidorBlock);
        stack.appendChild(finalizeBtn);
        actionSlot.appendChild(stack);
      } else {
        actionSlot.appendChild(finalizeBtn);
      }
    }

    return card;
  }

  function driverSelect(order) {
    const wrap = document.createElement('div');
    wrap.className = 'flex items-center gap-2 w-full';
    wrap.innerHTML =
      '<svg class="w-5 h-5 text-on-surface-variant shrink-0" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-person"/></svg>' +
      '<select class="flex-1 min-h-[40px] rounded-lg border border-outline-variant bg-surface px-2 font-label-sm text-label-sm text-on-surface"></select>';

    const select = wrap.querySelector('select');
    const currentDriver = String(order.driver_id || '').toLowerCase();

    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'Sin asignar';
    select.appendChild(emptyOpt);

    drivers.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.email;
      opt.textContent = d.name;
      if (d.email === currentDriver) opt.selected = true;
      select.appendChild(opt);
    });

    select.addEventListener('change', () => assignDriver(order.order_id, select.value));
    return wrap;
  }

  /**
   * Link de acceso sin login a la app de reparto, atado a este pedido. Si ya
   * se generó uno activo, se muestra en vez de ofrecer generar otro (no tiene
   * caso invalidar un link que ya se mandó). Se invalida solo al marcar
   * "entregado" (action_orderUpdateStatus_ en Code.gs).
   */
  function deliveryLinkBlock(order) {
    const wrap = document.createElement('div');
    wrap.className = 'w-full';
    if (order.delivery_token && order.delivery_token_status === 'active') {
      renderLinkResult(wrap, order.order_id, order.delivery_token);
    } else {
      const btn = actionBtn('Generar link de reparto', 'bg-surface-container text-on-surface w-full', async () => {
        btn.disabled = true;
        try {
          const data = await window.LTA_API.callAction('order.generateDeliveryLink', { order_id: order.order_id }, idToken);
          renderLinkResult(wrap, order.order_id, data.token);
        } catch (err) {
          window.LTA_TOAST.show('Error: ' + err.message, 'error');
          btn.disabled = false;
        }
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function renderLinkResult(wrap, orderId, token) {
    const url = new URL('../../repartidor/d/', location.href).href +
      '?o=' + encodeURIComponent(orderId) + '&t=' + encodeURIComponent(token);
    wrap.innerHTML =
      '<div class="flex flex-col gap-1.5 w-full">' +
      '  <div class="text-[10px] font-mono bg-surface-container px-2 py-1.5 rounded-lg truncate">' + url + '</div>' +
      '  <div class="flex gap-2">' +
      '    <button type="button" class="copy-link flex-1 py-1.5 px-2 rounded-lg bg-surface-container text-on-surface font-label-sm text-label-sm font-bold">Copiar</button>' +
      '    <a class="wa-link flex-1 py-1.5 px-2 rounded-lg bg-whatsapp-green text-on-primary font-label-sm text-label-sm font-bold text-center" target="_blank" rel="noopener">WhatsApp</a>' +
      '  </div>' +
      '</div>';
    wrap.querySelector('.copy-link').addEventListener('click', () => {
      navigator.clipboard.writeText(url).then(() => window.LTA_TOAST.show('Link copiado.'));
    });
    const msg = 'Pedido ' + orderId + ' listo para entregar. Tu acceso: ' + url;
    wrap.querySelector('.wa-link').href = deliveryWhatsapp
      ? 'https://wa.me/' + String(deliveryWhatsapp).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg)
      : 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  async function assignDriver(orderId, driverId) {
    try {
      await window.LTA_API.callAction('order.assignDriver', { order_id: orderId, driver_id: driverId }, idToken);
      window.LTA_TOAST.show(driverId ? orderId + ' asignado a repartidor' : orderId + ' sin asignar');
    } catch (err) {
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
      loadOrders();
    }
  }

  function actionBtn(label, classes, onClick) {
    const btn = document.createElement('button');
    btn.className = 'flex-1 py-1.5 px-3 rounded-lg font-label-sm text-label-sm font-bold ' + classes;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  async function updateStatus(orderId, status) {
    try {
      await window.LTA_API.callAction('order.updateStatus', { order_id: orderId, status }, idToken);
      window.LTA_TOAST.show(orderId + ' → ' + status);
      loadOrders();
    } catch (err) {
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
  }

  async function rejectOrder(orderId, reason) {
    try {
      await window.LTA_API.callAction('order.updateStatus', { order_id: orderId, status: 'rechazado', reject_reason: reason }, idToken);
      window.LTA_TOAST.show(orderId + ' rechazado.');
      loadOrders();
    } catch (err) {
      window.LTA_TOAST.show('Error: ' + err.message, 'error');
    }
  }

  /** Motivo real elegido por el staff — nunca un texto inventado — arma el aviso que recibe el cliente en su campana. */
  const REJECT_REASONS = [
    { value: 'saturados', label: 'Estamos saturados ahorita' },
    { value: 'por_cerrar', label: 'Estamos por cerrar' },
    { value: 'agotado', label: 'Se agotó un producto' },
    { value: 'otro', label: 'Otro' }
  ];

  function openRejectPopover(orderId) {
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4';
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    const onEscape = (e) => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', onEscape); } };
    document.addEventListener('keydown', onEscape);

    const panel = document.createElement('div');
    panel.className = 'bg-surface-container-lowest rounded-xl p-5 w-full max-w-sm flex flex-col gap-3 shadow-lg';
    panel.innerHTML =
      '<p class="font-headline-sm text-headline-sm text-on-surface">¿Por qué se rechaza ' + orderId + '?</p>' +
      '<p class="font-body-sm text-body-sm text-on-surface-variant -mt-2">El cliente recibe un aviso con este motivo — elige el real.</p>';

    const list = document.createElement('div');
    list.className = 'flex flex-col gap-2';
    REJECT_REASONS.forEach((r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'min-h-[44px] rounded-lg border border-surface-container px-4 text-left font-label-md text-label-md text-on-surface hover:bg-surface-container active:scale-[0.98] transition-transform';
      btn.textContent = r.label;
      btn.addEventListener('click', () => { overlay.remove(); rejectOrder(orderId, r.value); });
      list.appendChild(btn);
    });
    panel.appendChild(list);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'min-h-[44px] rounded-lg font-label-md text-label-md text-on-surface-variant mt-1';
    cancelBtn.textContent = 'Cancelar';
    cancelBtn.addEventListener('click', () => overlay.remove());
    panel.appendChild(cancelBtn);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
  }

  async function loadOrders() {
    const data = await window.LTA_API.callAction('order.list', {}, idToken);
    const orders = (data.orders || []).filter((o) => o.status !== 'entregado' && o.status !== 'cancelado' && o.status !== 'abandonado' && o.status !== 'rechazado');

    COLUMNS.forEach((col) => {
      const container = document.getElementById('col-' + col.id);
      container.innerHTML = '';
      const colOrders = orders.filter((o) => col.statuses.includes(o.status));
      document.getElementById('count-' + col.id).textContent = colOrders.length;
      colOrders.forEach((o) => container.appendChild(orderCard(o)));
    });

    // Alarma: suena mientras haya al menos un pedido "pendiente" sin atender.
    const pendienteCount = orders.filter((o) => o.status === 'pendiente').length;
    if (pendienteCount > 0) {
      window.LTA_KDS_ALARM.start();
    } else {
      window.LTA_KDS_ALARM.stop();
    }
  }

  function pollLoadOrders() {
    loadOrders().catch((err) => {
      window.LTA_TOAST.show('No se pudo actualizar el tablero: ' + err.message, 'error');
      if (/no autorizado/i.test(err.message)) {
        clearInterval(pollTimer);
        pollTimer = null;
        document.getElementById('admin-content').classList.add('hidden');
        document.getElementById('auth-gate').classList.remove('hidden');
        window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.LTA_AUTH_GATE.wireSignOutButton(document.getElementById('btn-signout-header'));

    const soundSelect = document.getElementById('kds-sound-select');
    soundSelect.value = window.LTA_KDS_ALARM.getSelected();
    soundSelect.addEventListener('change', () => {
      window.LTA_KDS_ALARM.setSelected(soundSelect.value);
      window.LTA_KDS_ALARM.preview(soundSelect.value);
    });

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Gestión de Pedidos',
      subtitle: 'Acceso solo para staff autorizado de La Tapatía Express.',
      watchSessionExpiry: true,
      onTokenRefreshed: (token) => { idToken = token; },
      onSignedIn: async (token) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('admin-content').classList.remove('hidden');
        COLUMNS.forEach((col) => {
          document.getElementById('col-' + col.id).innerHTML =
            '<div class="skeleton rounded-xl h-24 mb-2"></div>'.repeat(2);
        });
        try {
          const driverData = await window.LTA_API.callAction('driver.list', {}, idToken);
          drivers = driverData.drivers || [];
          try {
            const configData = await window.LTA_API.callAction('config.read', {}, idToken);
            deliveryWhatsapp = (configData.config || {}).delivery_whatsapp_number || '';
          } catch (err) { /* el boton de WhatsApp cae a abrir el selector de contactos */ }
          await loadOrders();
          pollTimer = setInterval(pollLoadOrders, POLL_MS);
        } catch (err) {
          document.getElementById('admin-content').classList.add('hidden');
          document.getElementById('auth-gate').classList.remove('hidden');
          window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
        }
      }
    });
  });

  window.addEventListener('beforeunload', () => {
    if (pollTimer) clearInterval(pollTimer);
    window.LTA_KDS_ALARM.stop();
  });
})();
