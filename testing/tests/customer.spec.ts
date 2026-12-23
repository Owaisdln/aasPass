
import { test, expect } from "@playwright/test";

const CUSTOMER_URL = "http://127.0.0.1:8081";

test.describe("aasPass Customer App - Smoke Tests", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
    });

    await page.goto(`${CUSTOMER_URL}/sign-in`);
  });

  test("should display the customer sign-in screen", async ({ page }) => {
    await expect(page.getByText("Your neighbourhood, closer")).toBeVisible();
    await expect(page.getByLabel("Mobile number input")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Send OTP button" }),
    ).toBeVisible();
  });

  test("should accept a mobile number", async ({ page }) => {
    const mobileInput = page.getByLabel("Mobile number input");

    await mobileInput.fill("9876543210");

    await expect(mobileInput).toHaveValue("9876543210");
  });

  test("should show and hide the database demo account panel", async ({ page }) => {
    const toggle = page.getByRole("button", {
      name: "Toggle testing mode",
    });

    await expect(page.getByText("Database demo accounts")).toBeVisible();

    await toggle.click();

    await expect(page.getByText("Database demo accounts")).toBeHidden();

    await toggle.click();

    await expect(page.getByText("Database demo accounts")).toBeVisible();
    await expect(page.getByLabel("Test email input")).toBeVisible();
  });

  test("should display the server connection settings link", async ({ page }) => {
    await expect(
      page.getByText("Server connection settings"),
    ).toBeVisible();
  });
});
