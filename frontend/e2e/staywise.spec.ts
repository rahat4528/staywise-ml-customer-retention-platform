import { test, expect } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";

function writeTempCsv(filename: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "staywise-e2e-"));
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, content, "utf-8");
  return filePath;
}

const VALID_HEADER =
  "customerID,gender,SeniorCitizen,Partner,Dependents,tenure,PhoneService,MultipleLines,InternetService,OnlineSecurity,OnlineBackup,DeviceProtection,TechSupport,StreamingTV,StreamingMovies,Contract,PaperlessBilling,PaymentMethod,MonthlyCharges,TotalCharges";

test.describe("StayWise end-to-end user flows", () => {
  test("sample overview -> upload CSV -> customers -> explain -> export -> screenshots", async ({
    page,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // 1. Overview with sample data ready on first visit
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Customer Retention Overview" })
    ).toBeVisible({ timeout: 25000 });
    await expect(page.getByText("7,043").first()).toBeVisible();
    await expect(page.getByText("Why there is no monthly trend chart")).toBeVisible();

    // Save screenshots for README (desktop only)
    if (testInfo.project.name === "desktop") {
      await page.waitForTimeout(500);
      await page.screenshot({
        path: "../docs/screenshots/overview-light.png",
        fullPage: true,
      });
      // Toggle dark mode and capture
      await page.getByRole("button", { name: /Toggle light or dark/i }).click();
      await page.waitForTimeout(400);
      await page.screenshot({
        path: "../docs/screenshots/overview-dark.png",
        fullPage: true,
      });
      // Toggle back to light
      await page.getByRole("button", { name: /Toggle light or dark/i }).click();
      await page.waitForTimeout(300);
    }

    // 2. Upload CSV without Churn column on /data
    await page.goto("/data");
    await expect(
      page.getByRole("heading", { name: /Data & Batch Scoring/i })
    ).toBeVisible();

    const csvNoChurn = [
      VALID_HEADER,
      "E2E-1,Female,0,Yes,No,0,Yes,No,DSL,Yes,No,No,Yes,No,No,Two year,No,Credit card (automatic),55.00, ",
      "E2E-2,Male,1,No,No,2,Yes,Yes,Fiber optic,No,No,No,No,Yes,Yes,Month-to-month,Yes,Electronic check,99.50,199.00",
    ].join("\n");
    const validPath = writeTempCsv("no-churn.csv", csvNoChurn);

    const fileInput = page.locator("#csv-upload-input");
    await fileInput.setInputFiles(validPath);
    await expect(page.getByText(/Loaded and scored 2 customer/i)).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText("Not provided")).toBeVisible();

    // Confirm Overview hides actual churn when no Churn column
    await page.goto("/");
    await expect(page.getByText(/No Churn column/i)).toBeVisible();
    await expect(page.getByText("Avg predicted risk", { exact: true })).toBeVisible();

    // Reset back to sample data
    await page.goto("/data");
    await page.getByRole("button", { name: /Reset to sample/i }).click();
    await expect(page.getByText("7,043").first()).toBeVisible({ timeout: 10000 });

    // 3. Test error cases on /data (empty, missing column)
    const emptyPath = writeTempCsv("empty.csv", "");
    await fileInput.setInputFiles(emptyPath);
    await expect(page.locator("main").getByRole("alert")).toContainText(/empty/i);

    const missingColPath = writeTempCsv("missing.csv", "customerID,tenure\n1,5\n");
    await fileInput.setInputFiles(missingColPath);
    await expect(page.locator("main").getByRole("alert")).toContainText(/Missing required column/i);

    // 4. Customers page: search, filter, click row to explain, CSV export
    await page.goto("/customers");
    await expect(
      page.getByRole("heading", { name: "Customers" })
    ).toBeVisible();
    await page.getByRole("button", { name: "High" }).click();
    const firstRow = page.locator("tbody tr").first();
    await firstRow.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText(/Top factors driving this score/i)).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole("button", { name: /Close drawer/i }).click();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export scored CSV/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".csv");

    // 5. Predict & Explain + What-If Simulator
    await page.goto("/predict");
    await expect(
      page.getByRole("heading", { name: /Predict & Explain/i })
    ).toBeVisible();
    await expect(page.getByText(/What Is Driving This Prediction/i)).toBeVisible({
      timeout: 15000,
    });

    if (testInfo.project.name === "desktop") {
      await page.screenshot({
        path: "../docs/screenshots/predict.png",
        fullPage: true,
      });
    }

    // Switch to High profile, then simulate switching contract to Two year (What-If)
    await page.getByRole("button", { name: /High profile/i }).click();
    await expect(page.getByText(/High risk/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Score Confidence Range/i).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Similar Past Customers" })).toBeVisible();
    await page.getByRole("button", { name: /Find smallest change/i }).click();
    await expect(page.getByText(/change option|already in the Low risk|No combination/i).first()).toBeVisible({ timeout: 15000 });
    await page.locator("#field-Contract").selectOption("Two year");
    await page.getByRole("button", { name: /Predict & Compare/i }).click();
    await expect(page.getByText(/What-If Comparison/i)).toBeVisible({
      timeout: 10000,
    });

    // 5b. Action Plan page (#1 Budget Optimizer, #4 Risk Groups, #11 Scenario Lab, #3 Campaign Lab)
    await page.goto("/plan");
    await expect(
      page.getByRole("heading", { name: /Retention Action Plan/i })
    ).toBeVisible();
    await expect(page.getByText(/Expected net gain/i).first()).toBeVisible({ timeout: 15000 });
    if (testInfo.project.name === "desktop") {
      await page.screenshot({
        path: "../docs/screenshots/action-plan.png",
        fullPage: true,
      });
    }
    await page.getByRole("tab", { name: /Risk Groups/i }).click();
    await page.getByRole("button", { name: /Build risk groups/i }).click();
    await expect(page.getByText(/Plan to test:/i).first()).toBeVisible({ timeout: 20000 });
    await page.getByRole("tab", { name: /Scenario Lab/i }).click();
    await page.getByRole("button", { name: /Run portfolio simulation/i }).click();
    await expect(page.getByText(/Simulation —/i).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole("tab", { name: /Campaign Lab/i }).click();
    await page.getByRole("button", { name: /Load synthetic demo/i }).click();
    await expect(page.getByText(/Synthetic demo data/i).first()).toBeVisible({ timeout: 10000 });

    // 6. Model page (#6 Churn Timing Curves & #10 Fairness Check)
    await page.goto("/model");
    await expect(
      page.getByRole("heading", { name: /Model Performance/i })
    ).toBeVisible();
    await expect(page.getByText("ROC-AUC", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Threshold Explorer/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Churn Timing Curves/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("heading", { name: /Fairness Check/i })).toBeVisible({ timeout: 15000 });

    if (testInfo.project.name === "desktop") {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: "../docs/screenshots/model.png",
        fullPage: true,
      });
    }

    // Slider check
    await page.locator("#threshold-slider").fill("0.5");

    // Filter out any intentional 400 error console messages from our bad CSV upload tests
    const unexpectedErrors = consoleErrors.filter(
      (e) => !e.includes("400") && !e.includes("Failed to load resource")
    );
    expect(unexpectedErrors).toEqual([]);
  });

  test("handles backend offline state cleanly", async ({ page }) => {
    await page.route("**/health", (route) => route.abort());
    await page.route("**/api/**", (route) => route.abort());
    await page.goto("/");
    await expect(page.getByText(/API server is currently unreachable/i)).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole("button", { name: /Try again/i })).toBeVisible();
  });
});
