# Tax Break

[![Sponsor](https://img.shields.io/badge/Sponsor-charles2ke-ea4aaa?logo=githubsponsors)](https://github.com/sponsors/charles2ke)

**Tax Break** is an online individual income tax estimation portal. It supports detailed Indian
Old vs New Regime calculations for financial years FY 2021-22 to FY 2026-27, plus
resident individual income-tax
estimates for Ireland, the Netherlands, the UK, the US, and Singapore. A country comparison shows
how much of the same salary you would keep in each of the six countries.

🔗 **Live website:** [https://charles2ke.github.io/Open-Tax-Break/](https://charles2ke.github.io/Open-Tax-Break/)

> ⚠️ **Disclaimer:** This tool is for **informational and estimation purposes only**. It is **not**
> a substitute for professional tax advice, a chartered accountant, or the official Income Tax
> Department e-filing portal. Always verify your tax computation with a qualified professional or
> the official e-filing utility before filing your return.

## Screenshots

The screenshots below were captured from a local run of the client against the API server, using
sample figures for FY 2025-26. The GitHub Pages demo runs the tax engine directly in the browser,
so the regime comparison, country comparison, advance tax schedule and ITR recommendation are all
available there. The save/export and e-filing features need the backend API, so they are not
available on the demo.

### Home page

![Tax Break home page with six country cards (India, Ireland, Netherlands, UK, US, Singapore), the features offered for the selected country, and a "Calculate my India tax" button](docs/screenshots/landing.png)

### Income and deduction form

![Tax form showing the country cards, a step progress bar with ten clickable steps, and the salary fields with example values, help text and Back/Next navigation](docs/screenshots/tax-form.png)

### Form 26AS import (India)

![Basic info step with the "Have your Form 26AS?" upload panel showing the imported salary, interest, dividend and TDS amounts](docs/screenshots/form26as-import.png)

### AIS and Form 16 import with mismatch warnings (India)

![Form 16 and AIS panels listing the amounts read from two synthetic sample files, followed by a "Statement check" panel warning about unreported securities sales and a missing TDS credit](docs/screenshots/statement-check.png)

### Old vs New regime comparison

![Results page recommending the New Regime, with the total tax and effective rate for each regime and a bar chart comparing them](docs/screenshots/regime-comparison.png)

### Detailed breakdown, ITR form and advance tax

![Detailed breakdown table comparing both regimes line by line, next to the recommended ITR form and the quarterly advance tax schedule](docs/screenshots/detailed-breakdown.png)

### Saved returns, export and simulated e-filing

![My Saved Returns page listing a saved calculation with PDF, Excel, e-File and Delete actions, and the acknowledgement returned by the simulated e-filing provider](docs/screenshots/saved-returns.png)

### Ireland form

![Ireland tax form on the employment income step, showing gross salary, bonus, benefits in kind and other income with examples and help text](docs/screenshots/ireland-form.png)

### Netherlands form

![Netherlands tax form on the Box 1 work income step, showing gross salary, holiday allowance, bonus, taxable benefits and other Box 1 income](docs/screenshots/netherlands-form.png)

### Netherlands estimate

![Netherlands income tax estimate showing employment income, the 30% ruling exemption, eigenwoningforfait, mortgage interest, pension deduction, taxable Box 1 income, Box 1 tax, Box 3 assets and tax, general and labour tax credits, total tax, net income and effective rate in euros](docs/screenshots/netherlands-estimate.png)

### International estimate

![Ireland income tax estimate showing employment income, share vesting, pension relief, taxable income, tax credits, USC, PRSI, capital gains tax, total tax, net income and effective rate in euros](docs/screenshots/international-estimate.png)

### Country comparison

![Compare countries page for a USD 100,000 salary, ranking Singapore, the US, the UK, India, Ireland and the Netherlands by take-home pay, with each country's tax and effective rate, its gross salary and tax in the local currency, a stacked bar chart of take-home pay and tax, the exchange rates used, and what each estimate assumes](docs/screenshots/country-comparison.png)

## Features

- A guided, step-by-step form: pick your country from prominent country cards, then move through
  the questions with a progress bar, clickable step chips and Back/Next buttons. Every field shows
  an example value and plain-language help, and you can calculate at any point.
- Uploading the Form 26AS text/CSV export (India) to pre-fill salary, interest, dividend and other
  income together with the TDS and challan payments already made. The file is parsed in the
  browser and never leaves your device. Existing VDA sale value and TDS entries are preserved;
  the statement check reports material differences, including 194S TDS even when total tax paid
  agrees.
- Importing Form 16 (the PDF with Part B, including password-protected files, or its text) and the
  AIS/TIS (CSV, or the JSON opened in the portal's AIS Utility), also read only in the browser. They
  fill empty fields, and a statement check lists every difference between what you entered and what
  Form 16, Form 26AS and the AIS report. Scanned PDFs and the encrypted AIS JSON cannot be read. The
  parsers have been tested on synthetic samples, not on real taxpayers' files. AIS rows are never
  discarded based only on matching details; rows with matching category, source and amount are kept
  and flagged for review even when their descriptions differ, because those fields do not prove a
  duplicate.
- Crypto/VDA gains at 30% (Section 115BBH) with a check of the 1% TDS (Section 194S); F&O, intraday
  and other business income; presumptive income under Sections 44AD/44ADA; and HUF filing.
- Setting off losses in the year and from earlier years, with a table of what was used, what
  is carried forward and what expires. In the old regime, house-property loss is allocated after
  other current losses and before brought-forward losses, up to ₹2 lakh: salary after standard deduction first,
  then other sources, business, speculative income, pre-115BBH VDA and capital gains (other STCG,
  equity STCG, other LTCG, equity LTCG). The rest is carried forward. This fixed allocation is an
  estimate, not an optimization or a substitute for source-specific tax advice.
- Residential status (ordinarily resident, RNOR, non-resident), foreign income with a foreign tax
  credit (Schedule FSI), foreign assets (Schedule FA) and ESOP/RSU income. The estimate leaves
  out the surcharge on crypto and capital gains tax, so it is too low for very high incomes.
  Where source-specific allocations are not supplied, the estimate proportionally attributes
  losses within each income head, the salary standard deduction across salary sources, and other
  Chapter VI-A deductions across remaining ordinary income. Actual source allocations and treaty
  rules may differ.
- Checks before you file: deduction limits, the regime choice, statement mismatches and missing
  schedules.
- Planning: tax saved by each remaining deduction, a marginal-rate chart, and a pension what-if for
  Ireland, the Netherlands, the UK and the US.
- Advance tax reminders as a calendar (`.ics`) file, a printable summary for your accountant, and a
  comparison of your saved returns across years. Reminders are not sent by email.
- Assessment Year selection covering the current and previous five financial years (FY 2021-22 to
  FY 2026-27), with slab rates, standard deduction, Section 87A rebate, surcharge and capital gains
  rates for each year encoded as versioned config objects so future years can be added easily.
- Old Regime and New Regime slabs for individuals below 60, senior citizens (60-80), and super
  senior citizens (80+).
- Salary income with HRA exemption calculation per Section 10(13A).
- Income from house property (self-occupied / let-out) with home loan interest deduction.
- Income from other sources (interest, dividends).
- Deductions: Section 80C, 80D, 80CCD(1B), 80TTA/80TTB, 80E, 80G.
- Effective tax rate uses ordinary income after loss set-off plus special-rate capital gains and
  VDA income as its denominator, before deductions; the slab tax base is unchanged.
- Section 87A rebate (including marginal relief above the New Regime rebate limit from
  FY 2023-24), surcharge with marginal relief, and 4% health & education cess.
- Side-by-side Old vs New regime comparison with a recommendation and savings amount.
- A detailed 2026 Ireland PAYE estimate covering basic salary, bonus, benefits in kind, other
  (non-PAYE) income, share awards (RSUs) vesting, shares sold, pension/PRSA/AVC contributions with
  the age-related and EUR 115,000 earnings caps, personal circumstances (single, single person
  child carer, jointly assessed one or two incomes) with the matching standard rate cut-off point
  and personal/employee tax credits, medical expenses relief, the rent tax credit, Universal Social
  Charge, Class A employee PRSI (4.2375% blended for 2026), and capital gains tax at 31% (the rate
  for disposals from 7 October 2026) after the EUR 1,270 annual exemption
  and losses forward. The tapered PRSI credit for weekly pay of EUR 352.01 to 424 (assuming even pay
  over the year) and the reduced USC rates for full medical card holders and people aged 70 or over
  are applied. People aged 70 or over have no employee PRSI; younger full medical card holders
  remain liable for employee PRSI.
- A detailed 2026 Netherlands estimate for a resident below the AOW age covering Box 1 salary,
  holiday allowance (vakantiegeld), bonus and taxable benefits, the 30% ruling (30% of employment
  income up to the EUR 262,000 norm), deductible pension contributions, the owner-occupied home
  (eigenwoningforfait plus mortgage interest, with relief on deductions capped at 37.56%), other
  personal deductions, Box 2 substantial-interest income at 24.5%/31%, Box 3 savings and
  investments (provisional deemed returns of 1.28%/6.00%, debts above the EUR 3,800 threshold, the EUR 59,357
  tax-free allowance doubled for fiscal partners, taxed at 36%), and the general tax credit
  (algemene heffingskorting) and labour tax credit (arbeidskorting). The Netherlands levies no
  provincial or municipal income tax; income-dependent healthcare contributions and allowances
  (toeslagen) are not included.
- A detailed 2026/27 UK estimate, with the Scottish rates for Scottish taxpayers, covering
  salary, bonus and P11D benefits, self-employment and rental profit, savings interest and
  dividends stacked in the statutory order with the starting rate for savings, the personal
  savings allowance and the GBP 500 dividend allowance, the personal allowance taper above
  GBP 100,000, pension and Gift Aid relief that widen the rate bands, the Marriage Allowance,
  Class 1 employee, Class 4 self-employed and voluntary Class 2 National Insurance, and student loan
  (Plan 1/2/4/5) and postgraduate loan repayments.
- A detailed 2026 US federal estimate covering all four filing statuses, wages, bonus, self-employment
  profit and other income, interest, ordinary and qualified dividends and short/long-term capital
  gains, above-the-line adjustments (traditional 401(k)/IRA, HSA, student loan interest, half of
  self-employment tax), the standard or itemised deduction, preferential 0%/15%/20% rates on
  qualified dividends and long-term gains, the child tax credit and credit for other dependents,
  Social Security/Medicare and self-employment taxes, the 0.9% additional Medicare tax, and the
  3.8% net investment income tax. State income tax is added for the selected state of residence
  (all 50 states plus DC) using 2026 brackets for your filing status, applied to gross income less
  the state's deduction and exemption. Local income tax is built in for New York City, Yonkers,
  Philadelphia, Detroit and Maryland's counties and Baltimore; elsewhere you can enter your local
  rate and select its base (state taxable income, wages and self-employment income, gross income, or
  state income tax). State taxable income includes taxable investment income; without a selected
  state, it uses gross income. Most state credits and special rules are left out. A few states'
  figures are preliminary or approximate; the form notes this for the state you pick.
- A detailed Singapore estimate for Year of Assessment 2026 covering salary, bonus, director's
  fees, taxable benefits, rental and other income, employment expenses, the 250% deduction for
  approved donations, earned income relief by age band, CPF, CPF cash top-up and SRS reliefs,
  spouse, child and parent reliefs, NSman and life insurance reliefs subject to the SGD 80,000
  personal relief cap. Course fees relief and foreign maid levy relief have lapsed and no personal
  income tax rebate applies for YA 2026.
- A country comparison that runs one gross salary, entered in INR, EUR, GBP, USD or SGD, through
  all six calculators and ranks the countries by take-home pay. It shows each country's tax,
  effective rate and take-home pay in the chosen currency, the gross salary and tax in the local
  currency, and a chart. Each estimate assumes a single employee whose salary is their only income
  and who claims no optional deductions; India uses the cheaper regime for a resident below 60
  under the latest year's rules, and US state income tax is added only when you pick a state.
  Salaries are converted with the `FX_RATES_PROVIDER` rates through the API, or with indicative
  built-in rates when calculating in the browser. "Detailed estimate" opens a country's full form
  with the converted salary filled in, and every results page links to the comparison with that
  estimate's salary filled in; the US state carries over in both directions.
- Capital gains tax (equity/other STCG and LTCG, Sections 111A/112/112A) at the rates applicable to
  the selected year, factored into the regime comparison. The resident basic-exemption adjustment
  is applied separately from the Section 87A rebate and the Section 112A annual threshold; the
  estimate allocates any available adjustment to higher-rate gains first.
- Advance tax installment schedule (15%/45%/75%/100% due-date breakdown) with an estimate of
  interest under Sections 234B/234C for underpayment.
- Rules-based ITR form recommender (ITR-1 through ITR-4) based on declared income sources.
- User accounts (signup/login/logout) secured with hashed passwords and JWT session cookies.
- Saving calculations to your account, and listing/exporting/deleting them later.
- Exporting a saved calculation as PDF or Excel (XLSX).
- A simulated e-filing submission flow for saved returns, upgradeable to a real ERI/GSP partner
  without code changes (see [E-filing integration](#e-filing-integration)).
- Importing a broker statement as CSV, read entirely in your browser: Indian tradewise realised P&L,
  mutual fund gains, F&O P&L and crypto trades, or a US Form 1099-B. The format is detected from the
  column names through a format registry, so a new layout needs one new entry. These are generic
  layouts, not tested imports for named brokers. An import updates only the asset classes it covers;
  imported losses are tracked separately from manual losses, can be replaced by re-importing that
  class, and are shown separately from the editable manual loss fields.
- Downloading Form 26AS through the e-filing intermediary when one is configured, instead of
  uploading the file yourself.
- Showing an international estimate in a second currency using cached European Central Bank
  reference rates.
- A deep link to the official e-Pay Tax challan for paying your advance tax installment.
- Optional Google/GitHub sign-in alongside email and password.
- Email confirmation, password reset by email, and optional two-step verification with an
  authenticator app and recovery codes (see [Account security](#account-security)).
- Emailing the PDF export of a saved calculation (see [Integrations](#integrations)).
- An admin config panel to override slab/deduction configuration per assessment year without a
  redeploy (falls back to the built-in defaults; the first user to sign up becomes an admin).

## Project Structure

This is an npm workspaces monorepo:

```
├── packages/tax-engine   # Reusable, framework-agnostic tax calculation engine (TypeScript)
├── server                # Express + TypeScript REST API that wraps the tax-engine, plus
│                          # SQLite-backed auth, persistence, admin config, and export/e-file
└── client                # React + TypeScript (Vite) + Tailwind CSS frontend
```

Keeping the calculation logic in `packages/tax-engine` means it can be reused by the API, and
later by a mobile app or any other consumer, without duplicating tax logic.

## Setup

### Prerequisites

- Node.js 22+ (required by `better-sqlite3` 13)
- npm 10+

### Install

From the repository root:

```bash
npm install
```

This installs dependencies for all workspaces (`packages/tax-engine`, `server`, `client`).

### Run the tax-engine tests

```bash
npm test --workspace=packages/tax-engine
```

### Run the backend server

```bash
npm run build --workspace=packages/tax-engine
npm run dev --workspace=server
```

The API will be available at `http://localhost:4000`. Copy `server/.env.example` to `server/.env`
and adjust as needed — see [Environment variables](#environment-variables) below. On first run, the
server creates a local SQLite database (see `DB_PATH`) with the required tables.

- `POST /api/calculate` — accepts a full income + deductions payload and returns the tax
  breakdown for both regimes (capital gains included). If an authenticated admin has overridden the
  configuration for the assessment year, the override is used instead of the built-in defaults.
  For employer-share gains, `esopRsu.gainSource` may be `indianListed`, `indianUnlisted` or
  `foreign`. Indian listed-share gains use the listed-equity capital-gains fields; listed vesting
  value does not imply foreign assets or unlisted shares. Legacy payloads without a source remain
  accepted; their gains are conservatively treated as Indian unlisted shares for non-residents and
  RNORs. A pre-filing warning asks users to select a source; explicitly selecting `foreign` excludes
  those gains for non-residents and RNORs.
  Set `businessIncome.hasTradingActivity` when F&O or intraday trading occurred even if offsetting
  trades leave a zero net result. Broker imports retain this flag so trading activity still
  requires ITR-3 rather than being omitted from ITR-1 or ITR-4.
- `POST /api/compare-countries` — accepts `{ annualIncome, currency, countries?, usState? }` and
  returns the estimated tax and take-home pay on that salary in each country (all six by default),
  ranked by take-home pay. Amounts are converted with the `FX_RATES_PROVIDER` rates, and India uses
  the effective configuration (including any admin override) for the latest assessment year.
- `GET /api/config/:assessmentYear` — returns the effective slab/deduction configuration for a
  given assessment year (e.g. `FY2021-22` … `FY2026-27`), including any admin override.
- `POST /api/advance-tax` — computes the quarterly advance tax installment schedule and an
  estimated 234B/234C interest for underpayment.
- `POST /api/itr-recommendation` — returns a recommended ITR form (ITR-1 to ITR-4) with a
  rationale, based on declared income sources.
- `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` —
  account management. Sessions are tracked via an httpOnly JWT cookie. The very first account
  created is automatically granted the `admin` role.
- `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`,
  `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` — email confirmation and
  password reset with single-use links. Verification accepts `{ "token": "..." }`; outside the
  original enrollment session it returns HTTP 409 with code `PASSWORD_REQUIRED` without consuming
  the link. Resubmit with `{ "token": "...", "password": "..." }` to reclaim the account.
- `POST /api/auth/mfa/setup`, `POST /api/auth/mfa/enable`, `POST /api/auth/mfa/disable`,
  `POST /api/auth/mfa/verify` — two-step verification. When it is on, `POST /api/auth/login` returns
  `{ "mfaRequired": true }` and the session starts only after `mfa/verify`. Setup requires
  `{ "password": "..." }`; enable requires the password again, the setup response's `challenge`,
  and an authenticator `code`. A challenge expires after ten minutes, is tied to the session
  that created it, and is invalidated by a new setup or account session revocation.
  OAuth-only users must first set a password through the emailed password-reset flow, which requires
  configured email delivery. Without it, they cannot enroll. An OAuth redirect alone is not treated
  as fresh authentication; provider-based step-up is not implemented.
- `POST /api/tax-returns`, `GET /api/tax-returns`, `GET /api/tax-returns/:id`,
  `DELETE /api/tax-returns/:id` — save, list, fetch, and delete a calculation against the
  authenticated user's account (requires login).
- `GET /api/tax-returns/:id/export/pdf`, `GET /api/tax-returns/:id/export/xlsx` — download a saved
  calculation as a PDF or Excel file.
- `POST /api/tax-returns/:id/efile` — submits a saved return through the configured e-filing
  provider (**simulated** by default; see [E-filing integration](#e-filing-integration)). Accepts an
  optional `taxpayer` object (PAN, surname, date of birth) used to generate the ITR JSON.
- `GET /api/tax-returns/:id/efile-status` — re-reads the filing status from the provider.
- `POST /api/tax-returns/:id/email` — emails the PDF export to the signed-in user.
- `GET /api/auth/oauth/providers`, `GET /api/auth/oauth/:provider/start`,
  `GET /api/auth/oauth/:provider/callback` — OAuth sign-in, enabled only when client credentials
  are configured.
- `GET /api/integrations/status`, `POST /api/integrations/form-26as`,
  `GET /api/integrations/fx-rates` — which integrations are live, Form 26AS download, and daily
  reference exchange rates (see [Integrations](#integrations)).
- `GET /api/admin/config/:assessmentYear`, `PUT /api/admin/config/:assessmentYear`,
  `DELETE /api/admin/config/:assessmentYear` — admin-only endpoints to view, override, or reset the
  tax configuration for an assessment year.

By default, the API only accepts cross-origin requests from `http://localhost:5173` (the client
dev server). Override this with a comma-separated list via the `CORS_ALLOWED_ORIGINS` environment
variable when deploying.

#### Environment variables

See `server/.env.example` for the full list with descriptions. Key variables:

| Variable                | Description                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `PORT`                  | Port the Express server listens on (default `4000`).                                                 |
| `CORS_ALLOWED_ORIGINS`  | Comma-separated list of allowed origins.                                                              |
| `DB_PATH`               | Path to the SQLite database file (default `server/data/tax-break.sqlite3`).                          |
| `JWT_SECRET`            | Secret used to sign auth JWTs. **Required** in production; auto-generated per process in development. |
| `SESSION_SECRET`        | Secret used to sign the CSRF session cookie (session holds no auth state). **Required** in production; auto-generated per process in development. |
| `NODE_ENV`              | Set to `production` to require `JWT_SECRET`/`SESSION_SECRET` and enable secure cookies.               |
| `EFILING_PROVIDER`      | `mock` (default) or `eri`. `eri` also needs `ERI_API_BASE_URL`, `ERI_CLIENT_ID`, `ERI_CLIENT_SECRET` (and optionally `ERI_ID` plus the `ERI_*_PATH` overrides). |
| `FX_RATES_PROVIDER`     | `static` (default, built-in fallback table) or `ecb` (European Central Bank daily rates, cached in SQLite). Override the feed with `FX_RATES_URL`. |
| `MAIL_PROVIDER`         | `console` (default, logs only) or `http` (posts to `MAIL_API_URL` with `MAIL_API_KEY`, from `MAIL_FROM`). |
| `MAIL_LOG_BODY`         | Set to `true` to print email text, including links, to the console in development. Ignored in production. |
| `APP_BASE_URL`          | Public URL of the client, used in confirmation and reset links. Defaults to `OAUTH_SUCCESS_REDIRECT_URL`, then `http://localhost:5173`. |
| `MFA_ENCRYPTION_KEY`    | At least 32 characters. Encrypts authenticator secrets; two-step verification cannot be turned on without it. If it changes, users can log in only with recovery codes. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Enable Google sign-in. Leave blank to disable.                                   |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Enable GitHub sign-in. Leave blank to disable.                                   |
| `OAUTH_REDIRECT_BASE_URL` / `OAUTH_SUCCESS_REDIRECT_URL` | Public base URL of the API (used to build the callback URI) and the page users land on after signing in. |
| `HTTP_TIMEOUT_MS`       | Timeout applied to every outbound integration request (default `10000`).                              |

#### Account security

- Confirmation and reset links need a real mail provider (`MAIL_PROVIDER=http`). With the default
  `console` provider nothing is sent, and the app says so. For local testing set `MAIL_LOG_BODY=true`
  and open the links from the server log.
- An unconfirmed email does not block the app, but when mail is configured it must be confirmed
  before a saved return can be emailed.
- Confirming in the original signed-in signup browser preserves its password and two-step setup.
  A link opened elsewhere, after signing out, or for a pre-upgrade unconfirmed account requires a
  different new password; it ends all sessions and removes any pre-confirmation two-step setup.
  Confirmation, password reset and an OAuth reclaim invalidate outstanding account email links.
  Existing clients must support the `PASSWORD_REQUIRED` response for out-of-session confirmation.
  Accounts already marked confirmed before this protection cannot be distinguished automatically;
  investigate suspected pre-existing takeovers and revoke their credentials, sessions and any
  untrusted two-step factors through an administrator-assisted recovery.
- A password reset ends every session. It preserves two-step verification for accounts whose email
  was already confirmed, but clears it for previously unconfirmed accounts to protect the mailbox
  owner. If a verified user loses both the authenticator and recovery codes, there is no
  self-service way back in.
- Two-step verification also applies to Google and GitHub sign-in, for users who turned it on.
- Signing in with Google or GitHub to a password account whose email was never confirmed removes that
  account's password, sessions and two-step verification, so nobody can claim an address in advance.

### Run the frontend client

```bash
npm run dev --workspace=client
```

The app will be available at `http://localhost:5173` and proxies `/api` requests to the backend
server running on port 4000. It includes signup/login, a "My Returns" page for saved calculations
(with PDF/Excel export and e-file actions), and an admin config panel (visible to admin users).

### Lint

```bash
npm run lint
```

## Tech Stack

- **Frontend:** React + TypeScript (Vite), Tailwind CSS, Recharts
- **Backend:** Node.js + Express + TypeScript, better-sqlite3, JWT (jsonwebtoken) + bcryptjs for
  auth, pdfkit + exceljs for export
- **Tax engine:** Standalone TypeScript package, unit tested with Vitest
- **CI/CD:** GitHub Actions (lint + build + test on every PR, plus GitHub Pages deployment for
  the client)

## GitHub Pages

The frontend is published from `client/dist` to GitHub Pages by
`.github/workflows/pages.yml` on every push to `main`.

- Live URL: [https://charles2ke.github.io/Open-Tax-Break/](https://charles2ke.github.io/Open-Tax-Break/)
- The deployment can also be re-run manually via the workflow's `workflow_dispatch` trigger.
- Pages builds set:
  - `VITE_BASE_PATH` to the site's base path as reported by `actions/configure-pages`
    (currently `/Open-Tax-Break/`), so asset URLs follow the repository name or a custom domain
  - `VITE_CALCULATION_MODE=local`

GitHub does not redirect a project site's URL when the repository is renamed, so the base path
is never hardcoded: a stale path makes the published page request its scripts and styles from a
location that no longer exists, leaving a blank page.

Before uploading the build, the workflow sets the repository's Pages source to **GitHub Actions**
(`build_type: workflow`) via the Pages API, using the workflow's `GITHUB_TOKEN` (or
`PAGES_ENABLEMENT_TOKEN` if that secret is configured). This is required: while the source is
*Deploy from a branch*, GitHub also runs its built-in Jekyll `pages-build-deployment` workflow on
every push to `main`, which publishes a Jekyll build of the repository root — so the site shows
`README.md` instead of the app, overwriting the uploaded client artifact.
`client/public/.nojekyll` is published with the build so the uploaded artifact is never
post-processed by Jekyll.

`VITE_CALCULATION_MODE=local` makes the deployed Pages site run tax calculations directly in the
browser using `packages/tax-engine`, so it does not depend on a separately hosted backend API.
The country comparison there converts currencies with the tax engine's indicative built-in
exchange rates rather than live market rates.

## E-filing integration

Real e-filing with the Income Tax Department requires registering as an ERI/GSP intermediary and
obtaining API credentials — this is a compliance/registration process, not something that can be
completed purely through code changes. To keep the feature usable end-to-end while that access is
pending, `server/src/services/efilingProvider.ts` defines an `EFilingProvider` interface and ships
a `MockEFilingProvider` that simulates a submission (acknowledgement number, status) and clearly
labels its response as simulated.

An `EriEFilingProvider` implementation of the same interface is included: it performs the OAuth
client-credentials token exchange, uploads the ITR JSON generated by
`packages/tax-engine/src/generators/itrJson.ts` (ITR-1 and ITR-4), polls the filing status and
retrieves the acknowledgement. Set `EFILING_PROVIDER=eri` together with the `ERI_*` credentials to
enable it; the default stays `mock`, so CI, the demo deployment and local development need no
secrets. The generated ITR JSON is schema-shaped but must be validated against your partner's
current ITD schema before filing for real.
The generator includes ESOP/RSU vesting value as salary perquisites, but rejects share-sale gains
and other income the selected form cannot report rather than silently omitting them.
HUF returns cannot be exported until separate Karta verification details are supported.
Older saved returns without the pre-set-off income-head details needed for export must be
recalculated before generating ITR JSON.

## Integrations

Every external system sits behind an interface in `server/src/services/` with an offline default
selected by an environment variable, so the app runs with no secrets and CI never makes network
calls. `GET /api/integrations/status` reports which ones are live, and the UI hides the
corresponding controls when they are not.

| Integration          | Default (no secrets)            | Real implementation                                                        |
| -------------------- | ------------------------------- | -------------------------------------------------------------------------- |
| E-filing             | `MockEFilingProvider`            | `EriEFilingProvider` against a licensed ERI/GSP partner API                 |
| Form 26AS / AIS      | Manual file upload               | Downloaded through the same ERI channel and parsed with `parseForm26AS`     |
| Exchange rates       | Built-in static table            | European Central Bank daily reference rates, cached for the day in SQLite   |
| Advance tax payment  | —                               | Deep link to the official e-Pay Tax challan (no payment is handled here)    |
| Sign-in              | Email + password                 | Google and GitHub OAuth authorization-code flow                             |
| Email                | Console logging                  | HTTP transactional email provider                                           |
| Capital gains import | —                               | Broker, mutual fund, F&O, crypto and US Form 1099-B CSV, parsed in the browser |

Outbound requests get a timeout, one retry on transient failures, and redacted logging; credentials
are only ever read from environment variables.


## Out of Scope (for now)

Live e-filing without an ERI/GSP agreement (the provider seam and ITR JSON generator are in place,
but the credentials are a registration process), fetching Form 16 or the AIS automatically by PAN,
account-aggregator/Plaid-style bank links, reminders by email, and translations are not part of this
version.
