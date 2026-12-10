/**
 * Banner de home: avisa cuando el cliente ya tiene un crédito de envío
 * gratis disponible (tarjeta de sellos) — el recordatorio vive donde
 * decide pedir, no solo en "Mi cuenta". Se descarta por 24h, no para siempre.
 */
(function () {
  const DISMISS_KEY = 'lta_promo_banner_dismissed_until';

  async function init() {
    const token = localStorage.getItem('lta_id_token');
    const banner = document.getElementById('promo-free-banner');
    if (!token || !banner) return;

    const dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || 0);
    if (Date.now() < dismissedUntil) return;

    try {
      const data = await window.LTA_API.callAction('client.getProfile', {}, token);
      const credits = Number((data.profile || {}).promo_free_delivery_credits || 0);
      if (credits <= 0) return;
      banner.classList.remove('hidden');
      const dismissBtn = document.getElementById('promo-free-banner-dismiss');
      if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
          banner.classList.add('hidden');
          localStorage.setItem(DISMISS_KEY, String(Date.now() + 24 * 60 * 60 * 1000));
        });
      }
    } catch (err) { /* sin sesión válida todavía — no se muestra nada */ }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
