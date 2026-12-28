import { defineConfig } from '@playwright/test';

const CI = !!process.env.CI;

/**
 * Necesita una base migrada y con los datos semilla, y los dos proyectos
 * compilados. El recorrido modifica datos: usa siempre una base desechable.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  forbidOnly: CI,
  workers: 2,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    viewport: { width: 1280, height: 900 },
    locale: 'es-DO',
    timezoneId: 'America/Santo_Domingo',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node dist/main',
      cwd: '../backend',
      url: 'http://localhost:3001/api/v1/careers',
      reuseExistingServer: !CI,
    },
    { command: 'npm start', url: 'http://localhost:3000/login', reuseExistingServer: !CI },
  ],
});
