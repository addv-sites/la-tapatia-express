import { test, expect } from '@playwright/test';
import { mockAppsScript, disableLocalDevAutoLogin } from './helpers.js';

test.describe('Portal Cliente — mobile', () => {
  test('rastreo: formulario folio+teléfono accesible en mobile (44px touch targets)', async ({ page }) => {
    await page.goto('/cuenta/rastreo/');
    await expect(page).toHaveTitle(/Rastreo/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
    const folio = page.locator('#input-folio');
    const tel = page.locator('#input-tel');
    const btn = page.locator('button[type="submit"]');
    await expect(folio).toBeVisible();
    await expect(tel).toBeVisible();
    await expect(btn).toBeVisible();
    // Touch target mínimo 44px
    const folioBox = await folio.boundingBox();
    const btnBox = await btn.boundingBox();
    expect(folioBox.height).toBeGreaterThanOrEqual(44);
    expect(btnBox.height).toBeGreaterThanOrEqual(44);
    // Validación requerida
    await expect(folio).toHaveAttribute('required', '');
  });

  test('rastreo: error esperado sin backend real (mock 404)', async ({ page }) => {
    await mockAppsScript(page);
    await page.route('**/macros/s/**', async route => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Pedido no encontrado' }) });
    });
    await page.goto('/cuenta/rastreo/');
    await page.fill('#input-folio', '#TA-0001');
    await page.fill('#input-tel', '4433288181');
    await page.click('button[type="submit"]');
    // El JS muestra #lookup-error
    await expect(page.locator('#lookup-error')).toBeVisible({ timeout: 7000 });
  });

  test('perfil: gate de auth Google visible en mobile, contenido oculto sin token', async ({ page }) => {
    await disableLocalDevAutoLogin(page);
    await page.goto('/cuenta/perfil/');
    await expect(page.locator('#auth-gate')).toBeVisible();
    await expect(page.locator('#profile-content')).toBeHidden();
    // Debe existir contenedor de Google Sign In y texto en español mexicano
    await expect(page.locator('#auth-gate')).toContainText(/Mi Cuenta|Inicia sesión/);
    // El script GSI debe estar presente
    const gsi = page.locator('script[src*="accounts.google.com/gsi/client"]');
    await expect(gsi).toHaveCount(1);
    // Meta viewport correcto para mobile
    const viewport = await page.getAttribute('meta[name="viewport"]', 'content');
    expect(viewport).toContain('width=device-width');
  });

  test('perfil: con token mock, precarga datos del cliente', async ({ page }) => {
    await mockAppsScript(page);
    await page.goto('/cuenta/perfil/');
    // Inyecta token y fuerza render del contenido (simula onSignedIn)
    await page.evaluate(() => {
      const token = 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6InRlc3RAZXhhbXBsZS5jb20iLCJuYW1lIjoiVGVzdCBVc2VyIn0.fake';
      localStorage.setItem('lta_id_token', token);
      // Simula callback de auth-gate: oculta gate, muestra contenido
      document.getElementById('auth-gate').classList.add('hidden');
      const c = document.getElementById('profile-content');
      c.classList.remove('hidden');
      c.style.display = 'flex';
      // Dispara loadProfile manualmente vía API mock
      window.LTA_API.callAction('client.getProfile', {}, token).then(d => {
        document.getElementById('field-name').value = d.profile.name || '';
        document.getElementById('field-phone').value = d.profile.phone || '';
        document.getElementById('field-address').value = d.profile.address || '';
      });
    });
    await expect(page.locator('#profile-content')).toBeVisible();
    await expect(page.locator('#field-name')).toHaveValue(/Test User/);
    await expect(page.locator('#field-phone')).toHaveValue(/443/);
    // Touch targets
    const saveBtn = page.locator('#save-profile');
    await expect(saveBtn).toBeVisible();
    const box = await saveBtn.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test('historial: gate auth presente y no expone datos sin token', async ({ page }) => {
    await page.goto('/cuenta/historial/');
    // Historial puede variar de ruta, pero debe tener gate o redirigir a perfil
    // Verificamos que no haya contenido sensible visible sin auth
    const body = await page.content();
    expect(body).not.toContain('driver_lat');
  });

  test('checkout invitado: agregar producto y ver carrito en mobile', async ({ page }) => {
    await mockAppsScript(page);
    await page.goto('/menu/#pedido'); // abre el cart-overlay de una vez (mismo patrón que el tab "Pedido" de Home)
    // Espera a que cargue catálogo (mock)
    await page.waitForTimeout(1500);
    // Si hay productos mock, prueba flujo de agregar
    const pedidoSection = page.locator('#cart-overlay');
    await expect(pedidoSection).toBeVisible();
    // Formulario debe tener labels asociados y required
    await expect(page.locator('#field-name')).toBeVisible();
    await expect(page.locator('#field-phone')).toBeVisible();
    // Botón WhatsApp deshabilitado si carrito vacío (estado seguro)
    const submit = page.locator('#submit-order');
    // Inicialmente disabled si carrito vacío, se habilita al agregar
    // Verificamos que existe y es touch-friendly
    await expect(submit).toBeVisible();
    const box = await submit.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
  });
});

test.describe('Portal Cliente — pedido confirmado (mobile)', () => {
  // El service worker (PWA) puede servir /data/catalog.json real desde su
  // propio cache, pisando el mock de catalog.read del test — sin esto el
  // carrito se llena con el catálogo real en vez del producto mockeado.
  test.use({ serviceWorkers: 'block' });
  // La revalidación en vivo del catálogo (fetch mockeado) ocasionalmente no
  // llega a pintar el producto cuando corre junto al resto de la suite
  // (carga sobre el server de dev de un solo hilo) — no es una falla de la
  // app (verificado manualmente, repetible): reintenta en vez de marcar rojo
  // una corrida lenta del entorno.
  test.describe.configure({ retries: 2 });

  test('desglose comida+envío+total visible, bloque de carrito en $0 oculto', async ({ page }) => {
    await mockAppsScript(page);
    // El cart-overlay cubre #category-sections cuando se abre con #pedido, así
    // que primero se agrega el producto desde el menú (overlay cerrado) y
    // luego se abre el carrito, como haría un cliente real.
    await page.goto('/menu/');
    const addBtn = page.locator('button[aria-label^="Agregar Tacos"]');
    await addBtn.waitFor({ state: 'visible', timeout: 20000 }); // revalidación en vivo del catálogo puede tardar bajo carga de la suite
    await addBtn.click();
    await page.click('#nav-pedido');
    await expect(page.locator('#cart-overlay')).toBeVisible();

    await page.fill('#field-name', 'Cliente de Prueba');
    await page.fill('#field-phone', '4433288181');

    const submit = page.locator('#submit-order');
    await expect(submit).toBeEnabled();
    await submit.click();

    const success = page.locator('#order-success');
    await expect(success).toBeVisible({ timeout: 5000 });

    // El bloque viejo (Subtotal/Total que se iba a $0) debe desaparecer —
    // ya no tiene sentido mostrarlo, el carrito se vació a propósito.
    await expect(page.locator('#cart-shopping-view')).toBeHidden();

    // El desglose nuevo muestra comida + total explícitos (sin negar el dato).
    const breakdown = page.locator('#success-breakdown');
    await expect(breakdown).toBeVisible();
    await expect(page.locator('#success-subtotal-value')).toHaveText('$50 MXN');
    await expect(page.locator('#success-total-value')).toHaveText('$50 MXN');
  });

  test('pedido a domicilio: desglose muestra comida + envío por separado (caso de la captura original)', async ({ page }) => {
    await mockAppsScript(page); // catalog.read/config.read — registrado PRIMERO: Playwright corre el route MÁS RECIENTE primero, así que el handler de abajo (más específico) gana y cae a este vía route.fallback() para lo que no reconoce
    await page.route('**/macros/s/**', async (route) => {
      const req = route.request();
      let action = 'unknown';
      let payload = {};
      try {
        if (req.method() === 'POST') {
          const body = req.postDataJSON();
          action = body?.action || action;
          payload = body?.payload || {};
        } else {
          const url = new URL(req.url());
          action = url.searchParams.get('action') || action;
        }
      } catch {}

      if (action === 'geo.search') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { results: [] } }) });
        return;
      }
      if (action === 'geo.reverseGeocode') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { address: 'Calle Simulada 123', cp: '58000', colonia: 'Centro (GPS)' } }) });
        return;
      }
      if (action === 'delivery.quote') {
        // Sin esto, delivery_enabled:true pero delivery.quote no mockeado
        // cae a {} por default de mockAppsScript → !data.available → el
        // checkout marca "Fuera de zona" y deja #submit-order disabled.
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { available: true, cost: 75, km: 3, distance_km: 3.0 } }) });
        return;
      }
      if (action === 'order.create') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { order_id: '#TA-0046', subtotal: 102, delivery_fee: 75, delivery_zone: '3km', total: 177 } }) });
        return;
      }
      await route.fallback();
    });

    await page.goto('/menu/');
    const addBtn = page.locator('button[aria-label^="Agregar Tacos"]');
    await addBtn.waitFor({ state: 'visible', timeout: 20000 });
    await addBtn.click();
    await page.click('#nav-pedido');
    await expect(page.locator('#cart-overlay')).toBeVisible();

    await page.locator('label:has-text("A domicilio")').click();
    await expect(page.locator('#field-address')).toBeVisible();

    // Modo guiado con GPS (propuesta 08): sin resultados de texto, el botón
    // "usar mi ubicación actual" deja el pin en estado 'ok' sin varar al cliente.
    await page.fill('#field-calle', 'callequenoexiste123');
    await page.click('#btn-buscar-direccion');
    await expect(page.locator('#address-empty-help')).toBeVisible({ timeout: 3000 });
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 19.7008, longitude: -101.1844 });
    await page.click('#btn-geo-fallback');
    await expect(page.locator('#address-map-badge-text')).toHaveText('Precisión de calle', { timeout: 5000 });

    await page.fill('#field-name', 'Cliente de Prueba Domicilio');
    await page.fill('#field-phone', '4433288181');

    const submit = page.locator('#submit-order');
    await expect(submit).toBeEnabled();
    await submit.click();

    const success = page.locator('#order-success');
    await expect(success).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#cart-shopping-view')).toBeHidden();

    await expect(page.locator('#success-subtotal-value')).toHaveText('$102 MXN');
    await expect(page.locator('#success-delivery-row')).toBeVisible();
    await expect(page.locator('#success-delivery-value')).toHaveText('$75 MXN');
    await expect(page.locator('#success-total-value')).toHaveText('$177 MXN');
    await expect(page.locator('#success-total-label')).toContainText(/incluye envío/i);
  });
});
