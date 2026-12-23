
import { test, expect } from "@playwright/test";

const VENDOR_URL = "http://127.0.0.1:8082";

test.describe("aasPass Vendor App - Smoke Tests", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
    });

    await page.goto(VENDOR_URL);
  });

  test("should display the vendor sign-in screen", async ({ page }) => {
    await expect(page.getByText("Welcome back")).toBeVisible();
    await expect(page.getByPlaceholder("you@yourstore.in")).toBeVisible();
    await expect(page.getByPlaceholder("Your password")).toBeVisible();
    await expect(page.getByText("Connection settings")).toBeVisible();
  });

  test("should accept email and password input", async ({ page }) => {
    const email = page.getByPlaceholder("you@yourstore.in");
    const password = page.getByPlaceholder("Your password");

    await email.fill("test@aaspass.test");
    await password.fill("test-password");

    await expect(email).toHaveValue("test@aaspass.test");
    await expect(password).toHaveValue("test-password");
  });

  test("should validate invalid credentials without attempting login", async ({ page }) => {
    await page.getByPlaceholder("you@yourstore.in").fill("invalid-email");
    await page.getByPlaceholder("Your password").fill("123");

    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(
      page.getByText(
        "Enter a valid email and a password with at least 6 characters.",
      ),
    ).toBeVisible();
  });
});
