(function () {
  document.addEventListener('DOMContentLoaded', () => {
    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Ganancias',
      subtitle: 'Acceso solo para repartidores autorizados.',
      onSignedIn: async (token) => {
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('content').classList.remove('hidden');
        document.getElementById('total-earned').innerHTML = '<span class="skeleton rounded-lg inline-block h-9 w-28"></span>';
        document.getElementById('count-deliveries').innerHTML = '<span class="skeleton rounded-lg inline-block h-6 w-8"></span>';
        document.getElementById('commission-each').innerHTML = '<span class="skeleton rounded-lg inline-block h-6 w-14"></span>';
        try {
          const deliveries = await window.LTA_API.callAction('driver.myDeliveries', {}, token);
          const orders = deliveries.orders || [];
          const count = orders.length;
          // Ganancia por entrega = driver_payout, el costo de envío ya
          // calculado por el tarifario de km al crear ese pedido — no una
          // comisión fija. En pedidos de cortesía (promo) conserva el costo
          // real aunque el cliente haya pagado $0 de envío.
          const total = orders.reduce((sum, o) => sum + Number(o.driver_payout || 0), 0);
          const avg = count ? total / count : 0;
          document.getElementById('count-deliveries').textContent = count;
          document.getElementById('commission-each').textContent = window.LTA_CATALOG.formatPrice(avg);
          document.getElementById('total-earned').textContent = window.LTA_CATALOG.formatPrice(total);
        } catch (err) {
          window.LTA_TOAST.show('Error: ' + err.message, 'error');
        }
      }
    });
  });
})();
