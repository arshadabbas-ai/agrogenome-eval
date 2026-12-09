# Production readiness - Milestone 10B

Baseline: e56c094120cbff1fb417564995f7571b64c60465.

## Architecture review before implementation

- API binds loopback and hardcodes local origins/hosts; no production allowlists.
- Actual streamed body size and strict validation already exist and must remain unchanged.
- No aggregate request concurrency, upload deadline, processing response deadline or rate budget.
- No explicit proxy trust policy or deployment security headers.
- Frontend hardcodes loopback and describes every analysis as local, which would misrepresent hosted input transfer.
- No production startup, platform environment instructions, rollback or public smoke checklist.
- CI currently builds a local-only client; production must fail closed if an approved HTTPS API URL is missing.
- Scientific engine, success envelopes and public source hashes must remain byte-for-byte unchanged.
- No approved production domains, top-level software license, public privacy/retention approval, external abuse-control policy or hosted smoke evidence yet. These remain release gates.

## Prepared architecture

Cloudflare Pages serves only the React/Vite static bundle. GenomeLab alone sends user-triggered input to the separately configured HTTPS FastAPI service on Render. Other pages use the unchanged public snapshot. There is no database, analytics, tracking, external scientific API or persistent disk. Hosting is not configured or deployed.

## Configuration

| Setting | Development | Production |
| --- | --- | --- |
| `GENOMELAB_ENV` | `development` (default) | Required `production` |
| `GENOMELAB_ORIGINS` | Ignored; existing four loopback origins retained | Required comma-separated exact HTTPS frontend origins, no path/trailing slash/ports/wildcards |
| `GENOMELAB_HOSTS` | Ignored; existing localhost hosts retained | Required comma-separated exact API DNS hostnames; include the Render hostname used for health checks and every approved custom hostname |
| `GENOMELAB_MAX_CONCURRENCY` | 2 | 2; allowed 1-8 |
| `GENOMELAB_BODY_TIMEOUT` | 10 seconds | 10 seconds; allowed >0 through 30 |
| `GENOMELAB_ANALYSIS_TIMEOUT` | 20 seconds | 20 seconds; allowed >0 through 25 |
| `GENOMELAB_GLOBAL_RATE` | Not enforced | 30 analysis attempts per rolling minute, process-wide; maximum 1000 |
| `GENOMELAB_CLIENT_RATE` | Not enforced | 10 analysis attempts per peer per rolling minute; no greater than global rate |
| `GENOMELAB_FORWARDED_ALLOW_IPS` | Empty | Empty: ignore forwarding headers. Only verified proxy IPs/CIDRs may be configured; `*`, `0.0.0.0/0` and `::/0` are rejected |
| `PORT` | 8000 | Render-assigned port; fallback 10000 |
| `VITE_GENOMELAB_API_URL` | Optional; default `http://127.0.0.1:8000` | Required exact approved HTTPS API origin. Missing, malformed or loopback settings fail the build and client initialization |

Production Origin strings must be canonical `https://hostname` values; control characters and even empty query/fragment markers are rejected. No real domains have been selected. `.example` addresses in CI and tests are reserved synthetic fixtures, never production defaults. Every actual build requires an explicit HTTPS API setting. `VITE_` values are public bundle configuration, never secrets. Vite reads `web/.env.local` during development; backend settings must be passed through the process environment (no implicit dotenv loading).

## Security and privacy behavior

The transport guard retains the 1 MiB actual streamed-byte limit, strict content types, duplicate-header rejection, exact origin/Host allowlists and generic error envelope. CORS is neither authentication nor abuse prevention; non-browser clients can supply any Origin or omit it. This endpoint is intentionally unauthenticated.

Analysis requests reserve an application slot before upload, have one absolute upload deadline, and are rejected with 503 when capacity is exhausted. Rates use a bounded rolling deque of peer addresses/timestamps only (up to the global-rate bound, expired on subsequent analysis requests after 60 seconds). No sequence, filename, FASTA header or body is stored in rate state. Health checks bypass analysis budgets but still require a trusted Host and Origin policy. Uvicorn also limits active connections/tasks to 32, backlog to 32, keep-alive to five seconds and graceful shutdown to 25 seconds. Run exactly one worker and one service instance: budgets are process-local and reset on restart. Shared NAT/proxy clients may share a client budget.

Analysis timeout returns 504 without returning a partial result. Python threads cannot safely be killed: timed-out/disconnected work retains its slot and temporary files until it really finishes. Cancellation in the browser stops waiting, not necessarily computation. The unchanged bounded engine is expected to finish promptly; a hung worker can exhaust capacity until restart. These controls limit application resource use; they are not DDoS protection, hard CPU isolation, fair scheduling or an uptime guarantee. Global analysis throttling does not protect the edge from connection floods or all malformed-traffic attacks. Review platform edge controls before unrestricted public launch.

The supported launcher disables access logs, server identity and exception trace logging. It must be used instead of a bare default `uvicorn` command. Error responses never echo input or tracebacks. Responses include no-store, nosniff, no-referrer, frame denial, restrictive API CSP, permissions policy and production HSTS. HTTPS is terminated by the hosting platform; the application does not trust forwarded scheme/host to decide authorization and does not generate redirects. Do not expose its HTTP listener outside Render's protected ingress.

Forwarded client addresses are ignored by default. Behind Render this can aggregate users under a proxy peer, conservatively throttling rather than trusting spoofable headers. Do not trust an IP range until the platform documents the exact immediate proxy peers and guarantees header sanitization and ingress isolation; otherwise keep the default and accept the shared-client limit. Before enabling trust, verify spoof resistance from the real public edge. No Cloudflare-to-Render IP assumption is made: Cloudflare Pages does not automatically proxy the separately addressed API.

FASTA still uses `TemporaryDirectory`, with cleanup after success/failure and after timed-out work completes. Deletion is ordinary unlinking, not secure erasure; crashes, paging, host-level inspection or backups can leave remnants. Raw DNA remains in request/process memory. The application creates no request/result database or content logs, but provider metadata logging, retention, location, access and contractual policies require review. Do not submit private/sensitive sequences to a public demonstration. No confidential-data assurance is made.

The build emits Cloudflare `_headers`: restrictive script/default/connect policies limited to self and the approved API, no framing/referrer, nosniff and disabled camera/microphone/geolocation. Inline styles remain allowed for existing React chart/composition geometry; inline scripts are not allowed. The browser smoke test applies the emitted policy. Vite preview alone does not apply Cloudflare `_headers`.

## Deployment procedure - future authorized stage only

1. Resolve release gates below, approve the exact source commit and choose real frontend/API HTTPS names. Retain the previous known-good artifacts and configuration. Approve any compute costs separately.
2. Backend: in Render create a Python web service from the reviewed repository/root, or review `render.yaml` before explicitly applying it. Applying a Blueprint creates resources even when auto-deploy is off. The supplied free plan is for evaluation; it is not a production-availability recommendation. No Blueprint was applied here.
3. Build: `python -m pip install ".[api]"`. Start: `python -m agrogenome_eval.serve`. Set `GENOMELAB_ENV=production`, required origin/host allowlists and the documented budgets. Leave forwarding trust empty until verified. Bind is `0.0.0.0:$PORT`, one worker. Health path is `/api/v1/health`. Choose a supported Python >=3.11 runtime and record the exact version/dependency resolution; CI uses 3.12, local tests use the existing workspace Python. Transitive dependencies are not locked by this milestone.
4. Render's edge must terminate TLS and redirect external HTTP. Confirm the actual health-check Host is included, that readiness is 200, and that unknown Host remains rejected. Do not add broad host bypasses to accommodate health checks. Auto-deploy remains off; deploy only reviewed commits manually after authorization.
5. Frontend: Cloudflare Pages project root `web`, build `npm run build`, output `dist`, Node 24, install from committed lockfile. Set the real `VITE_GENOMELAB_API_URL` for production. Ensure the Pages build checkout exposes repository public data to the build's data-integrity check (`../data` and `../docs`). Publish only `web/dist`, never the repository root, local QA, private evidence or environment files. Restrict production branch/build permissions. Do not automatically trust preview-subdomain wildcards; preview deployments need separate approved exact origins or remain disconnected from the production API.
6. Verify generated `_headers` is applied by Pages and its CSP connect-src names exactly the approved API. Rebuild whenever the API origin changes. No Pages Functions or Worker proxy is required.
7. Execute the public checklist and record actual URLs, CI runs, runtime, provider retention and budget settings. Only then assess release readiness.

Cloudflare now recommends Workers for new React projects; this preparation follows the explicitly requested Pages architecture. Confirm Pages project availability and policy at the deployment stage. See [build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/) and [static headers](https://developers.cloudflare.com/pages/configuration/headers/). Render startup/health/Blueprint fields were checked against the [Blueprint reference](https://render.com/docs/blueprint-spec), [deploy lifecycle](https://render.com/docs/deploys) and [health checks](https://render.com/docs/health-checks).

## Cost and hosting assumptions

No services or accounts were created and no charges incurred. Static Pages can fit its free tier for a small demonstration, subject to [current limits](https://developers.cloudflare.com/pages/platform/limits/). Render Free is evaluation-only: it spins down after 15 idle minutes, and wake-up can take about a minute, longer than the client's 4-second health and 30-second analysis deadlines. Retry after startup; do not silently lengthen or remove security timeouts. Free service hours/bandwidth/build quotas can suspend availability. Paid compute can avoid idle spin-down but requires separate budget approval; no fixed price or production SLA is promised. No database, persistent disk or paid rate-limit service is required for the limited single-instance demonstration. See [Render Free limits](https://render.com/docs/free).

## Rollback

Disable pending/automatic builds before rollback. In Pages Deployments select a retained known-good production deployment and choose rollback; preview builds are not rollback targets. Restore/rebuild the matching API origin configuration if needed. In Render choose the retained compatible successful deploy and roll back; verify configuration, required allowlists, health, and actual auto-deploy state afterward. Rollback is not data erasure and does not reverse provider logs or external side effects. No database migration is involved. Repeat the smoke checklist on both services and record which commits/configurations became live. See [Pages rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/) and [Render rollback](https://render.com/docs/rollbacks).

## Public smoke checklist

- HTTPS, approved certificate/domain, edge HTTP redirect, correct API host and health JSON, no server banner; inspect response security headers.
- Missing/invalid settings fail deployment; no localhost URL in the production client or CSP.
- All six pages, both themes, 390/768/1440 widths, immediate/settled navigation, keyboard/touch, no real overlap or external analytics requests.
- Exact approved CORS preflight succeeds; unrelated/null/preview origins and unknown hosts fail, with readable sanitized errors for approved origins.
- Synthetic `ACG` and one CRLF FASTA record exactly match direct Python results including floating-point GC and full complement strings; exported raw response is unchanged.
- Invalid DNA/multiple FASTA, >1 MiB declared and streamed bodies, upload deadline, concurrent busy response, rate exhaustion/recovery and health under load behave as documented. Use staging for destructive/load scenarios.
- Verify peer-IP attribution and spoofed forwarding cannot evade budgets; if attribution is unknown, retain conservative shared-peer throttling.
- Verify provider logs contain no bodies or sequence content and record metadata retention policy. Confirm FASTA cleanup and no persistent disk/content storage.
- Verify cold-start behavior, generic timeout errors, cancellation messaging and rollback on the actual services.

## Remaining launch gates

Real URLs and allowlist values; top-level software-license decision (none added); owner-approved public privacy/retention policy; real edge TLS/proxy/health-Host checks; measured host resource capacity and acceptable shared-proxy throttling; platform abuse controls for the intended traffic; dependency-lock/security review and runtime pin; browser/screen-reader coverage beyond automated Chromium; final CI and explicit publication/deployment authorization. This is PR preparation, not approval to host sensitive data or an assertion of production certification.


## Local validation and reproduction

From the repository root (PowerShell), after installing existing API/dev dependencies:

```powershell
New-Item -ItemType Directory -Force tmp/milestone10b | Out-Null
.venv\Scripts\python.exe -m pytest -q --basetemp=tmp/milestone10b/pytest-review
cd web
npm.cmd ci
npm.cmd test
$env:VITE_GENOMELAB_API_URL = "https://api.genomelab.example" # isolated tests only
npm.cmd run build
$env:STUDIO_BROWSER_CHANNEL = "bundled"
$env:STUDIO_SCREENSHOT_DIR = "../tmp/milestone10b/browser-review"
npm.cmd run test:browser
node scripts/production-smoke.mjs
```

The production smoke script intercepts reserved HTTPS addresses locally and starts a real FastAPI process on an ephemeral loopback port using production policy. It applies the generated Pages CSP, checks accurate hosted privacy text, DNA at 3 and 50,000 bases and CRLF FASTA exports against direct Python engine calls, invalid input, no implicit analysis, no storage, no unexpected requests, no server logs and an axe result scan. It stops its own process afterward. It does not verify live provider TLS, proxy metadata, DNS, health routing, retention or costs. On Linux it discovers `.venv/bin/python`; `GENOMELAB_PYTHON` can select another installed project interpreter.

Initial implementation results (before the final security review): 736 Python tests (703 existing + 33 new) passed in 171.84 seconds, with the existing Starlette/httpx deprecation and pytest-cache warnings. All 90 frontend tests (74 existing + 16 configuration cases) passed. TypeScript, production build, public aggregates/120 prompts/six source hashes and eight runtime license notices passed. An actual production build without the API setting failed closed as intended. Production-style HTTP smoke, emitted-CSP/real-API browser smoke and exact scientific parity passed. Browser final results are recorded under ignored `tmp/milestone10b/browser-final/`.

The Render file validates against the complete current official JSON Schema (Draft 2020-12), with the review snapshot recorded under ignored `tmp/milestone10b/final-release-review/render.schema.json`. Earlier direct download failures were overcome by retrieving the complete official schema through the documentation tool and verifying overlapping indexed source lines before JSON parsing. No Render CLI, account-specific validation or live deployment was used; platform acceptance remains a deployment-stage check. Temporary schema-validation libraries remain only under ignored `tmp/milestone10b/validation-deps`, not in application dependencies.

Early local iterations caught a TypeScript string/typing mistake, two local-message expectations and remaining hosted/local labels; they were corrected and the affected validations rerun. An initial pytest invocation needed the new parent basetemp directory created. The smoke harness also needed an HTTP client that preserves a custom Host during loopback routing. No scientific calculation or accessibility rule was changed to resolve these failures.

Final browser rerun on the final production bundle: all six pages at 1440/768/390px in both themes passed; 108 axe scans, 42 normal-text contrast pairs, 24 immediate/settled navigation cases and three complete browser flows passed with zero violations. The emitted-CSP/real-API smoke also passed after checking complete FASTA export parity. Exact candidate paths and local hashes are recorded in ignored `tmp/milestone10b/local-review.json`. No staging, commit, push, merge or deployment was performed.


## Final security-review clarifications

The review rejected malformed Origin values that Python URL parsing otherwise normalizes or tolerates, and universal IPv4/IPv6 proxy CIDRs that would effectively trust every peer. Forwarding remains disabled by default. Regression coverage exercises the actual Uvicorn proxy middleware with untrusted peers and a trusted proxy carrying attacker-supplied left-hand forwarding prefixes; the rightmost untrusted client retains one rate budget. These are configuration hardening corrections, not claims that the shipped empty proxy setting was already bypassable.

Hosted availability messages now explain that Render Free startup may take about a minute. Both HTTP-503 and HTTP-200 HTML loading pages produce no scientific result and show retry guidance, including when an earlier health result is stale. A virtual 70-second interval verifies no automatic health polling or DNA resubmission. Check Again sends only a health GET; Analyze must be explicitly activated to resend input. Real hosted timing and provider error-page details remain unverified.

The strict default API CSP also prevents the development `/docs` page from loading its CDN Swagger scripts. `/openapi.json` remains usable locally, and production exposes neither route. This development-only documentation-UI limitation is recorded for follow-up; the production CSP was not relaxed to allow external scripts. Frontend local development and scientific API calls remain supported.

Python dependency ranges and transitive dependencies remain unlocked, and the Render template does not select an exact Python patch. Record/pin and security-review the production resolution before deployment; `pip check` passing is not a vulnerability audit or reproducibility guarantee. Frontend dependencies retain the unchanged npm lockfile and `npm ci` workflow. The final independent release-review manifest, exact new test totals and PR draft are under ignored `tmp/milestone10b/final-release-review/`; initial implementation records above are historical.
