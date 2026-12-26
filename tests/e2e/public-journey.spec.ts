import { expect, test } from "@playwright/test";

test("home -> search -> detail -> enquiry", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.getByRole("search", { name: "Find a project" }).getByLabel("Location").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Search properties" }).click();
  await expect(page).toHaveURL(/\/projects\?.*city=/);
  await expect(page.getByRole("status").filter({ hasText: /project/ }).first()).toBeVisible();

  const firstCard = page.locator("article a[href^='/projects/']").first();
  const href = await firstCard.getAttribute("href");
  await firstCard.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const form = page.getByRole("complementary", { name: "Enquire about this project" }).or(page.getByRole("form", { name: /enquire/i })).first();
  await form.getByLabel("Full name").fill("E2E Buyer");
  await form.getByRole("textbox", { name: "Phone" }).fill("9800000099");
  await form.getByRole("button", { name: "Send enquiry" }).click();
  await expect(form.getByText("Consent is required")).toBeVisible();

  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Send enquiry" }).click();
  await expect(page.getByText(/Thank you, E2E/)).toBeVisible();
});

test("unpublished or unknown project slug returns 404", async ({ page }) => {
  const res = await page.goto("/projects/this-project-does-not-exist");
  expect(res?.status()).toBe(404);
});
