import { expect, test } from "@playwright/test";

test.describe("local simulation editor", () => {
  test("adds a component and runs a scenario to completion", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Three-Service Baseline" })).toBeVisible();
    await expect(page.getByText("Structural checks pass.")).toBeVisible();

    const before = await page.locator(".component-node").count();
    await page.getByRole("button", { name: "Add Cache" }).click();
    await expect(page.locator(".component-node")).toHaveCount(before + 1);

    await page.getByLabel("Simulation speed").selectOption("8");
    await page.getByRole("button", { name: "Run simulation" }).first().click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(page.locator(".run-summary")).toBeVisible({ timeout: 25_000 });
    await expect(page.locator(".run-summary")).toContainText("Completed");
    await expect(page.getByRole("button", { name: "Run again" })).toBeVisible();
    await expect(page.locator(".kpi-grid")).toContainText("req/s");
    expect(errors).toEqual([]);
  });

  test("pauses, steps one fixed tick, resumes and stops with a summary", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Simulation speed").selectOption("4");
    await page.getByRole("button", { name: "Run simulation" }).first().click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    const clockBefore = await page.locator(".dock-clock").innerText();
    await page.getByRole("button", { name: "Step" }).click();
    await expect(page.locator(".dock-clock")).not.toHaveText(clockBefore);
    await page.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.locator(".run-summary")).toBeVisible();
    await expect(page.locator(".run-summary")).toContainText("Stopped");
  });
});
