import { test, expect } from '@playwright/test';
import { mockAppsScript } from './helpers.js';

/**
 * Mi Cuenta (cuenta/perfil) ahora tiene el mismo buscador+mapa+GPS que el
 * checkout, y guarda address_lat/address_lng en vez de solo texto libre.
 * Ver portal-perfil.js: runAddressSearch, usarMiUbicacionFallback, save().
 */
test.use({ serviceWorkers: 'block' });

function mockProfileAndGeo(page, { profileLatLng = true } = {}) {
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

    if (action === 'client.getProfile') {
      const profile = {
        name: 'Test User', phone: '4430000000', address: 'Av. Test 123',
        address_reference: 'Portón rojo', marketing_opt_in: true, email: 'test@example.com',
        address_lat: profileLatLng ? 19.701 : '', address_lng: profileLatLng ? -101.195 : '',
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { profile } }) });
      return;
    }
    if (action === 'geo.search') {
      const q = String(payload.q || '').toLowerCase();
      const results = q.includes('camelinas')
        ? [{ label: 'Av. Camelinas 1234', lat: 19.701, lng: -101.195, cp: '58270', colonia: 'Chapultepec Norte', precise: true }]
        : [];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { results } }) });
      return;
    }
    if (action === 'client.upsertProfile') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { lastUpsertPayload: payload } }) });
      return;
    }
    await route.fallback();
  });
}

test.describe('Mi Cuenta — dirección con mapa (mobile)', () => {
  test('editar revela el mapa con el pin guardado', async ({ page }) => {
    await mockAppsScript(page);
    await mockProfileAndGeo(page);
    await page.goto('/cuenta/perfil/');
    await expect(page.locator('#profile-content')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#field-address')).toHaveValue('Av. Test 123');

    await page.click('#save-profile'); // "Editar"
    await expect(page.locator('#address-map-wrap')).toBeVisible();
    await expect(page.locator('#address-map-badge-text')).toHaveText('Dirección guardada');
  });

  test('buscar una calle muestra sugerencias enriquecidas y permite guardar lat/lng', async ({ page }) => {
    await mockAppsScript(page);
    await mockProfileAndGeo(page, { profileLatLng: false });

    let upsertPayload = null;
    await page.route('**/macros/s/**', async (route) => {
      const req = route.request();
      if (req.method() === 'POST') {
        const body = req.postDataJSON();
        if (body?.action === 'client.upsertProfile') upsertPayload = body.payload;
      }
      await route.fallback();
    });

    await page.goto('/cuenta/perfil/');
    await expect(page.locator('#profile-content')).toBeVisible({ timeout: 10000 });
    await page.click('#save-profile'); // "Editar"

    await page.fill('#field-address', 'camelinas');
    const box = page.locator('#address-predictions');
    await expect(box).toBeVisible({ timeout: 3000 });
    await expect(box).toContainText('Chapultepec Norte');
    await expect(box).toContainText('Precisión de calle');
    await box.locator('button').first().click();
    await expect(page.locator('#address-map-wrap')).toBeVisible();

    await page.click('#save-profile'); // "Guardar"
    await expect.poll(() => upsertPayload).not.toBeNull();
    expect(Number(upsertPayload.address_lat)).toBeCloseTo(19.701, 2);
    expect(Number(upsertPayload.address_lng)).toBeCloseTo(-101.195, 2);
  });

  test('sin dirección guardada, el mapa invita a escribir (estado idle) y la lupa busca de inmediato', async ({ page }) => {
    await mockAppsScript(page);
    await mockProfileAndGeo(page, { profileLatLng: false });
    await page.goto('/cuenta/perfil/');
    await expect(page.locator('#profile-content')).toBeVisible({ timeout: 10000 });
    await page.click('#save-profile'); // "Editar"

    // El mapa ya es visible aunque no haya pin — invita a escribir, no se queda en blanco.
    await expect(page.locator('#address-map-wrap')).toBeVisible();
    await expect(page.locator('#address-map-idle')).toBeVisible();
    await expect(page.locator('#address-map-idle')).toContainText(/mapa/i);
    await expect(page.locator('#address-map-loading')).toBeHidden();

    const searchBtn = page.locator('#btn-search-address');
    await expect(searchBtn).toBeVisible();
    await expect(searchBtn).toHaveAttribute('aria-label', /buscar/i);
    const box = await searchBtn.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32); // affordance de toque, no 44 estricto por ser secundario dentro del input

    // Escribe sin esperar el debounce y usa la lupa — debe buscar ya, no hasta 500ms después.
    await page.fill('#field-address', 'camelinas');
    await searchBtn.click();
    await expect(page.locator('#address-predictions')).toBeVisible({ timeout: 1200 });
  });

  test('sin resultados aparece el modo guiado con botón de ubicación', async ({ page }) => {
    await mockAppsScript(page);
    await mockProfileAndGeo(page, { profileLatLng: false });
    await page.goto('/cuenta/perfil/');
    await expect(page.locator('#profile-content')).toBeVisible({ timeout: 10000 });
    await page.click('#save-profile'); // "Editar"

    await page.fill('#field-address', 'callequenoexiste123');
    await page.keyboard.press('Enter');

    const empty = page.locator('#address-empty-help');
    await expect(empty).toBeVisible({ timeout: 3000 });
    await expect(empty).toContainText('No encontramos esa calle');
    await expect(page.locator('#btn-geo-fallback')).toBeVisible();
  });
});
