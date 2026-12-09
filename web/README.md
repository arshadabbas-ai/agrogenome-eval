# Deployment configuration update (Milestone 10B)

`npm run dev` preserves the existing loopback API by default. `npm run build`
requires an explicit approved HTTPS `VITE_GENOMELAB_API_URL` and emits Cloudflare
Pages `_headers` restricted to that origin. Do not deploy reserved `.example` test
addresses. See [the production guide](../docs/production-readiness.md) for current
instructions, required settings, privacy limits and release gates. Earlier local-only
instructions below describe development behavior. Backend production settings
are not Vite variables and are never bundled into the frontend.

# BioEval Studio v0.1

BioEval Studio is a local frontend for AgroGenome-Eval's public plant-genomics
benchmark and audited fourteen-task development pilot. Scientists can inspect
response-format compliance, exact matching, score denominators, category and
species results, public benchmark questions, and scientific limitations.

## Architecture

The application lives entirely in `web/`. React and TypeScript render six
hash-based views, with Vite producing static assets in `web/dist/`. Charts use
accessible HTML/CSS, labeled counts, keyboard-operable controls and a detailed
results table. Native dialogs retain Escape handling and focus restoration for original
public prompts. Explicit Tab boundary handling keeps forward and reverse
keyboard focus inside an open dialog. DM Sans and Instrument Serif fonts are bundled locally.
Lucide provides the shared icon set. Runtime assets load from the local origin.
GitHub links open only through an explicit user action.

Node dependencies and the npm lockfile are independent of the Python package
and virtual environment. Exact direct versions are pinned in package.json.
The five benchmark and pilot views read a checked-in public snapshot and call
no API. Only GenomeLab calls the local Python API (see below). A model API and
live experiment feed remain future integration work.

## Installation and development

Use Node.js 22.12 or newer and npm. Local verification used Node.js 24.19.0.
Run from the repository root.

```powershell
cd web
npm ci
npm run dev
```

The development server binds to loopback, normally at http://127.0.0.1:5173.

## Build and production preview

```powershell
npm run build
npm run preview -- --port 4173 --strictPort
```

Open http://127.0.0.1:4173 in a browser. The build validates the public snapshot and bundled license notices, then
typechecks and bundles the application. Vite preview serves the static build locally. The resulting files
are a local build artifact. Hosting and public deployment require a separate
review and authorization.

## Views and interactions

- Overview displays the experiment cards, response validity, failure breakdown,
  species comparison and task-category outcomes.
- BioEval Results adds score calculations with their actual denominators and
  explains the limited population eligible for biological grading.
- Benchmark Explorer searches and filters all 120 public questions by species,
  category and partition, with pagination, exact original-question copying and
  original-prompt dialogs. Public gold category metadata is labeled separately.
- Methodology explains the preserved capture pipeline, published scoring policy,
  source hashes, provenance limits and reproducibility commands. Commands are
  explicitly scoped to web/ and have a copy control.
- About the Project introduces the existing GenomeLab and transcript-analysis
  modules and the intended future API boundary.
- GenomeLab (`#genomelab`, "Interactive DNA Sequence Analysis") sends one raw
  DNA sequence or single-record FASTA input to the local FastAPI service and
  displays the Python engine's result: length, A/T/G/C counts, GC percentage
  (with its full-precision literal), normalized sequence, complement (3′→5′) and
  reverse complement (5′→3′), plus FASTA identifier and description. It is
  lazy-loaded, so the other views never load its code.

## GenomeLab and the local API

GenomeLab computes no DNA results in the browser. `src/genomelab/api.ts` sends
input to `http://127.0.0.1:8000` only after Analyze, bounds requests at 1 MiB
before sending, validates the response schema and rejects malformed responses
without showing partial results. Exports embed the unmodified API response text,
so floating-point values keep the engine's exact serialization. Sequences are
never written to browser storage or the URL, and leaving the page discards them.
Requests can be cancelled; Clear and navigation abort in-flight requests.

The API's CORS policy accepts browser requests only from ports 5173 and 8000.
Use `npm run dev` (port 5173) for live analysis; `npm run preview` (port 4173)
shows GenomeLab's "Local API unavailable" state by design. Start the API from
the repository root:

```powershell
.venv\Scripts\python.exe -m agrogenome_eval.api
```

A light/dark theme follows the initial system preference and retains a user
choice when local storage is available. Download public data exports the exact
checked-in public snapshot. The application presents interpretation warnings
across all views. The navigation, chart controls, filters, dialogs and theme
control support keyboard operation. Wide benchmark tables scroll within their
own container on narrow screens.

## Data provenance

`src/data/public-data.v01.json` has schema version `0.1.0`. Its source is merged
Milestone 07 commit `951fd3d21ab806de00f565233376496a8eeb42bd`.

The derivation script reads only six public files in the parent repository.

- `docs/bioeval_pilot_results_v01.md` supplies published empirical aggregate
  tables and documented capture limitations.
- `docs/bioeval_scoring_v01.md` identifies the established strict policy.
- `data/benchmarks/bioeval_v01/manifest.json` supplies benchmark provenance.
- `data/benchmarks/bioeval_v01/tasks.json` supplies unchanged public questions
  and transcript facts.
- `data/benchmarks/bioeval_v01/gold_answers.json` supplies existing public
  reference categories for browsing.
- `data/benchmarks/bioeval_v01/splits.json` supplies partition membership.

SHA-256 hashes cover UTF-8 source text normalized to LF, making checks stable
across Windows and Linux checkouts. The source commit and hashes are visible in
the Methodology view. Source links are pinned to that commit. The snapshot
contains public questions and aggregate findings. Original response text,
private ledgers, capture timestamps, researcher attestations and private audit
packages are outside its inputs.

```powershell
npm run data:check
npm run data:sync
```

`data:check` compares the complete regenerated public snapshot and source hashes.
`data:sync` writes the reviewed derivation to the versioned JSON file. When
updating evidence in the future, review source changes, update the source commit
and schema version as appropriate, regenerate the snapshot, and inspect the
diff before publication. Preserve original scientific definitions.

The pilot contains 14 completed attempts, five syntax-valid JSON objects, two
schema-valid exact answers, nine syntax failures and three enum failures.
Strict exact accuracy is 2/14. Each species contributes one exact answer among
seven tasks. The valid-answer mean is 100/100 using two answers; the
coverage-adjusted mean is 200/14 points using fourteen tasks. Displayed
percentages are rounded while counts and download values retain the source data.
The full benchmark has 120 tasks across two transcripts, partitioned 80/40.

## Scientific limitations

- Model identity is researcher-attested and lacks independent authentication.
- Twelve invalid responses receive zero before biological grading. Their
  biological correctness remains incompletely measured.
- Seven captured responses contain Markdown fences, and two have uncertain
  copying transformations.
- Original prompts omit some required schema conventions.
- Tasks share two transcripts and all gold answers are public. Prior exposure,
  task dependence, sparse cells and contamination constrain generalization.
- Constant negative phenotype labels offer limited evidence about claim
  discrimination. Molecular sequence consequences alone establish no drought,
  expression, splicing, function or yield claim.

The Studio preserves the distinction between structured-response success and
biological reasoning. Checkpoint, temperature, provider seed and effective tool
permissions remain unavailable. Undefined ratios display “Not measured”.
Full empirical replay requires authorized access to private source evidence.

## Frontend testing

```powershell
npm test
npm run test:watch
npm run test:browser
```

Vitest, Testing Library and jsdom cover source hashes, the original 120 questions,
partition membership, all pilot counts and denominators, unknown values,
privacy boundaries, warnings on every route, chart controls, filters, pagination,
prompt dialogs, theme persistence, keyboard navigation and data downloads.
GenomeLab tests use a deterministic in-memory API double: request shapes, size
limits, success, engine rejections, unreachable/timeout/cancel paths, malformed
responses, repeated clicks, Clear and navigation during requests, stale results,
FASTA paste and raw file upload, copy, export precision and storage/URL privacy.

The browser command uses an installed Google Chrome by default. It uses
Playwright with the `chrome` channel. To use an installed Microsoft Edge instead,
set `STUDIO_BROWSER_CHANNEL=msedge`. For a Playwright-managed Chromium, install it
with `npx playwright install chromium` and set `STUDIO_BROWSER_CHANNEL=bundled`. The command uses
port 4173 and starts a loopback preview when needed. It closes a preview it owns
when finished. An already running preview is retained.

Browser checks exercise all six routes and task dialogs in both themes at
1440, 768 and 390 CSS pixels. They include keyboard and emulated touch navigation,
skip links, chart controls, theme persistence, filtering, native clipboard
readback, modal focus containment/restoration, Escape handling, table scrolling,
downloads, horizontal overflow and browser errors. Original questions are
compared exactly. Command clipboard readback accounts for Windows-native CRLF
line endings without changing copied text. They also check that the app
initiates no external HTTP requests. GenomeLab runs against a Playwright-mocked
API (success, rejection, offline, copy, export), so CI needs no Python service;
loopback API requests are allowed only from GenomeLab and only after Analyze. Screenshots are saved
under ignored `tmp/bioeval_studio_final_qa_v01/browser/`. `STUDIO_SCREENSHOT_DIR` can select a
different local output directory. Run `npm run build` before browser checks.

`npm run test:genomelab-live` is an opt-in end-to-end check against the real
services (API on 8000, `npm run dev` on 5173). It compares every UI and export
result with direct calls to the Python `analyze_sequence`/`analyze_fasta`
functions. It is not part of CI.

The existing scientific suite runs separately from the repository root.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

## Future Python API integration

Keep the frontend data adapter in `src/data.ts` as the boundary for a future
versioned public aggregate API. The backend should call the existing verified
Python modules for validation and scoring. Response schemas, selected-task
populations, missing outcomes and provenance must remain explicit. A future
backend needs separate privacy, input-validation, integration and deployment
review before accepting researcher uploads or initiating model requests.

## Proposed publication scope

The initial Studio PR contains `web/` source, the lockfile, public data snapshot,
derivation script, frontend/browser tests and this README, plus a short root
README link. Dependencies, build output, screenshots, temporary evidence and
private research records stay outside that commit. A separate frontend CI
workflow is prepared for review. Hosting and public deployment remain separate
publication decisions.


## Accessibility QA and limits

The final local audit passed 74 Vitest cases and three complete real-browser
flows. The browser matrix contains 60 axe scans covering six pages, task
dialogs and GenomeLab empty, error, result and offline states, two themes, and
three widths. No automatically detected violations
remain under axe's WCAG 2 A/AA, 2.1 AA and 2.2 AA tags. Forty-two solid-background
normal-text color pairs exceeded 4.5:1, with a minimum measured ratio of 5.08:1.
The native-dialog Tab boundary, copy behavior and cross-platform line-ending
checks have focused regressions.

Axe leaves some native select and clipped/scrolling table or navigation contrast
cases for review. Their text/background palette pairs and screenshots were
inspected, and the scroll regions were exercised with keyboard and emulated
touch. These checks cover the tested Chrome states. They provide no complete
WCAG conformance certification. Screen-reader user testing, real-device touch,
additional browser engines, OS-specific select popups, and broader zoom/reflow
coverage remain future validation work. [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
[Playwright accessibility guidance](https://playwright.dev/docs/accessibility-testing)

## Licensing and dependency notices

The repository has no declared top-level software license. This work adds no
project license. The public author reference follows the existing project
README. Owner approval is required for any future project-license decision.

Both bundled fonts carry their existing SIL Open Font License 1.1 text. Existing
MIT/ISC notices for the npm production dependency tree are also retained in
`public/THIRD_PARTY_NOTICES.txt` and copied into the production build. This notice
file retains third-party copyright/license statements and grants no separate
license to AgroGenome-Eval. Text comparisons normalize CRLF/LF for portability.

```powershell
npm run licenses:check
npm run licenses:sync
```

The check compares the retained notices to installed pinned production-tree
packages. Synchronization requires content review when dependencies change.
Development-tool declarations were inventoried separately during QA, including
MPL-2.0, Apache-2.0 and BSD-family declarations. A declared-license inventory is
not an independent rights or legal audit.

## Proposed frontend CI

`.github/workflows/frontend-tests.yml` targets Ubuntu with Node.js 24 and npm's
locked installation. It runs the data/license checks, TypeScript and production
build, Vitest, and the Playwright/axe matrix using installed test Chromium. The
existing Python workflow stays separate. The frontend workflow is prepared
locally; actual Linux CI remains pending an approved push and successful run.
It uploads no screenshots, private records or experiment artifacts.
