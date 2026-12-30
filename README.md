# StayWise

> Explainable customer churn dashboard using Logistic Regression, SHAP, FastAPI, and Next.js.

## About

I independently developed StayWise to explore how machine learning can help businesses understand customer behavior and identify customers who may be at risk of leaving. I also redesigned the web application with an Apple-inspired Liquid Glass interface.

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
