# StayWise Upgrade Progress (12 Standout Features)

Repo: `https://github.com/rahat4528/staywise-ml-customer-retention-platform`
Build Order: `5, 7, 8, 2, 1, 3, 4, 6, 9, 10, 11, 12`

## Phase 1: Audit
- [x] Existing base verified: Logistic Regression Pipeline, SHAP LinearExplainer (`max_abs_error: 1.33e-15`), Overview, Data, Customers, Predict & Explain + What-If, Model Evaluation, Risk bands (Low/Medium/High), CSV batch scoring & formula-injection-safe export.
- [x] Installed `lifelines 0.30.3` and `fairlearn 0.16.0`; pinned all versions in `backend/requirements.txt`.

## Phase 2: Features (All 12 Built & Verified)
- [x] **#5 Similar-Customer Evidence** (`sklearn.neighbors.NearestNeighbors` on training data; excludes self)
- [x] **#7 Score Confidence Range** (100 bootstrap Logistic Regression models; 5th–95th percentile range + borderline flag)
- [x] **#8 Unfamiliar Customer Warning** (training-data distance limits p95=2.489 / p99=2.640, unknown categories, numeric tail bounds)
- [x] **#2 Smallest-Change Finder** (1, 2, then 3 valid changes; immutable demographics/history protected; editable price rules)
- [x] **#1 Retention Budget Optimizer** (`net gain = risk × success_rate × monthly_charge × months_kept − offer_cost`; editable assumptions; budget cap; CSV export)
- [x] **#3 Campaign Test Lab** (risk-stratified randomized split; CSV export/upload; Fisher exact p-value, 95% CI, small-sample warning; labeled synthetic demo)
- [x] **#4 Reason-Based Risk Groups** (K-Means on grouped SHAP values; k=2..6 by silhouette score; named action plans)
- [x] **#6 Churn Timing Curves** (`lifelines` Kaplan-Meier by contract and payment method; snapshot limitation notice)
- [x] **#9 Data Drift Monitor** (PSI vs training baseline; stable / watch 0.1+ / changed 0.25+; min 50 rows guard)
- [x] **#10 Fairness Check** (`fairlearn` MetricFrame by gender & senior status; group sizes; never claims "fair"; highlights 19.2 pt recall gap & 24.7 pt false-alarm gap on Senior Citizens)
- [x] **#11 Portfolio Scenario Lab** (filter segment, apply change rule from #2 + adoption rate, rescore before/after, labeled simulation)
- [x] **#12 Smart Column Mapper** (`difflib` suggested matches for column names & category values; blocks missing/duplicate mappings)

## Phase 3: Verification & Release
- [x] `backend/train.py` passed (base + all advanced artifacts saved)
- [x] `pytest backend/tests -v` — **23/23 passed** (13 base + 10 new feature tests)
- [x] `npx tsc --noEmit` — **0 errors**
- [x] `npm run lint` — **0 errors, 0 warnings**
- [x] `npm run build` — **0 errors** (7 static routes including `/plan`)
- [x] `npx playwright test` — **4/4 passed** (desktop 1440×900 + mobile Pixel 5, 0 unexpected console errors)
- [x] README updated with all 12 features, real metrics, and screenshots
- [x] Pushed to GitHub (`https://github.com/rahat4528/staywise-ml-customer-retention-platform`)
- [x] Live deploy complete:
  - Frontend (Vercel): `https://staywise-plum.vercel.app`
  - Backend (Render free tier): `https://staywise-api-rfjo.onrender.com`
  - Live `/health` + CORS verified; live Playwright E2E **4/4 passed** (desktop + mobile, 0 unexpected console errors)
