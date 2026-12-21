(function () {
  const POLL_MS = 20000;
  let idToken = null;
  let pollTimer = null;
  let incidents = [];
  let showResolved = false;

  function timeAgo(timestamp) {
    const then = new Date(String(timestamp).replace(' ', 'T'));
    if (isNaN(then.getTime())) return '';
    const diffMin = Math.round((Date.now() - then.getTime()) / 60000);
    if (diffMin < 1) return 'justo ahora';
    if (diffMin < 60) return 'hace ' + diffMin + ' min';
    const diffH = Math.round(diffMin / 60);
    if (diffH < 24) return 'hace ' + diffH + ' h';
    return 'hace ' + Math.round(diffH / 24) + ' d';
  }

  function incidentCard(inc) {
    const card = document.createElement('div');
    card.className = 'bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 flex flex-col gap-2.5' +
      (inc.resolved ? ' opacity-70' : '');

    const reporterLabel = inc.reporter_type === 'driver' ? 'repartidor' : 'cliente';
    const who = inc.customer_name ? window.LTA_ESCAPE.html(inc.customer_name) : window.LTA_ESCAPE.html(inc.reporter_email || '');

    card.innerHTML =
      '<div class="flex items-start justify-between gap-2">' +
      '  <span class="font-headline-sm text-headline-sm text-primary">' + window.LTA_ESCAPE.html(inc.order_id) + '</span>' +
      '  <span class="shrink-0 px-2 py-0.5 rounded-full font-label-sm text-[10px] font-bold ' +
           (inc.resolved ? 'bg-surface-container text-on-surface-variant' : 'bg-error text-on-error') + '">' +
           (inc.resolved ? 'RESUELTO' : 'SIN RESOLVER') + '</span>' +
      '</div>' +
      '<p class="font-label-sm text-label-sm text-on-surface-variant -mt-1.5">Reportó: ' + reporterLabel + ' · ' + who + ' · ' + timeAgo(inc.timestamp) + '</p>' +
      '<p class="font-body-md text-body-md text-on-surface">' + window.LTA_ESCAPE.html(inc.reason) + '</p>' +
      (inc.photos && inc.photos.length
        ? '<div class="flex gap-2 flex-wrap">' + inc.photos.map((url) =>
            '<a href="' + url + '" target="_blank" rel="noopener"><img src="' + url + '" alt="Foto del problema" class="w-16 h-16 rounded-lg object-cover border border-outline-variant"></a>'
          ).join('') + '</div>'
        : '') +
      (inc.resolved
        ? '<div class="rounded-lg bg-surface-container px-3 py-2 flex flex-col gap-0.5">' +
          '  <span class="font-label-sm text-[10px] font-bold uppercase tracking-wide text-on-surface-variant">Resolución · ' + window.LTA_ESCAPE.html(inc.resolved_by) + '</span>' +
          '  <span class="font-body-sm text-body-sm text-on-surface">' + window.LTA_ESCAPE.html(inc.resolution) + '</span>' +
          '</div>'
        : '<div class="flex gap-2 pt-1 action-slot"></div>');

    if (!inc.resolved) {
      const actionSlot = card.querySelector('.action-slot');
      if (inc.customer_phone) {
        const msg = 'Hola, somos La Tapatía Express. Vimos tu reporte sobre el pedido ' + inc.order_id + ' y queremos ayudarte a resolverlo.';
        const waBtn = document.createElement('a');
        waBtn.href = 'https://wa.me/' + String(inc.customer_phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg);
        waBtn.target = '_blank';
        waBtn.rel = 'noopener';
        waBtn.className = 'flex-1 py-1.5 px-3 rounded-lg font-label-sm text-label-sm font-bold bg-whatsapp-green text-on-primary text-center';
        waBtn.textContent = 'Responder por WhatsApp';
        actionSlot.appendChild(waBtn);
      }
      const resolveBtn = document.createElement('button');
      resolveBtn.type = 'button';
      resolveBtn.className = 'flex-1 py-1.5 px-3 rounded-lg font-label-sm text-label-sm font-bold bg-surface-container text-on-surface';
      resolveBtn.textContent = 'Marcar resuelto';
      resolveBtn.addEventListener('click', () => openResolvePopover(inc));
      actionSlot.appendChild(resolveBtn);
    }

    return card;
  }

  function openResolvePopover(inc) {
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4';
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    const onEscape = (e) => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', onEscape); } };
    document.addEventListener('keydown', onEscape);

    const panel = document.createElement('div');
    panel.className = 'bg-surface-container-lowest rounded-xl p-5 w-full max-w-sm flex flex-col gap-3 shadow-lg';
    panel.innerHTML =
      '<p class="font-headline-sm text-headline-sm text-on-surface">¿Cómo se resolvió ' + window.LTA_ESCAPE.html(inc.order_id) + '?</p>' +
      '<p class="font-body-sm text-body-sm text-on-surface-variant -mt-2">Esta nota queda guardada en la bitácora — describe lo que realmente se hizo.</p>' +
      '<textarea id="resolve-note" rows="3" class="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30" placeholder="Ej. se le repuso el platillo, se le dio reembolso, etc."></textarea>';

    const actions = document.createElement('div');
    actions.className = 'flex gap-2';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'flex-1 min-h-[44px] rounded-xl font-label-md text-label-md font-bold text-on-surface-variant bg-surface-container';
    cancelBtn.textContent = 'Cancelar';
    cancelBtn.addEventListener('click', () => overlay.remove());
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'flex-1 min-h-[44px] rounded-xl font-label-md text-label-md font-bold bg-primary text-on-primary';
    confirmBtn.textContent = 'Guardar';
    confirmBtn.addEventListener('click', async () => {
      const resolution = panel.querySelector('#resolve-note').value.trim();
      if (!resolution) { window.LTA_TOAST.show('Describe cómo se resolvió.', 'error'); return; }
      confirmBtn.disabled = true;
      try {
        await window.LTA_API.callAction('incident.resolve', { order_id: inc.order_id, timestamp: inc.timestamp, resolution }, idToken);
        window.LTA_TOAST.show(inc.order_id + ' marcado como resuelto.');
        overlay.remove();
        loadIncidents();
      } catch (err) {
        window.LTA_TOAST.show('Error: ' + err.message, 'error');
        confirmBtn.disabled = false;
      }
    });
    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    panel.appendChild(actions);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
  }

  function render() {
    const list = document.getElementById('incident-list');
    const visible = incidents.filter((i) => showResolved || !i.resolved);
    list.innerHTML = '';
    visible.forEach((inc) => list.appendChild(incidentCard(inc)));
    document.getElementById('empty-state').classList.toggle('hidden', visible.length > 0);
  }

  async function loadIncidents() {
    const data = await window.LTA_API.callAction('incident.list', {}, idToken);
    incidents = data.incidents || [];
    render();
  }

  function pollLoadIncidents() {
    loadIncidents().catch((err) => {
      window.LTA_TOAST.show('No se pudo actualizar: ' + err.message, 'error');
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

    document.getElementById('show-resolved').addEventListener('change', (e) => {
      showResolved = e.target.checked;
      render();
    });

    window.LTA_AUTH_GATE.renderGate(document.getElementById('auth-gate'), {
      title: 'Incidencias',
      subtitle: 'Acceso solo para staff autorizado de La Tapatía Express.',
      onSignedIn: async (token) => {
        idToken = token;
        document.getElementById('auth-gate').classList.add('hidden');
        document.getElementById('admin-content').classList.remove('hidden');
        document.getElementById('incident-list').innerHTML = '<div class="skeleton rounded-2xl h-28 mb-2"></div>'.repeat(2);
        try {
          await loadIncidents();
          pollTimer = setInterval(pollLoadIncidents, POLL_MS);
        } catch (err) {
          document.getElementById('admin-content').classList.add('hidden');
          document.getElementById('auth-gate').classList.remove('hidden');
          window.LTA_AUTH_GATE.showUnauthorized(document.getElementById('auth-gate'), err.message);
        }
      }
    });
  });
})();
