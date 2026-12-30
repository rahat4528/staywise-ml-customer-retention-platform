# StayWise

> Explainable customer churn dashboard using Logistic Regression, SHAP, FastAPI, and Next.js.

**Live App:** [https://staywise-plum.vercel.app](https://staywise-plum.vercel.app) · **API:** [https://staywise-api-rfjo.onrender.com/health](https://staywise-api-rfjo.onrender.com/health) *(Render free tier sleeps after 15 min idle — the UI shows "Waking up the server…" automatically.)*

## About

I independently developed StayWise to explore how machine learning can help businesses understand customer behavior and identify customers who may be at risk of leaving. I also redesigned the web application with an Apple-inspired Liquid Glass interface and deployed it as a live web application.

*(Repo: `staywise-ml-customer-retention-platform`)*

## Key Features

- **Churn prediction using Logistic Regression** — single scikit-learn `Pipeline` with median/most-frequent imputation, scaling, and unknown-safe one-hot encoding (no class weighting, so probabilities stay realistic).
- **SHAP explanations of prediction drivers** — `LinearExplainer` with one-hot columns merged back into original features and verified additivity (`base value + sum(SHAP) = model log-odds`, max error `1.33e-15`).
- **Interactive customer analytics dashboard** — Overview with total customers, churn rate, high-risk count, monthly revenue at risk, risk donut, tenure/contract/payment breakdowns, global drivers, and 4 data-calculated insights that link straight to matching customers.
- **Data upload & quality checks** — drag-and-drop CSV batch scoring (processed strictly in memory, never saved to disk), column checklist, missing/duplicate/unknown-category reporting, template download, and graceful handling when no `Churn` column is included.
- **Customers directory** — searchable, sortable, risk-filterable, paginated table with click-to-explain SHAP drawer and formula-injection-safe CSV export.
- **Predict & Explain + What-If Simulator** — 3 verified sample profiles (Low, Medium, High), grouped form blocking impossible combinations, radial gauge, diverging SHAP factor chart, retention suggestions labeled **"Idea to test"**, and side-by-side before/after comparison.
- **Model evaluation & transparency** — ROC-AUC, PR-AUC, Precision, Recall, F1, Accuracy, Brier score, confusion matrix, baseline comparison, ROC/PR/calibration curves, interactive Threshold Explorer slider, and explicit limitations.
- **Apple-inspired Liquid Glass UI** — translucent blurred panels, light and dark mode (system-aware with manual override), solid fallback without blur or under reduced transparency, reduced-motion support, and mobile-responsive layouts.

## Screenshots

| Overview (Light Mode) | Overview (Dark Mode) |
| --- | --- |
| ![StayWise Overview Light](docs/screenshots/overview-light.png) | ![StayWise Overview Dark](docs/screenshots/overview-dark.png) |

| Predict & Explain + What-If | Model Performance & Curves |
| --- | --- |
| ![StayWise Predict & Explain](docs/screenshots/predict.png) | ![StayWise Model Performance](docs/screenshots/model.png) |

| Retention Action Plan (Budget, Groups, Scenarios, Campaign Lab) |
| --- |
| ![StayWise Action Plan](docs/screenshots/action-plan.png) |

## 12 Standout Retention & Trust Features

- **Retention Budget Optimizer** — ranks positive net-gain customers within your budget (`risk × success rate × monthly charge × months kept − offer cost`), editable assumptions, cumulative ROI chart, and CSV export.
- **Smallest-Change Finder** — searches 1, 2, then 3 valid changes across contract, payment, and services with editable price rules (never changes demographics or account history).
- **Campaign Test Lab** — risk-stratified randomized offer/control split with CSV export/upload, Fisher exact p-value, 95% confidence interval, small-sample warning, and a labeled synthetic demo.
- **Reason-Based Risk Groups** — K-Means clustering on grouped SHAP values (`k = 2–6` chosen by silhouette score) with plain-English names, sizes, revenue at risk, and action plans.
- **Similar-Customer Evidence** — k-nearest neighbors search on training data showing the 5 closest past accounts and how many left (excluding the customer themselves).
- **Churn Timing Curves** — `lifelines` Kaplan–Meier retention curves by contract and payment method with explicit snapshot-data limitation notice.
- **Score Confidence Range** — 100 bootstrap Logistic Regression models producing a 5th–95th percentile range and automatic **"Borderline"** flag when crossing 30% or 60%.
- **Unfamiliar Customer Warning** — flags profiles beyond training neighbor-distance limits (`p95 = 2.489`, `p99 = 2.640`), with unknown categories, or extreme numeric tails.
- **Data Drift Monitor** — Population Stability Index (PSI) per column vs training data (`Stable <0.10`, `Watch 0.10–0.24`, `Changed 0.25+`) with minimum 50-row warning.
- **Fairness Check** — `fairlearn` `MetricFrame` comparing recall, false alarms, and precision by gender and senior citizen status on the held-out test set (surfaces a 24.7 pt false-alarm gap on Senior Citizens; never claims the model is "fair").
- **Portfolio Scenario Lab** — simulates applying a change rule across a filtered segment at an adjustable adoption rate, rescoring before/after risk and revenue at risk.
- **Smart Column Mapper** — `difflib`-suggested column and category mappings for messy CSVs, blocking missing or duplicate mappings before scoring.

## Real Model Metrics

Evaluated on a held-out **20% stratified test split** (1,409 of 7,043 rows, random seed `42`) from the **IBM Telco Customer Churn** dataset (source: [IBM/telco-customer-churn-on-icp4d](https://raw.githubusercontent.com/IBM/telco-customer-churn-on-icp4d/master/data/Telco-Customer-Churn.csv)).

- **5-fold CV best regularization:** `C = 5.0` (mean CV ROC-AUC `0.8464`)
- **OOF F1-selected threshold:** `0.305` (chosen strictly from out-of-fold training predictions; separate from Low/Medium/High business risk bands)
- **SHAP additivity check:** verified on 100 test rows (max absolute error `1.33e-15`)

| Metric | Logistic Regression | Dummy Baseline |
| --- | ---: | ---: |
| ROC-AUC | **0.8415** | 0.5000 |
| PR-AUC | **0.6293** | 0.2654 |
| Precision | **51.9%** | 0.0% |
| Recall | **74.6%** | 0.0% |
| F1 Score | **0.6118** | 0.0000 |
| Accuracy | **74.9%** | 73.5% |
| Brier Score (lower is better) | **0.1384** | 0.1950 |

**Risk bands** (configured once in `backend/app/config.py`): Low `< 30%`, Medium `30%` to `< 60%`, High `≥ 60%`.

## Tech Stack

- **Backend:** Python 3.13, pandas, numpy, scipy, scikit-learn, SHAP, FastAPI, Pydantic v2, pytest
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Recharts, Lucide React, Playwright

## Architecture

```text
staywise-ml-customer-retention-platform/
├── backend/
│   ├── app/
│   │   ├── config.py      # Risk bands, limits, feature metadata, retention ideas
│   │   ├── data.py        # Cleaning, validation, leakage checks, summaries & insights
│   │   ├── model.py       # Single sklearn Pipeline, CV tuning, threshold sweep, evaluation
│   │   ├── explain.py     # SHAP LinearExplainer + grouped log-odds aggregation
│   │   ├── schemas.py     # Pydantic v2 API schemas
│   │   └── main.py        # FastAPI app & CORS/GZip middleware
│   ├── artifacts/         # Saved model, explainer, metrics.json, data_report.json, profiles
│   ├── tests/             # pytest suite (cleaning, pipeline, SHAP, API)
│   ├── train.py           # Reproducible training script
│   ├── requirements.txt   # Pinned Python dependencies
│   └── Dockerfile
├── frontend/
│   ├── app/               # Next.js App Router pages (/, /customers, /predict, /data, /model)
│   ├── components/        # Liquid Glass UI, navigation shell, ThemeToggle, FactorChart, ExplainDrawer
│   ├── lib/               # API client, dataset context, types, CSV sanitization utils
│   └── e2e/               # Playwright E2E specs (desktop & mobile)
├── data/
│   └── Telco-Customer-Churn.csv
├── docs/screenshots/
├── render.yaml            # Render blueprint for FastAPI backend
└── start-dev.ps1          # Helper script to launch backend + frontend locally
```

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health status, model/dataset loaded flags, active threshold |
| `GET` | `/api/schema` | Feature schema, categories, limits, risk bands, verified sample profiles |
| `GET` | `/api/summary` | Summary KPIs, segment breakdowns, and data-driven insights |
| `GET` | `/api/sample` | Scored IBM Telco dataset (supports `?limit=N`) |
| `GET` | `/api/sample/template` | Downloadable CSV template |
| `GET` | `/api/model` (alias `/api/metrics`) | Metrics, curves, confusion matrix, baseline, threshold sweep, SHAP importance |
| `POST` | `/api/predict` (alias `/api/explain`) | Single-customer prediction, SHAP explanation, log-odds check, retention ideas |
| `POST` | `/api/score-batch` | In-memory CSV upload scoring (max 5 MB, 10,000 rows; never saved to disk) |
| `POST` | `/api/smallest-change` | Smallest 1–3 valid actionable changes with editable price rules |
| `POST` | `/api/budget-optimize` | Expected net-gain customer selection strictly within budget |
| `POST` | `/api/campaign/split` | Risk-stratified offer vs control campaign split |
| `POST` | `/api/campaign/analyze` | Analyze uploaded campaign outcomes (Fisher exact p-value, 95% CI) |
| `GET` | `/api/campaign/demo` | Clearly labeled synthetic campaign outcome demo |
| `POST` | `/api/clusters` | K-Means reason-based risk groups on grouped SHAP values |
| `GET` | `/api/survival` | Kaplan–Meier churn timing curves by contract and payment method |
| `POST` | `/api/drift` | Population Stability Index (PSI) drift check vs training data |
| `GET` | `/api/fairness` | Fairlearn group performance audit by gender and senior status |
| `POST` | `/api/scenario` | Portfolio-wide simulation with adoption rate |
| `POST` | `/api/mapper/suggest` | Suggest column & category mappings via `difflib` |
| `POST` | `/api/mapper/apply` | Validate and apply confirmed column/value mappings |

## Local Setup

### 1. Backend (FastAPI)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python train.py
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js)

```bash
cd frontend
cp ../.env.example .env.local   # set NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
npm install
npm run dev
```

Open `http://localhost:3000`.

### 3. Tests

```bash
# Backend tests
cd backend
pytest -v

# Frontend checks & build
cd frontend
npx tsc --noEmit
npm run lint
npm run build

# End-to-end tests (requires backend on :8000 and frontend on :3000)
npx playwright test
```

## Known Limitations

- Patterns reflect historical correlations in the IBM Telco dataset, **not** proven cause-and-effect.
- The dataset contains no calendar dates, so no monthly/time trend chart is shown (StayWise never fabricates timelines).
- Support tickets, competitor pricing, and outage history are not present in this dataset.
- Models trained on Telco data should be retrained before applying to a different business or industry.
- Retention suggestions are labeled **"Idea to test"** and should be validated with small experiments.
