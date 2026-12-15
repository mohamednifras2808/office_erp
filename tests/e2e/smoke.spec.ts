import { expect, test } from "@playwright/test";

test("login, navigation, profile-card Settings branding update, and employee creation", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("e2e_admin");
  await page.getByLabel("Password").fill("E2EPass@123");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // Verify Compliance and Billing are NOT in navigation
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(nav).not.toContainText("Compliance");
  await expect(nav).not.toContainText("Billing");
  await expect(nav).not.toContainText("Settings");

  // Open Settings ONLY via bottom profile card
  await page.getByTestId("profile-settings-link").click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // Update workspace identity and verify immediate sidebar & page title update
  await page.getByLabel("Workspace name").fill("Sentinel Guard Operations");
  await page.getByLabel("Operator display name").fill("Chief Commander");
  await page.getByRole("button", { name: "Save workspace identity" }).click();

  await expect(page.getByTestId("sidebar-workspace-name")).toHaveText(
    "Sentinel Guard Operations"
  );
  await expect(page.getByTestId("sidebar-operator-name")).toHaveText("Chief Commander");
  await expect(page).toHaveTitle("Sentinel Guard Operations");

  // Navigate to Employees and create employee with only name, phone, Aadhaar
  await page.getByRole("link", { name: "Employees" }).click();
  await expect(page.getByRole("heading", { name: "Employees" })).toBeVisible();

  await page.getByRole("button", { name: "Add employee" }).click();
  await page.getByLabel("Full name *").fill("Karanveer Singh");
  await page.getByLabel("Phone number *").fill("9876501234");
  await page.getByLabel("Aadhaar (12 digits) *").fill("998877665544");
  await page.getByRole("button", { name: "Create employee" }).click();

  await expect(page.getByText("Karanveer Singh")).toBeVisible();
});
