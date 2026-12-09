# GenomeLab API

The existing 1.0 request/success envelopes and validated scientific engine are unchanged.
Milestone 10B adds explicit production configuration, bounded transport/analysis work,
rate limits and deployment preparation. Start with [production-readiness.md](production-readiness.md)
for current configuration, security limitations and deployment gates. The supported launcher is
`python -m agrogenome_eval.serve`; `python -m agrogenome_eval.api` remains supported for local development.

New operational errors retain `{ "error": { "code": string, "message": string } }`:
408 `request_timeout`, 429 `rate_limited` (Retry-After: 60), 503 `busy`
(Retry-After: 1), 504 `analysis_timeout`. Infrastructure-level rejections may
use provider/server error pages; clients continue treating them as generic failures.
Production disables public `/docs` and `/openapi.json`; development retains the raw schema.
The development `/docs` route is present, but the strict API CSP blocks its CDN-backed
Swagger UI assets; use `/openapi.json` until a separately reviewed documentation-UI solution.

The following Milestone 09 record describes the original local-only adapter and
its validation. Its statements about missing controls are historical, superseded
by the production guide; the scientific validation and versioned envelopes remain applicable.

---

# GenomeLab API: local development prototype

This adapter calls the unchanged `analyze_sequence` and `analyze_fasta` functions.
It is for small synthetic or locally controlled records, not public deployment.
The scientific engine remains `agrogenome-eval` 0.1.0; API schema version is 1.0.

## Install and run (PowerShell)

From the repository root, using Python >=3.10:

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -e ".[api,dev]"
.venv\Scripts\python.exe -m agrogenome_eval.api
```

The supported launcher binds `127.0.0.1:8000`, disables access logging and
suppresses server exception logging, which could otherwise reveal private paths.
Do not use a public bind, proxy, tunnel, debug mode, or production deployment.
Stop with Ctrl+C. Interactive schemas: http://127.0.0.1:8000/docs ; the complete
machine-readable request/response schemas are at `/openapi.json`.

Validated on Python 3.14.7 with direct dependency versions: FastAPI 0.165.2, Uvicorn 0.56.0,
HTTPX 0.28.1. To reproduce those direct versions after installation:

```powershell
.venv\Scripts\python.exe -m pip install fastapi==0.165.2 uvicorn==0.56.0 httpx==0.28.1
.venv\Scripts\python.exe -m pip check
.venv\Scripts\python.exe -m pytest tests/test_api.py -q
.venv\Scripts\python.exe -m pytest -q
```

The exact-version reproduction command above targets Python >=3.11. On Python 3.10, use the optional-group installation command, which resolves compatible releases; Python 3.10 has not been executed locally. These commands do not lock transitive dependencies. Biopython's existing package
constraint is unchanged. No formatter, linter or type checker is configured.

## HTTP contract

All request bodies, including JSON, have a **1,048,576 byte (1 MiB)** maximum.
JSON envelope bytes count toward the limit. Declared lengths are checked before
reading; actual streamed bytes are bounded even without Content-Length or with
an understated length. Oversized bodies never reach JSON/scientific processing.
Compressed content is unsupported. Non-success responses contain only an `error`
object, never a scientific `result`.

| Method and path | Request | Success |
| --- | --- | --- |
| GET `/api/v1/health` | No body | `{"status":"ok","api_version":"1.0"}` |
| POST `/api/v1/genomelab/analyze-dna` | `application/json`; exactly `{"sequence": string}` | DNA envelope below |
| POST `/api/v1/genomelab/analyze-fasta` | `application/octet-stream`; raw bytes of one UTF-8 FASTA file | FASTA envelope below |

The DNA field is strictly a string; extra fields (including filesystem paths)
are rejected. FASTA accepts file bytes, not multipart form data or a path.
Scientific results are uppercase; original GC floating-point values are retained.

```powershell
curl.exe http://127.0.0.1:8000/api/v1/health
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/v1/genomelab/analyze-dna -ContentType application/json -Body '{"sequence":"AAGC"}'
curl.exe -H "Content-Type: application/octet-stream" --data-binary "@sample.fa" http://127.0.0.1:8000/api/v1/genomelab/analyze-fasta
```

DNA response (all fields required):

```json
{
  "api_schema_version": "1.0",
  "input_mode": "dna",
  "engine_version": "0.1.0",
  "scientific_limitations": [
    "Unambiguous A/C/G/T DNA only; exactly one record for FASTA.",
    "Descriptive sequence facts only; no species, phenotype, function, or clinical inference.",
    "Complement retains input order (3-prime to 5-prime); reverse complement is 5-prime to 3-prime."
  ],
  "result": {
    "sequence": "AAGC",
    "length": 4,
    "nucleotide_counts": {"A": 2, "T": 0, "G": 1, "C": 1},
    "gc_percentage": 50.0,
    "complement": "TTCG",
    "reverse_complement": "GCTT"
  }
}
```

`api_schema_version` and `input_mode` are literal strings. `engine_version` is the
installed package version. `scientific_limitations` is an array of strings.
The `result` fields are string, integer, mapping of A/T/G/C to integer counts,
number, string, and string respectively. FASTA uses the same envelope with
`input_mode: "fasta"`; its result adds required string fields `record_id` and
`description`, retaining the engine's exact identifier and description spacing.
For `>id_1  synthetic` followed by `AAGC`, these are `id_1` and `id_1  synthetic`.

Errors always have this exact structure (code and message are strings):

```json
{"error":{"code":"invalid_dna","message":"DNA must be nonempty A/C/G/T only, without whitespace."}}
```

| Status | Codes / meaning |
| --- | --- |
| 400 | `invalid_host`, `invalid_length`, or `http_error` (including undecodable JSON bytes) |
| 403 | `forbidden_origin` |
| 413 | `body_too_large` |
| 415 | `unsupported_media_type` (missing/wrong media type or encoded body) |
| 422 | `invalid_request` (JSON syntax/schema), `invalid_dna`, `invalid_fasta` |
| 404 / 405 | `http_error` for unknown routes / unsupported methods |
| 500 | `internal_error`; generic message, no internal exception details |

Validation errors never echo request bodies or filesystem paths. FASTA validation
messages are deliberately generic to avoid disclosing uploaded headers/content.

## Scientific scope and privacy

Raw DNA accepts only nonempty A/C/G/T, case-insensitive, without whitespace.
RNA U, ambiguous IUPAC bases, gaps, symbols and whitespace are rejected, never
trimmed or repaired. FASTA requires exactly one header in column one with an
immediately following identifier. Multiline DNA, LF/CRLF/CR endings and blank
space/tab-only lines are supported. Sequence-line whitespace and malformed
headers are rejected. UTF-8 is required. Description spacing is preserved.

All calculations delegate to the validated engine, including nucleotide counts,
length, GC percentage, complement and reverse complement. No species, phenotype,
function, disease, variant effect or crop trait is inferred. Complement retains
input order; reverse complement reverses it. GC values are not display-rounded.

There is no database, application content logging, authentication, external API,
or configured telemetry exporter. Raw DNA stays in process memory. FASTA uses a
server-named file in an OS temporary directory, closed before engine access and
removed through a context manager after success or failure. No client path or
filename is accepted. Deletion is ordinary filesystem deletion, not secure erasure;
process termination, machine crashes, OS paging, or backups can leave remnants.

CORS permits only `http://localhost:5173`, `http://127.0.0.1:5173`, and the same
hosts on port 8000; no wildcard or credentialed CORS. Independently, the guard
rejects other/null Origin values, cross-site browser requests without Origin,
and Host values other than localhost/127.0.0.1 on port 8000 (or without a port).
JSON/octet-stream media types prevent browser form submissions. CLI requests
without Origin are allowed. These are local browser protections, not authentication:
other local processes can call the API. Do not grant an untrusted app a trusted
origin. The 1 MiB bound is per request; there is no aggregate concurrency, CPU,
rate or connection-timeout budget in the adapter.

## Frontend integration (Milestone 09 Step 3)

After review, connect the GenomeLab interface to these versioned endpoints using
JSON for DNA and raw file bytes for FASTA. Display API errors separately from
results, preserve metadata and unrounded scientific values, and disclose the
local-only scope and limitations. Add frontend integration tests. No React or
BioEval Studio page changes are part of this step.

Step 3 status: the Studio's `#genomelab` page now uses these endpoints, with no
change to this adapter or its origin policy. See `web/README.md` ("GenomeLab and
the local API") for the client contract, privacy behavior and test commands.

Implementation references: [FastAPI error handling](https://fastapi.tiangolo.com/tutorial/handling-errors/)
and [Starlette middleware](https://www.starlette.io/middleware/).

## Validation record — 2026-12-09

- Expected branch confirmed: `feature/genomelab-studio-v01`.
- Starting HEAD confirmed: `e05969cb1836fa50ca5c11ce69637dfd0b57a318`.
- API suite: **72 passed**. Final focused run: 5.84 seconds.
- Complete Python suite: **703 passed**, 1 warning, 177.27 seconds; this includes
  **631 existing tests** and 72 API tests. After the last CORS error-header and
  optional-test-import refinements, the focused 72 API tests also passed.
- The warning is Starlette's deprecation notice for its HTTPX test-client backend;
  it does not affect current test outcomes. Migration should be reviewed later.
- Successful DNA results match `analyze_sequence` by exact dictionary equality,
  including non-rounded GC values, zero counts, and strand orientation. FASTA
  results match `analyze_fasta` by exact equality across LF, CRLF and CR endings,
  multiline input, blank lines and preserved description spacing.
- Invalid inputs, content types, request schemas, origin/host restrictions,
  declared and streamed oversized bodies, exact FASTA size boundary, no content
  logging/persistence, and cleanup after validation, analysis and write failures
  were exercised. Allowed development origins can read transport errors.
- `python -m compileall -q src/agrogenome_eval`, `python -m pip check`, and
  `git diff --check` passed. No configured static/type checker was found.
- A real server process passed loopback health and DNA parity smoke checks;
  it emitted no stdout/stderr and was stopped after verification.
- Git comparison with starting HEAD shows no changes to tracked original files
  under `src`, `tests`, `data`, `web`, `docs`, or `README.md`. Thus the scientific
  engine/tests, CDS, transcript variants, BioEval, evidence and five Studio pages
  remain unchanged. New API files are additions, outside that tracked-file check.
  Private evidence was not modified. The pre-existing untracked `workflows/`
  directory was left untouched.
- Created: `src/agrogenome_eval/api.py`, `tests/test_api.py`, this guide.
  Modified: `pyproject.toml` (optional API group),
  `.github/workflows/python-tests.yml` (install API extras in Python CI).
- Python 3.10 dependency resolution was checked using pip's dry-run target;
  runtime tests were executed only on Python 3.14.7. CI remains Python 3.12.
- Remaining limits: no authentication or aggregate concurrency/rate budget,
  ordinary temporary-file deletion, unlocked transitive dependencies, and the
  test-client deprecation warning. Keep this service local.
- Recommendation: review this contract and validation record, then proceed to
  Step 3 frontend integration and frontend/API error handling tests.
- No commit, push, merge, pull request, deployment, or React work was performed.
