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
    const wrap = document.createElement('div');
    wrap.dataset.orderId = order.order_id;
    wrap.className = 'border-t border-surface-container-low first:border-t-0';

    const link = document.createElement('a');
    link.href = '../rastreo/?folio=' + encodeURIComponent(order.order_id) + '&tel=' + encodeURIComponent(order.customer_phone);
    link.className = 'flex items-center justify-between gap-2 px-4 py-3';
    const cancelLabel = CANCEL_LABEL[order.status];
    link.innerHTML =
      '<div class="min-w-0 flex flex-col">' +
      '  <span class="font-headline-sm text-headline-sm text-on-surface-variant">' + escapeHtml(order.order_id) + '</span>' +
      '  <span class="font-label-sm text-label-sm text-on-surface-variant">' + humanizeDate(order.created_at) +
           (cancelLabel ? ' · <span class="text-error font-bold">' + cancelLabel + '</span>' : '') + '</span>' +
      '</div>' +
      '<span class="font-price-md text-price-md text-on-surface shrink-0">' + window.LTA_CATALOG.formatPrice(order.total) + '</span>';
    wrap.appendChild(link);

    if (order.status === 'entregado') {
      wrap.appendChild(reportToggle(order));
    }

    return wrap;
  }

  // ---- Reporte de incidencia del cliente: folio ya resuelto (este pedido),
  // motivo + hasta 4 fotos comprimidas a WebP (≤200KB c/u) en el navegador. ----

  const REPORT_REASONS = ['Producto en mal estado', 'Faltó algo', 'Error de pedido', 'Otro'];
  const MAX_REPORT_PHOTOS = 4;
  const MAX_REPORT_PHOTO_BYTES = 200 * 1024;

  function compressToWebpBase64_(file, maxDim) {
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
          // Tamaño real del byte stream ~= 3/4 del largo del base64 — se baja
          // la calidad hasta caber en MAX_REPORT_PHOTO_BYTES, nunca se manda el original.
          while (dataUrl.length * 0.75 > MAX_REPORT_PHOTO_BYTES && quality > 0.1) {
            quality -= 0.1;
            dataUrl = canvas.toDataURL('image/webp', quality);
          }
          resolve({ base64Data: dataUrl.split(',')[1], sizeBytes: Math.round(dataUrl.length * 0.75) });
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function reportToggle(order) {
    const box = document.createElement('div');
    box.className = 'px-4 pb-2.5 -mt-1';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'font-label-sm text-[11px] font-bold text-primary';
    btn.textContent = 'Reportar un problema';
    box.appendChild(btn);

    let formBuilt = false;
    let formEl = null;

    btn.addEventListener('click', () => {
      if (!formBuilt) {
        formEl = reportForm(order, () => {
          btn.remove();
          formEl.remove();
          const done = document.createElement('p');
          done.className = 'font-label-sm text-[11px] font-bold text-tertiary';
          done.textContent = '✓ Reporte enviado — gracias por avisarnos.';
          box.appendChild(done);
        });
        box.appendChild(formEl);
        formBuilt = true;
      }
      const open = formEl.classList.toggle('hidden');
      btn.textContent = formEl.classList.contains('hidden') ? 'Reportar un problema' : 'Ocultar';
    });

    return box;
  }

  function reportForm(order, onSuccess) {
    const form = document.createElement('div');
    form.className = 'hidden mt-2 bg-surface-container-low rounded-xl p-3 flex flex-col gap-2.5';

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'flex flex-wrap gap-1.5';
    let selectedReason = REPORT_REASONS[0];
    REPORT_REASONS.forEach((label, i) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'font-label-sm text-[11px] font-bold px-2.5 py-1 rounded-full border ' +
        (i === 0 ? 'bg-primary border-primary text-on-primary' : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant');
      chip.textContent = label;
      chip.addEventListener('click', () => {
        selectedReason = label;
        Array.from(chipsWrap.children).forEach((c) => {
          c.className = 'font-label-sm text-[11px] font-bold px-2.5 py-1 rounded-full border bg-surface-container-lowest border-outline-variant text-on-surface-variant';
        });
        chip.className = 'font-label-sm text-[11px] font-bold px-2.5 py-1 rounded-full border bg-primary border-primary text-on-primary';
      });
      chipsWrap.appendChild(chip);
    });
    form.appendChild(chipsWrap);

    const textarea = document.createElement('textarea');
    textarea.placeholder = 'Cuéntanos qué pasó…';
    textarea.className = 'w-full min-h-[56px] rounded-lg border border-outline-variant bg-surface-container-lowest p-2 font-body-sm text-[12.5px] text-on-surface';
    form.appendChild(textarea);

    const dropZone = document.createElement('div');
    dropZone.className = 'border-2 border-dashed border-outline-variant rounded-lg p-3 text-center font-label-sm text-[11px] text-on-surface-variant cursor-pointer';
    dropZone.textContent = '📷 Toca para agregar fotos — se comprimen a WebP (máx. 200KB c/u)';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    fileInput.className = 'hidden';
    form.appendChild(dropZone);
    form.appendChild(fileInput);
    dropZone.addEventListener('click', () => fileInput.click());

    const photoGrid = document.createElement('div');
    photoGrid.className = 'flex gap-2 flex-wrap';
    form.appendChild(photoGrid);

    const compressedPhotos = [];

    fileInput.addEventListener('change', () => {
      Array.from(fileInput.files).forEach((file) => {
        if (!file.type.startsWith('image/')) return;
        if (compressedPhotos.length >= MAX_REPORT_PHOTOS) {
          window.LTA_TOAST.show('Máximo ' + MAX_REPORT_PHOTOS + ' fotos por reporte.', 'error');
          return;
        }
        const thumb = document.createElement('div');
        thumb.className = 'w-14 h-14 rounded-lg overflow-hidden relative bg-surface-container shrink-0';
        thumb.innerHTML = '<span class="absolute inset-0 flex items-center justify-center font-label-sm text-[9px] text-on-surface-variant">comprimiendo…</span>';
        photoGrid.appendChild(thumb);

        compressToWebpBase64_(file, 1200).then(({ base64Data, sizeBytes }) => {
          compressedPhotos.push({ base64Data, mimeType: 'image/webp' });
          const kb = Math.round(sizeBytes / 1024);
          thumb.innerHTML =
            '<img src="data:image/webp;base64,' + base64Data + '" class="w-full h-full object-cover" alt="">' +
            '<span class="absolute bottom-0 left-0 right-0 bg-black/60 text-white font-label-sm text-[8px] text-center py-0.5">WebP · ' + kb + 'KB</span>';
        }).catch((err) => {
          thumb.remove();
          window.LTA_TOAST.show('No se pudo procesar esa foto: ' + err.message, 'error');
        });
      });
      fileInput.value = '';
    });

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'min-h-[40px] rounded-lg bg-primary text-on-primary font-label-md text-label-md font-bold';
    submitBtn.textContent = 'Enviar reporte';
    form.appendChild(submitBtn);

    submitBtn.addEventListener('click', async () => {
      if (selectedReason === 'Otro' && !textarea.value.trim()) {
        window.LTA_TOAST.show('Cuéntanos un poco más en "Otro".', 'error');
        return;
      }
      const reason = selectedReason + (textarea.value.trim() ? ' — ' + textarea.value.trim() : '');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando…';
      try {
        const token = localStorage.getItem('lta_id_token');
        await window.LTA_API.callAction('client.incidentReport', {
          order_id: order.order_id,
          reason: reason,
          photos: compressedPhotos
        }, token);
        window.LTA_TOAST.show('Reporte enviado — gracias por avisarnos.');
        onSuccess();
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar reporte';
        window.LTA_TOAST.show('Error: ' + err.message, 'error');
      }
    });

    return form;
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
      keepAliveDays: 5,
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
