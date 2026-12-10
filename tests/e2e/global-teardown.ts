import { runScript } from "./support";

export default async function globalTeardown() {
  if (process.env.E2E_KEEP === "1") return; // keep fixtures for debugging
  runScript("scripts/e2e-setup.ts", ["cleanup"]);
}
