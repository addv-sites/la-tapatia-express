import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:8420',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'es-MX',
  },
  projects: [
    {
      name: 'mobile-chrome',
      use: {
        ...devices['Pixel 7'],
        // Asegura mobile viewport aunque device ya lo trae
        viewport: { width: 412, height: 915 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    // 8080 choca con un servicio del sistema en algunas máquinas de dev
    // (ej. AgentService en Windows) que acepta la conexión pero nunca
    // responde — http.server no logra bindear y el webServer de Playwright
    // falla. 8420 es menos probable que esté ocupado.
    command: 'python -m http.server 8420 --directory .',
    url: 'http://localhost:8420',
    reuseExistingServer: true,
    timeout: 15000,
  },
});
