
import { test, expect } from "@playwright/test";

const API_URL = "http://127.0.0.1:3000";

test.describe("aasPass Backend API - Smoke Tests", () => {
  test("GET / should return a successful health response", async ({
    request,
  }) => {
    const response = await request.get(`${API_URL}/`);

    expect(response.status()).toBe(200);

    const body = await response.json();

    expect(body.success).toBe(true);
    expect(body.message).toContain("aasPass Backend is running successfully");
  });

  test("GET /stores/browse should return a list of stores", async ({
    request,
  }) => {
    const response = await request.get(`${API_URL}/stores/browse`);

    expect(response.status()).toBe(200);

    const body = await response.json();

    expect(Array.isArray(body)).toBe(true);
  });
});
