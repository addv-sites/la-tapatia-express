(function () {
  function ensureToast_() {
    let el = document.getElementById('lta-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lta-toast';
      el.className = 'fixed bottom-6 right-6 z-[100] transform translate-y-20 opacity-0 transition-all duration-300 pointer-events-none px-5 py-3.5 rounded-xl shadow-2xl font-label-md text-label-md text-inverse-on-surface bg-inverse-surface flex items-center gap-2.5';
      el.innerHTML =
        '<span class="toast-spinner hidden w-[18px] h-[18px] rounded-full border-2 border-inverse-on-surface/30 border-t-inverse-on-surface animate-spin shrink-0"></span>' +
        '<svg class="toast-check hidden w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>' +
        '<span class="toast-text"></span>';
      document.body.appendChild(el);
    }
    return el;
  }

  // Toast persistente con spinner — para operaciones donde el usuario espera
  // una respuesta del servidor (ej. guardar un precio) y antes no había ningún
  // indicio de que algo estaba pasando hasta que el toast final aparecía solo.
  function showLoading(message) {
    const el = ensureToast_();
    clearTimeout(el._timer);
    el.dataset.loading = '1';
    el.classList.remove('bg-error');
    el.classList.add('bg-inverse-surface');
    el.querySelector('.toast-spinner').classList.remove('hidden');
    el.querySelector('.toast-check').classList.add('hidden');
    el.querySelector('.toast-text').textContent = message;
    el.classList.remove('translate-y-20', 'opacity-0', 'pointer-events-none');
  }

  function show(message, variant) {
    const el = ensureToast_();
    // El check solo aparece si este toast venía de showLoading() — un toast
    // normal (sin spinner previo) se ve exactamente igual que siempre.
    const cameFromLoading = el.dataset.loading === '1';
    el.dataset.loading = '';
    el.querySelector('.toast-spinner').classList.add('hidden');
    el.querySelector('.toast-check').classList.toggle('hidden', !(cameFromLoading && variant !== 'error'));
    el.querySelector('.toast-text').textContent = message;
    el.classList.toggle('bg-error', variant === 'error');
    el.classList.toggle('bg-inverse-surface', variant !== 'error');
    el.classList.remove('translate-y-20', 'opacity-0', 'pointer-events-none');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.add('translate-y-20', 'opacity-0', 'pointer-events-none');
    }, 3200);
  }
  window.LTA_TOAST = { show, showLoading };
})();
