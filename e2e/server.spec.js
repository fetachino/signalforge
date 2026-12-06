import { expect, test } from "@playwright/test";

test("runs a simulation over WebSockets on the API server", async ({ page }) => {
  await page.goto("/");
  const serverMode = page.getByRole("button", { name: "Server", exact: true });
  await expect(serverMode).toBeEnabled();
  await serverMode.click();
  await expect(serverMode).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Simulation speed").selectOption("8");
  await page.getByRole("button", { name: "Run simulation" }).first().click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator(".kpi-grid")).toContainText("req/s");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.locator(".run-summary")).toBeVisible();
  await expect(page.locator(".run-summary")).toContainText("Stopped");
});

test("computes a baseline-versus-resilient comparison through the API", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Resilience comparison" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Run comparison" }).first().click();
  await expect(dialog).toContainText("Baseline (no resilience)", { timeout: 30_000 });
  await expect(dialog).toContainText("Resilient preset (all strategies)");
  await expect(dialog).toContainText("Computed in the API server");
});
