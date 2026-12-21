(function () {
  // Solo para calcular la cuenta regresiva que ve el cliente — la autoridad
  // real es Apps Script (checkPaymentTimeouts), que puede tardar unos
  // minutos de más según cuándo caiga su trigger de cada 5 min.
  const PAYMENT_TIMEOUT_MS = 10 * 60 * 1000;
  let paymentCountdownTimer = null;

  const STEPS = [
    { statuses: ['pendiente', 'confirmado', 'en_cocina', 'listo', 'en_reparto', 'entregado'], label: 'Recibido y confirmado' },
    { statuses: ['en_cocina', 'listo', 'en_reparto', 'entregado'], label: 'En la cocina' },
    { statuses: ['listo', 'en_reparto', 'entregado'], label: 'Listo' },
    { statuses: ['en_reparto', 'entregado'], label: 'En camino / para recoger' },
    { statuses: ['entregado'], label: 'Entregado' }
  ];

  function parseItems(order) {
    try { return JSON.parse(order.items || '[]'); } catch (e) { return []; }
  }

  function clearPaymentCountdown_() {
    if (paymentCountdownTimer) { clearInterval(paymentCountdownTimer); paymentCountdownTimer = null; }
  }

  function renderPaymentBanner_(msRemaining) {
    const el = document.getElementById('payment-banner');
    if (!el) return;
    if (msRemaining <= 0) {
      el.innerHTML =
        '<div class="rounded-xl p-3.5 flex items-start gap-2.5 bg-primary text-on-primary mb-3">' +
        '  <svg class="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-alert"/></svg>' +
        '  <p class="font-label-sm text-[13px] font-bold">Se acabó el tiempo — si no llegó tu comprobante, el pedido se cancela en los próximos minutos.</p>' +
        '</div>';
      return;
    }
    const urgent = msRemaining <= 2 * 60 * 1000;
    const m = Math.floor(msRemaining / 60000);
    const s = Math.floor((msRemaining % 60000) / 1000);
    const countdown = m + ':' + String(s).padStart(2, '0');
    el.innerHTML =
      '<div class="rounded-xl p-3.5 flex items-start gap-2.5 mb-3 ' + (urgent ? 'bg-primary text-on-primary' : 'bg-secondary-fixed text-on-secondary-fixed') + '">' +
      '  <svg class="w-5 h-5 shrink-0 mt-0.5' + (urgent ? ' animate-pulse' : '') + '" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-' + (urgent ? 'alert' : 'clock') + '"/></svg>' +
      '  <p class="font-label-sm text-[13px] font-bold">' + (urgent ? 'Quedan' : 'Tienes') + ' <span class="font-headline-sm text-headline-sm">' + countdown + '</span> para enviar tu comprobante de pago — si no llega a tiempo, el pedido se cancela automáticamente.</p>' +
      '</div>';
  }

  function startPaymentCountdown_(deadline) {
    clearPaymentCountdown_();
    renderPaymentBanner_(deadline - Date.now());
    paymentCountdownTimer = setInterval(() => renderPaymentBanner_(deadline - Date.now()), 1000);
  }

  function bindProofUpload_(order) {
    let proofFile = null;
    const dropEl = document.getElementById('rastreo-proof-drop');
    const fileInput = document.getElementById('rastreo-proof-file');
    const previewEl = document.getElementById('rastreo-proof-preview');
    const sendBtn = document.getElementById('rastreo-proof-send');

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
          order_id: order.order_id,
          customer_phone: lastTel,
          proof_base64Data: base64Data,
          proof_mime_type: mimeType
        }, null);
        window.LTA_TOAST.show('Comprobante enviado.');
        clearPaymentCountdown_();
        order.payment_status = 'reportado';
        renderPaymentZone(order);
      } catch (err) {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Enviar comprobante';
        window.LTA_TOAST.show('Error: ' + ((err && err.message) || 'no se pudo enviar'), 'error');
      }
    });
  }

  // Mismo compresor WebP ≤500KB que usa menu-page.js para la captura de pago
  // (toda imagen que sube el sitio sigue esta regla) — duplicado a propósito,
  // cada página del sitio mantiene su propia copia (mismo patrón que ya usa
  // admin-catalogo.js con su límite de 200KB para fotos de catálogo).
  const PROOF_MAX_UPLOAD_BYTES_ = 500 * 1024;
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
          while (dataUrl.length * 0.75 > PROOF_MAX_UPLOAD_BYTES_ && quality > 0.1) {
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
   * Antes esta pantalla era solo lectura — si el cliente cerraba la de
   * "pedido creado" sin subir el comprobante, no tenía forma de volver a
   * hacerlo. Ahora /cuenta/rastreo/ (folio+teléfono, sin login) permite subir
   * el comprobante igual que la pantalla inicial, y avisa con cuenta
   * regresiva mientras el pago sigue pendiente.
   */
  function renderPaymentZone(order) {
    clearPaymentCountdown_();
    const zone = document.getElementById('payment-zone');

    if ((order.status === 'cancelado' || order.status === 'rechazado') && order.reject_reason) {
      zone.classList.remove('hidden');
      zone.classList.add('flex');
      zone.innerHTML =
        '<div class="rounded-2xl p-4 shadow-sm bg-error-container">' +
        '  <p class="font-label-md text-label-md font-bold text-on-error-container mb-1">Tu pedido se canceló</p>' +
        '  <p class="font-body-sm text-body-sm text-on-error-container">' + window.LTA_ESCAPE.html(order.reject_reason) + '</p>' +
        '  <a href="../../menu/" class="inline-block mt-3 px-4 py-2 rounded-lg bg-primary text-on-primary font-label-md text-label-md font-bold">Hacer un nuevo pedido</a>' +
        '</div>';
      return;
    }

    if (order.payment_method !== 'transferencia' || order.payment_status === '' || order.status !== 'pendiente') {
      zone.classList.add('hidden');
      zone.classList.remove('flex');
      zone.innerHTML = '';
      return;
    }

    zone.classList.remove('hidden');
    zone.classList.add('flex');

    if (order.payment_status === 'reportado') {
      zone.innerHTML =
        '<div class="rounded-xl p-3.5 flex items-start gap-2.5 bg-tertiary-fixed text-on-tertiary-fixed">' +
        '  <svg class="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-check"/></svg>' +
        '  <p class="font-label-sm text-[13px] font-bold">Comprobante enviado — el negocio confirma tu pedido en cuanto lo revise.</p>' +
        '</div>';
      return;
    }

    const deadline = new Date(order.created_at).getTime() + PAYMENT_TIMEOUT_MS;
    zone.innerHTML =
      '<div id="payment-banner"></div>' +
      '<div class="bg-surface-container-lowest rounded-2xl p-4 shadow-sm flex flex-col gap-3">' +
      '  <div class="bg-surface-container-low rounded-lg p-3 font-body-sm text-[12.5px] flex flex-col gap-1">' +
      '    <div class="flex justify-between"><span class="text-on-surface-variant">Referencia</span><b>' + window.LTA_ESCAPE.html(order.payment_reference || '') + '</b></div>' +
      '    <div class="flex justify-between"><span class="text-on-surface-variant">Titular</span><b>' + window.LTA_ESCAPE.html(order.bank_account_name || '') + '</b></div>' +
      '    <div class="flex justify-between"><span class="text-on-surface-variant">Banco</span><b>' + window.LTA_ESCAPE.html(order.bank_account_bank || '') + '</b></div>' +
      '    <div class="flex justify-between"><span class="text-on-surface-variant">CLABE/tarjeta</span><b>' + window.LTA_ESCAPE.html(order.bank_account_number || '') + '</b></div>' +
      '  </div>' +
      '  <div id="rastreo-proof-drop" class="border-2 border-dashed border-outline-variant rounded-lg p-3 text-center font-label-sm text-[11.5px] text-on-surface-variant cursor-pointer">📷 Toca para elegir la captura de tu transferencia</div>' +
      '  <input type="file" accept="image/*" id="rastreo-proof-file" class="hidden">' +
      '  <div id="rastreo-proof-preview" class="hidden"></div>' +
      '  <button type="button" id="rastreo-proof-send" disabled class="min-h-[44px] rounded-lg bg-primary text-on-primary font-label-md text-label-md font-bold disabled:opacity-40">Enviar comprobante</button>' +
      '</div>';

    bindProofUpload_(order);
    startPaymentCountdown_(deadline);
  }

  const REFRESH_MS = 20000;
  let refreshTimer = null;
  let lastKnownStatus = null;
  let lastFolio = null;
  let lastTel = null;
  let lastCurrentStepIndex = null;

  // Alinea la línea conectora (track + relleno) con el centro real del
  // primer y último círculo — getBoundingClientRect en vez de matemática
  // fija de píxeles porque el label "En camino / para recoger" puede hacer
  // wrap en pantallas angostas y desalinearía una línea calculada a mano.
  function layoutStepsLine(container, firstCircle, lastCircle, trackEl, fillEl) {
    const containerRect = container.getBoundingClientRect();
    const firstRect = firstCircle.getBoundingClientRect();
    const lastRect = lastCircle.getBoundingClientRect();
    const left = firstRect.left - containerRect.left + firstRect.width / 2;
    const top = firstRect.top - containerRect.top + firstRect.height / 2;
    const totalH = (lastRect.top - containerRect.top + lastRect.height / 2) - top;
    trackEl.style.left = left + 'px';
    trackEl.style.top = top + 'px';
    trackEl.style.height = totalH + 'px';
    fillEl.style.left = left + 'px';
    fillEl.style.top = top + 'px';
    return totalH;
  }

  // Ding suave, una sola vez, cuando el estado cambia solo durante el
  // auto-refresh — no es la alarma del KDS/repartidor, es un aviso pasivo.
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
    [880, 1108].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t + i * 0.09);
      gain.gain.setValueAtTime(0, t + i * 0.09);
      gain.gain.linearRampToValueAtTime(0.22, t + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + i * 0.09);
      osc.stop(t + i * 0.09 + 0.55);
    });
  }

  async function silentRefresh() {
    try {
      const data = await window.LTA_API.callAction('order.trackingRead', { order_id: lastFolio, customer_phone: lastTel });
      if (data.order.status !== lastKnownStatus) {
        playChime();
        renderOrder(data.order);
      }
    } catch (err) {
      // Pedido ya no encontrado / red caída — se reintenta en el próximo ciclo, sin romper la vista actual.
    }
  }

  function renderOrder(order) {
    lastKnownStatus = order.status;
    renderPaymentZone(order);
    if (!refreshTimer && !['entregado', 'cancelado', 'abandonado'].includes(order.status)) {
      refreshTimer = setInterval(silentRefresh, REFRESH_MS);
    }
    if (['entregado', 'cancelado', 'abandonado'].includes(order.status) && refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }

    document.getElementById('lookup-form').classList.add('hidden');
    const el = document.getElementById('tracking-result');
    el.classList.remove('hidden');
    el.classList.add('flex');

    document.getElementById('result-folio').textContent = order.order_id;
    document.getElementById('result-total').textContent = window.LTA_CATALOG.formatPrice(order.total);

    const items = parseItems(order);
    const itemsEl = document.getElementById('result-items');
    itemsEl.innerHTML = items.map((it) =>
      '<div class="flex justify-between font-body-sm text-body-sm text-on-surface-variant"><span>' + it.quantity + 'x ' + it.name + '</span></div>'
    ).join('');

    const isPickup = order.order_type === 'pickup';
    document.getElementById('price-details-subtotal').textContent = window.LTA_CATALOG.formatPrice(order.subtotal);
    document.getElementById('price-details-delivery-label').textContent = isPickup ? 'Recoger en sucursal' : 'Envío';
    document.getElementById('price-details-delivery').textContent = isPickup ? window.LTA_CATALOG.formatPrice(0) : window.LTA_CATALOG.formatPrice(order.delivery_fee);
    document.getElementById('price-details-total').textContent = window.LTA_CATALOG.formatPrice(order.total);

    const stepsEl = document.getElementById('result-steps');
    stepsEl.innerHTML =
      '<div class="rastreo-line-track absolute w-0.5 bg-surface-container-high" id="rastreo-line-track"></div>' +
      '<div class="rastreo-line-fill absolute w-0.5 bg-tertiary" id="rastreo-line-fill" style="height:0px"></div>';

    const doneFlags = STEPS.map((step) => step.statuses.includes(order.status));
    const isTerminal = order.status === 'entregado';
    let currentStepIndex = -1;
    for (let i = doneFlags.length - 1; i >= 0; i--) {
      if (doneFlags[i]) { currentStepIndex = i; break; }
    }

    STEPS.forEach((step, i) => {
      const done = doneFlags[i];
      const isCurrent = i === currentStepIndex && !isTerminal;
      const row = document.createElement('div');
      row.className = 'relative z-10 flex items-center gap-3' + (done ? '' : ' opacity-40');
      row.innerHTML =
        '<div class="step-circle relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 ' +
        (done ? 'bg-tertiary text-on-tertiary' : 'bg-surface-container-high text-on-surface-variant') +
        (isCurrent ? ' rastreo-pulse' : '') + '">' +
        (done ? '<svg class="w-4 h-4" aria-hidden="true"><use href="../../assets/icons/sprite.svg#icon-check"/></svg>' : '') +
        '</div>' +
        '<span class="font-label-md text-label-md ' + (done ? 'text-on-surface font-bold' : 'text-on-surface-variant') + '">' + step.label + '</span>';
      stepsEl.appendChild(row);
    });

    // Doble rAF: el primer frame ubica la línea y deja el relleno en 0,
    // el segundo dispara la transición de height hacia el valor real —
    // en un solo rAF el navegador a veces junta ambos cambios en el mismo
    // frame y la línea aparece ya rellena, sin animar.
    requestAnimationFrame(() => {
      const circles = stepsEl.querySelectorAll('.step-circle');
      const track = document.getElementById('rastreo-line-track');
      const fill = document.getElementById('rastreo-line-fill');
      const totalH = layoutStepsLine(stepsEl, circles[0], circles[circles.length - 1], track, fill);
      const doneCount = doneFlags.filter(Boolean).length;
      const fillH = doneCount > 1 ? (doneCount - 1) / (STEPS.length - 1) * totalH : 0;
      requestAnimationFrame(() => { fill.style.height = fillH + 'px'; });

      if (currentStepIndex !== -1 && lastCurrentStepIndex !== null && currentStepIndex !== lastCurrentStepIndex) {
        const circle = circles[currentStepIndex];
        circle.classList.add('rastreo-bounce');
        circle.addEventListener('animationend', () => circle.classList.remove('rastreo-bounce'), { once: true });
      }
      lastCurrentStepIndex = currentStepIndex;
    });

    const wa = document.getElementById('result-whatsapp');
    wa.href = 'https://wa.me/' + window.SITE_CONFIG.whatsapp + '?text=' + encodeURIComponent('Hola, tengo duda con mi pedido ' + order.order_id);
  }

  function showResultSkeleton() {
    document.getElementById('lookup-form').classList.add('hidden');
    const el = document.getElementById('tracking-result');
    el.classList.remove('hidden');
    el.classList.add('flex');
    document.getElementById('result-folio').innerHTML = '<span class="skeleton rounded-lg inline-block h-7 w-32"></span>';
    document.getElementById('result-total').innerHTML = '<span class="skeleton rounded-lg inline-block h-5 w-16"></span>';
    document.getElementById('result-steps').innerHTML = '<div class="skeleton rounded-xl h-8 mb-2"></div>'.repeat(5);
    document.getElementById('result-items').innerHTML = '<div class="skeleton rounded-lg h-4 mb-2"></div><div class="skeleton rounded-lg h-4"></div>';
  }

  async function lookup(folio, tel) {
    lastFolio = folio;
    lastTel = tel;
    lastCurrentStepIndex = null;
    const errorEl = document.getElementById('lookup-error');
    errorEl.classList.add('hidden');
    showResultSkeleton();
    try {
      const data = await window.LTA_API.callAction('order.trackingRead', { order_id: folio, customer_phone: tel });
      renderOrder(data.order);
    } catch (err) {
      document.getElementById('tracking-result').classList.add('hidden');
      document.getElementById('tracking-result').classList.remove('flex');
      document.getElementById('lookup-form').classList.remove('hidden');
      errorEl.textContent = 'No encontramos ese pedido con ese folio y teléfono. Revisa los datos.';
      errorEl.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(location.search);
    const folio = params.get('folio');
    const tel = params.get('tel');

    document.getElementById('price-details-toggle').addEventListener('click', () => {
      const panel = document.getElementById('price-details');
      const chevron = document.getElementById('price-details-chevron');
      const opening = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !opening);
      panel.classList.toggle('flex', opening);
      chevron.classList.toggle('rotate-180', opening);
    });

    document.getElementById('lookup-form').addEventListener('submit', (e) => {
      e.preventDefault();
      lookup(document.getElementById('input-folio').value.trim(), document.getElementById('input-tel').value.trim());
    });

    if (folio && tel) {
      document.getElementById('input-folio').value = folio;
      document.getElementById('input-tel').value = tel;
      lookup(folio, tel);
    }
  });

  window.addEventListener('beforeunload', () => {
    if (refreshTimer) clearInterval(refreshTimer);
    clearPaymentCountdown_();
  });
})();
