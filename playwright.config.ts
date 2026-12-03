import { defineConfig, devices } from '@playwright/test';

// Por padrão testa o build de produção (npm run build) na porta 3100. Use E2E_URL para apontar a outro servidor local.
const url = process.env.E2E_URL ?? 'http://localhost:3100';

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  workers: 3,
  reporter: [['list']],
  use: { baseURL: url, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'] }, testIgnore: /celular/ },
    { name: 'celular', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 812 } }, testMatch: /celular/ },
  ],
  webServer: process.env.E2E_URL ? undefined : { command: 'npx next start apps/web -p 3100', url, reuseExistingServer: true, timeout: 60_000 },
});
