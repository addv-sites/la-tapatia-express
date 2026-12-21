(function () {
  let idToken = null;
  let map = null;
  let markersLayer = null;
  let lastData = null;

  function fmt(n) { return window.LTA_CATALOG.formatPrice(n); }

  function renderKpis(k) {
    document.getElementById('kpi-orders').textContent = k.total_orders;
    document.getElementById('kpi-delivery').textContent = k.delivery_orders;
    document.getElementById('kpi-pin-rate').textContent = k.delivery_pin_rate + '%';
    document.getElementById('kpi-revenue').textContent = fmt(k.revenue);
    document.getElementById('kpi-avg-ticket').textContent = fmt(k.avg_ticket);
    document.getElementById('kpi-recurring').textContent = k.recurring_client_rate + '%';
  }

  function renderZones(zones) {
    const el = document.getElementById('zones-table');
    el.innerHTML = zones.map((z) =>
      '<div class="flex items-center justify-between p-3 bg-surface-container-low rounded-lg">' +
      '  <span class="font-label-md text-label-md font-bold">' + z.zone + '</span>' +
      '  <span class="font-body-sm text-body-sm text-on-surface-variant">' + z.orders + ' pedidos</span>' +
      '  <span class="font-price-md text-price-md text-primary">' + fmt(z.revenue) + '</span>' +
      '  <span class="font-body-sm text-body-sm text-on-surface-variant">tk. ' + fmt(z.avgTicket) + '</span>' +
      '</div>'
    ).join('');
  }

  function renderTopClients(clients) {
    const el = document.getElementById('top-clients');
    if (!clients.length) {
      el.innerHTML = '<p class="font-body-sm text-body-sm text-on-surface-variant">Sin pedidos en este periodo.</p>';
      return;
    }
    el.innerHTML = clients.map((c, i) =>
      '<div class="flex items-center justify-between gap-2 p-3 bg-surface-container-low rounded-lg">' +
      '  <div class="flex items-center gap-2 min-w-0">' +
      '    <span class="w-6 h-6 shrink-0 rounded-full bg-primary text-on-primary text-[12px] font-bold flex items-center justify-center">' + (i + 1) + '</span>' +
      '    <span class="font-label-md text-label-md truncate">' + window.LTA_ESCAPE.html(c.name) + '</span>' +
      (c.is_guest ? '    <span class="shrink-0 font-label-sm text-label-sm px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">Invitado</span>' : '') +
      '  </div>' +
      '  <span class="shrink-0 font-body-sm text-body-sm text-on-surface-variant">' + c.orders + ' ped.</span>' +
      '  <span class="shrink-0 font-price-md text-price-md text-primary">' + fmt(c.spend) + '</span>' +
      '</div>'
    ).join('');
  }

  function renderTopProducts(products) {
    const el = document.getElementById('top-products');
    if (!products.length) {
      el.innerHTML = '<p class="font-body-sm text-body-sm text-on-surface-variant">Sin ventas en este periodo.</p>';
      return;
    }
    el.innerHTML = products.map((p, i) =>
      '<div class="flex items-center justify-between gap-2 p-3 bg-surface-container-low rounded-lg">' +
      '  <div class="flex items-center gap-2 min-w-0">' +
      '    <span class="w-6 h-6 shrink-0 rounded-full bg-primary text-on-primary text-[12px] font-bold flex items-center justify-center">' + (i + 1) + '</span>' +
      '    <span class="font-label-md text-label-md truncate">' + window.LTA_ESCAPE.html(p.name) + '</span>' +
      '  </div>' +
      '  <span class="shrink-0 font-body-sm text-body-sm text-on-surface-variant">' + p.quantity + ' vendidos</span>' +
      '  <span class="shrink-0 font-price-md text-price-md text-primary">' + fmt(p.revenue) + '</span>' +
      '</div>'
    ).join('');
  }

  function renderHourly(hourly) {
    const el = document.getElementById('hourly-chart');
    const max = Math.max(1, ...hourly);
    el.innerHTML = hourly.map((count, h) =>
      '<div class="flex-1 flex flex-col items-center justify-end gap-1" title="' + h + ':00 — ' + count + ' pedidos">' +
      '  <div class="w-full bg-primary rounded-t" style="height:' + Math.round((count / max) * 100) + 'px"></div>' +
      '  <span class="text-[9px] text-on-surface-variant">' + (h % 3 === 0 ? h : '') + '</span>' +
      '</div>'
    ).join('');
  }

  function renderMap(points) {
    if (!window.L) return;
    if (!map) {
      map = L.map('heatmap').setView([19.7008, -101.1844], 12); // Morelia, centro aproximado de la ciudad
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18
      }).addTo(map);
      // L.heatLayer (plugin leaflet.heat, MIT, gratis) — densidad por zona en
      // vez de un pin por pedido: responde "qué zona pide más" de un vistazo,
      // sin tener que contar puntos a ojo ni que el mapa se vea vacío con 1-2
      // pedidos nada más.
      markersLayer = L.heatLayer([], { radius: 28, blur: 22, maxZoom: 16, gradient: { 0.3: '#d97706', 0.7: '#b91c1c', 1: '#7f1d1d' } }).addTo(map);
    }
    const emptyEl = document.getElementById('heatmap-empty');
    toggleVisible_(emptyEl, points.length === 0);
    // Intensidad pareja por punto: la pregunta es "qué zona pide MÁS seguido"
    // (densidad de pedidos), no "qué zona deja más dinero" — el plugin ya
    // acumula calor solo con que varios pedidos caigan cerca uno de otro.
    markersLayer.setLatLngs(points.map((p) => [p.lat, p.lng, 0.6]));
  }

  function toggleVisible_(el, visible) {
    el.classList.toggle('hidden', !visible);
    el.classList.toggle('flex', visible);
  }

  function exportCsv() {
    if (!lastData) return;
    const lines = ['zone,orders,revenue,avg_ticket'];
    lastData.zones.forEach((z) => lines.push([z.zone, z.orders, z.revenue, z.avgTicket].join(',')));
    lines.push('');
    lines.push('client_name,is_guest,orders,spend');
    lastData.top_clients.forEach((c) => lines.push([JSON.stringify(c.name), c.is_guest ? 'si' : 'no', c.orders, c.spend].join(',')));
    lines.push('');
    lines.push('product_name,quantity,revenue');
    lastData.top_products.forEach((p) => lines.push([JSON.stringify(p.name), p.quantity, p.revenue].join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'analitica-la-tapatia.csv';
    a.click();
  }

  function showSkeleton() {
    ['kpi-orders', 'kpi-delivery', 'kpi-pin-rate', 'kpi-revenue', 'kpi-avg-ticket', 'kpi-recurring'].forEach((id) => {
      document.getElementById(id).innerHTML = '<span class="skeleton rounded-lg inline-block h-6 w-12"></span>';
    });
    document.getElementById('zones-table').innerHTML = '<div class="skeleton rounded-lg h-10 mb-2"></div>'.repeat(3);
    document.getElementById('top-clients').innerHTML = '<div class="skeleton rounded-lg h-10 mb-2"></div>'.repeat(3);
    document.getElementById('top-products').innerHTML = '<div class="skeleton rounded-lg h-10 mb-2"></div>'.repeat(3);
    document.getElementById('hourly-chart').innerHTML = '<div class="skeleton rounded-lg w-full h-full"></div>';
  }

  async function load(range) {
    showSkeleton();
    const data = await window.LTA_API.callAction('analytics.read', { range }, idToken);
    lastData = data;
    renderKpis(data.kpis);
    renderZones(data.zones);
    renderTopClients(data.top_clients);
    renderTopProducts(data.top_products);
    renderHourly(data.hourly_demand);
    renderMap(data.points);
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('export-csv').addEventListener('click', exportCsv);
    document.getElementById('range-select').addEventListener('change', (e) => load(e.target.value));

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Analítica La Tapatía Express',
      subtitle: 'Acceso restringido a personal de ADDV (@addv.mx).',
      onSignedIn: async (token) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('panel-content').classList.remove('hidden');
        document.getElementById('range-select').classList.remove('hidden');
        try {
          await load('30d');
        } catch (err) {
          document.getElementById('panel-content').classList.add('hidden');
          document.getElementById('auth-gate').classList.remove('hidden');
          window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
        }
      }
    });
  });
})();
