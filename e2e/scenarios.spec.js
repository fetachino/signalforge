import { expect, test } from "@playwright/test";

test("opens an example, saves a private copy, and deletes it", async ({ page, request }) => {
  const name = `E2E ${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "Scenarios" }).click();
  await expect(page.getByRole("dialog", { name: "Scenario library" })).toBeVisible();
  const example = page.locator(".scenario-card", { hasText: "Queue Saturation" });
  await example.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: "Queue Saturation" })).toBeVisible();

  await page.getByRole("button", { name: "Save scenario" }).click();
  await page.getByRole("textbox", { name: "Scenario name" }).fill(name);
  await page.getByRole("button", { name: "Save copy" }).click();
  await expect(page.locator(".toast")).toContainText("saved as a new copy");
  await expect(page.getByRole("heading", { name })).toBeVisible();

  const apiResponse = await request.get("/api/scenarios?limit=100");
  expect(apiResponse.ok()).toBeTruthy();
  const payload = await apiResponse.json();
  expect(payload.items.some((item) => item.name === name)).toBeTruthy();

  await page.getByRole("button", { name: "Scenarios" }).click();
  await page.getByRole("button", { name: "My scenarios" }).click();
  await page.getByRole("textbox", { name: "Search scenarios" }).fill(name);
  const saved = page.locator(".scenario-card", { hasText: name });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: `Delete ${name}` }).click();
  await saved.getByRole("button", { name: "Yes" }).click();
  await expect(saved).toHaveCount(0);
});
