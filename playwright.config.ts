import { defineConfig, devices } from '@playwright/test';

// Pruebas de extremo a extremo del panel, SIEMPRE con proveedores simulados (USE_MOCK_PROVIDERS=true).
// RATE_LIMITS_RELAXED=true multiplica los límites de uso (solo vale con el WHMCS simulado):
//   USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true sh tools/serve.sh   (o PORT=3100 …) y luego:
//   BASE_URL=http://localhost:3000 npx playwright test
// Con E2E_START=1 Playwright arranca él mismo el servidor simulado.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: BASE_URL, trace: 'retain-on-failure', locale: 'es-ES' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_START
    ? { command: 'USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true sh tools/serve.sh', url: `${BASE_URL}/`, timeout: 300_000, reuseExistingServer: true }
    : undefined,
});
