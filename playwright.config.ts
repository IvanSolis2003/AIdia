import { defineConfig, devices } from "@playwright/test";

process.loadEnvFile("e2e/entorno.env");

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: process.env.APP_URL,
    locale: "es-CL",
    timezoneId: "America/Santiago",
    trace: "retain-on-failure",
  },
  webServer: [
    { command: "node e2e/google-falso.mjs", url: "http://localhost:5680/_eventos", reuseExistingServer: !process.env.CI },
    { command: "node scripts/simulador-n8n.mjs", port: 5679, reuseExistingServer: !process.env.CI },
    { command: "npm start -- -p 3100", url: "http://localhost:3100/entrar", timeout: 120_000, reuseExistingServer: !process.env.CI },
  ],
});
