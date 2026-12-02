import { test, expect } from '@playwright/test';
import { mockAppsScript } from './helpers.js';

// El service worker (PWA) toma control del fetch poco después de cargar y
// las requests posteriores ya no pasan por page.route — sin esto, geo.search
// y geo.reverseGeocode terminan pegándole al backend real a mitad de la prueba.
test.use({ serviceWorkers: 'block' });

/**
 * Cubre las propuestas 07 (sugerencias con colonia + precisión) y 08 (modo
 * guiado con GPS cuando no hay resultados) del flujo de dirección en el
 * checkout público — ver menu-page.js: renderPredictionRow, buscarDireccion,
 * usarMiUbicacionFallback.
 */
function mockGeoSearch(page, { foundFor, results } = {}) {
  return page.route('**/macros/s/**', async (route) => {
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
        url.searchParams.forEach((v, k) => { payload[k] = v; });
      }
    } catch {}

    if (action === 'geo.search') {
      const q = String(payload.q || '');
      const match = foundFor && q.toLowerCase().includes(foundFor.toLowerCase());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { results: match ? results : [] } }),
      });
      return;
    }
    if (action === 'geo.reverseGeocode') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { address: 'Calle Simulada 123', cp: '58000', colonia: 'Centro (GPS)' } }),
      });
      return;
    }
    await route.fallback();
  });
}

async function openDeliveryAddressForm(page) {
  await page.goto('/menu/#pedido'); // abre el cart-overlay de una vez (mismo patrón que el tab "Pedido" de Home)
  await page.waitForTimeout(1500); // catálogo + config mock resuelven y revelan "A domicilio"
  await page.locator('label:has-text("A domicilio")').click();
  await expect(page.locator('#field-address')).toBeVisible();
}

test.describe('Checkout — captura de dirección (mobile)', () => {
  test('al elegir "a domicilio" el mapa invita a escribir (estado idle) y la lupa busca de inmediato', async ({ page }) => {
    await mockAppsScript(page);
    await mockGeoSearch(page, {
      foundFor: 'camelinas',
      results: [{ label: 'Av. Camelinas 1234', lat: 19.701, lng: -101.195, cp: '58270', colonia: 'Chapultepec Norte', precise: true }],
    });
    await openDeliveryAddressForm(page);

    await expect(page.locator('#address-map-wrap')).toBeVisible();
    await expect(page.locator('#address-map-idle')).toBeVisible();
    await expect(page.locator('#address-map-idle')).toContainText(/mapa/i);
    await expect(page.locator('#address-map-loading')).toBeHidden();

    const searchBtn = page.locator('#btn-search-calle');
    await expect(searchBtn).toBeVisible();
    await expect(searchBtn).toHaveAttribute('aria-label', /buscar/i);

    await page.fill('#field-calle', 'camelinas');
    await searchBtn.click();
    await expect(page.locator('#address-predictions')).toBeVisible({ timeout: 1200 });
  });

  test('propuesta 07: las sugerencias muestran colonia y precisión', async ({ page }) => {
    await mockAppsScript(page);
    await mockGeoSearch(page, {
      foundFor: 'camelinas',
      results: [
        { label: 'Av. Camelinas 1234', lat: 19.701, lng: -101.195, cp: '58270', colonia: 'Chapultepec Norte', precise: true },
        { label: 'Camelinas 123', lat: 19.69, lng: -101.18, cp: '58080', colonia: 'Félix Ireta', precise: false },
      ],
    });
    await openDeliveryAddressForm(page);

    await page.fill('#field-calle', 'camelinas');
    const box = page.locator('#address-predictions');
    await expect(box).toBeVisible({ timeout: 3000 });
    await expect(box).toContainText('Chapultepec Norte');
    await expect(box).toContainText('Precisión de calle');
    await expect(box).toContainText('Zona aproximada');

    await box.locator('button').first().click();
    await expect(page.locator('#address-map-wrap')).toBeVisible();
    await expect(page.locator('#address-map-badge-text')).toHaveText('Precisión de calle');
    await expect(page.locator('#address-empty-help')).toBeHidden();
  });

  test('propuesta 08: sin resultados aparece el modo guiado con botón de ubicación', async ({ page }) => {
    await mockAppsScript(page);
    await mockGeoSearch(page, { foundFor: '__nunca__', results: [] });
    await openDeliveryAddressForm(page);

    await page.fill('#field-calle', 'callequenoexiste123');
    await page.click('#btn-buscar-direccion');

    const empty = page.locator('#address-empty-help');
    await expect(empty).toBeVisible({ timeout: 3000 });
    await expect(empty).toContainText('No encontramos esa calle');
    const geoBtn = page.locator('#btn-geo-fallback');
    await expect(geoBtn).toBeVisible();
    const geoBox = await geoBtn.boundingBox();
    expect(geoBox.height).toBeGreaterThanOrEqual(44); // touch target

    // "Usar mi ubicación actual" saca de la guía sin dejar al cliente varado
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 19.7008, longitude: -101.1844 });
    await geoBtn.click();

    await expect(empty).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#field-calle')).toHaveValue('Calle Simulada 123');
    await expect(page.locator('#address-map-badge-text')).toHaveText('Precisión de calle');
  });
});
