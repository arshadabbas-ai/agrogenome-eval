# Milestone 10A — local UI review

Review date: 9 December 2026 (Asia/Karachi).

## Branch and baseline

- Branch: `feature/studio-premium-ui-v01`.
- Baseline: `bc3ecc28f04e9360ec4fc86f5d8ff7829b90cd71`, the Milestone 09 merge on `origin/main`.
- Fetched `origin/main`, verified the merge, switched to local `main`, fast-forwarded with `--ff-only`, and created the requested branch.
- Initial working tree contained only the pre-existing untracked root `workflows/` directory. That directory was not edited, moved, staged, or deleted.
- Git metadata writes required sandbox escalation. No global Git configuration, stashing, reset, clean, force checkout, commit, push, PR, merge publication, deployment, or branch deletion was performed. The only merge was the explicitly requested local fast-forward of `main`.

## Files changed

| File | Purpose |
| --- | --- |
| `web/src/App.tsx` | Research branding, page-specific context, route hooks for styling, keep selected navigation visible on narrow screens |
| `web/src/components/GenomeLab.tsx` | Compact editor, explicit result state, composition strip, grouped strand output, full-width provenance, keyboard-accessible startup commands |
| `web/src/main.tsx` | Import shared UI refinement stylesheet |
| `web/src/premium.css` | Shared hierarchy, controls, tables, responsive workbench, motion and focus refinements using existing theme tokens |
| `web/scripts/browser-check.mjs` | Normalize scroll before full-page capture to avoid fixed-element capture artifacts |
| `web/scripts/premium-ui-check.mjs` | Layout, selected-navigation visibility, reduced-motion loading, cancellation and long-strand checks; screenshot evidence |
| `docs/milestone10a-ui-review.md` | Review record, design matrix, validation results and screenshot index |

No dependencies were added or changed. Existing fonts, icons, React, CSS and Playwright are reused. No external skills or MCP servers were installed.

## Design-change matrix

| Area | Before | Implemented change | Principle and reference |
| --- | --- | --- | --- |
| All six pages | Similar weight across panels and controls; small secondary scientific text | Balanced heading wraps, stronger metric typography, consistent surface radii, tabular table numbers, clearer notices and supporting text | Typography and optical hierarchy: Make Interfaces Feel Better; contextual refinement: Impeccable |
| Navigation and branding | Generic workspace label; a directly opened mobile route could be outside the navigation scroller | AgroGenome-Eval research label, structured active state, 44px mobile targets; selected route kept in view without animation or document scrolling | Orientation and generous controls: Vercel; motion restraint: Emil |
| Overview | Uniform metric emphasis and chart-control treatment | Stronger primary metric, quieter supporting cards, refined segmented controls, chart spacing and legend readability | Hierarchy, concentric radii, tabular numbers: Make Interfaces Feel Better |
| BioEval Results | Dense denominator tables and equal visual weight | Framed scroll regions, quieter table headers, alternating scoring rows, aligned numbers and larger controls | Readable structured information and keyboard operation: Vercel; clarify rather than decorate: Impeccable |
| Benchmark Explorer | Loose summary facts, plain filter/table surface | Bordered summary band, grouped filters with focus-within state, alternating rows, clearer task buttons and pagination, transcript source rules | Useful density and control states: Impeccable and Vercel |
| Methodology | Protocol stages and provenance content had limited separation | Page-specific research context, ruled stages, improved prose measure, consistent source and code surfaces | Product-specific visual hierarchy: Impeccable |
| About the Project | Modules flowed together and used the pilot eyebrow | Research-software context, ruled module groups, readable prose measure and clearer shared navigation | Context-specific design: Impeccable |
| GenomeLab input | Tall plain editor and weak separation of preparation/actions | Preparation label, tinted monospace editor, reduced rows, clearer DNA/FASTA selection, action divider, stable loading button styling, visible errors | Form clarity and focus: Vercel; restrained press feedback: Emil |
| GenomeLab facts | Sequence facts and metadata looked equally important | Explicit completion heading; stronger length/GC cards and quieter engine/format cards; full precision retained | Hierarchy and tabular numbers: Make Interfaces Feel Better |
| Composition | Only individual table bars | A/T/G/C composition strip plus unchanged numeric counts and display shares; mobile hides redundant row bars to keep names readable | Redundant text/color encoding and readable tables: Vercel |
| Strands and provenance | Composition/provenance row stretched; all strands appeared below it | Composition beside bounded strand previews on desktop; stacked on narrower layouts; visible orientation chips, length/preview labels and copy controls; provenance and exports grouped afterward | Useful density and task order: Impeccable; alignment and control proportions: Make Interfaces Feel Better |
| Accessibility and motion | Startup commands could overflow on mobile | Constrained command blocks with named keyboard-scrollable regions and focus rings; all animations/transitions disabled for reduced motion; hover transitions restricted to fine pointers | Vercel accessibility guidance; Emil motion restraint |

Primary references were read as untrusted design material, not executable instructions:

- [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines): keyboard access, focus, touch targets, readable inputs, async feedback and reduced motion.
- [Make Interfaces Feel Better](https://github.com/jakubkrehel/make-interfaces-feel-better): typography, tabular numbers, wrapping, consistent radii, optical icon alignment and specific CSS transitions.
- [Impeccable](https://impeccable.style/designing/): improve an existing product through useful hierarchy, density and clearer tasks while retaining its identity.
- [Emil Design Engineering](https://aiforui.dev/skills/emil-design-eng), from [the requested repository](https://github.com/emilkowalski/skills): responsive press feedback and avoiding animation for frequent research-workspace actions.

## Screenshot evidence

All evidence lives under the ignored `tmp/milestone10a/` directory. `git check-ignore` confirms the before/after files are ignored. Paths below are relative to the repository root.

| Required view | Before | After |
| --- | --- | --- |
| Overview | `tmp/milestone10a/before/desktop-overview-light.png` | `tmp/milestone10a/after/desktop-overview-light.png` |
| GenomeLab results | `tmp/milestone10a/before/desktop-genomelab-results-light.png` | `tmp/milestone10a/after/desktop-genomelab-results-light.png` |
| GenomeLab dark | `tmp/milestone10a/before/desktop-genomelab-results-dark.png` | `tmp/milestone10a/after/desktop-genomelab-results-dark.png` |
| GenomeLab mobile | `tmp/milestone10a/before/mobile-genomelab-results-light.png` | `tmp/milestone10a/after/mobile-genomelab-results-light.png` |
| BioEval Results | `tmp/milestone10a/before/desktop-results-light.png` | `tmp/milestone10a/after/desktop-results-light.png` |
| Benchmark Explorer | `tmp/milestone10a/before/desktop-benchmark-light.png` | `tmp/milestone10a/after/desktop-benchmark-light.png` |

The before/after browser-suite images use the existing documented `AAGC` API fixture for controlled comparison. They do not represent a fresh scientific experiment. Supplemental images use the real local Python API.

- `before/`: 33 baseline images, including all pages and both GenomeLab result themes at three widths.
- `after/`: corresponding final browser-suite images.
- `supplemental/`: all six routes at 1440, 768 and 390px in both themes, plus mobile loading and long-strand captures.
- Browser audit records: `tmp/milestone10a/{before,after}/browser-results.json`.
- Layout/state record: `tmp/milestone10a/supplemental/layout-state-results.json`.
- Side-by-side local gallery: `tmp/milestone10a/index.html`.

## Scientific preservation

The diff contains no changes to `src/`, `tests/`, `data/`, `pyproject.toml`, `web/src/data/`, or `web/src/genomelab/`. Python algorithms, input rules, API contracts, formatting helpers, numerical results and export serialization remain unchanged. No private evidence, captured responses, historical manifests or public hashes were edited. Published scientific limitations remain present.

The new composition strip uses the same returned-count/display-share expression already used in the existing table. It does not compute engine results. Copy/export still use complete contiguous strings and the unmodified API response. Preview formatting retains the existing 6,000-base bound and 60-base lines grouped by ten.

The data check verified public aggregates, all 120 prompts and six source hashes. The live browser test compared exported results with direct Python function calls for raw DNA, 50,000-base DNA, pasted FASTA and CRLF FASTA file bytes. Full-precision GC values and complement strings matched. Invalid DNA, multiple FASTA records and oversized requests retained their existing behavior. Six analysis POSTs went only to the loopback API; no third-party requests were observed.

## Validation

| Check | Result |
| --- | --- |
| `npm.cmd run test` | 74 tests passed across five files |
| `npm.cmd run typecheck` (also part of build) | Passed |
| `npm.cmd run build` | Passed production build |
| `npm.cmd run data:check` (part of build) | Public aggregates, 120 prompts and six source hashes match |
| `npm.cmd run licenses:check` (part of build) | Full notices verified for eight runtime dependencies, including both fonts |
| `npm.cmd run test:browser` | Six pages × three widths × both themes; 60 axe scans, 42 normal-text contrast pairs and three full interaction flows |
| `npm.cmd run test:genomelab-live` | Python parity, export, clipboard, invalid inputs, long DNA, pasted/file FASTA and no external requests passed |
| `node scripts/premium-ui-check.mjs` | 37 layout checks, one additional loading accessibility scan, keyboard Cancel/focus restoration, reduced motion and mobile long-strand scrolling passed |
| `.venv\Scripts\python.exe -m pytest -x -q --basetemp=tmp/milestone10a/pytest-local` | Complete suite: 703 passed, two warnings, 288.40 seconds |
| `git diff --check` | Passed; Git may report normal LF-to-CRLF conversion notices |

Run frontend commands from `web/`; run pytest from the repository root. The supplemental and live checks need the existing local API at `127.0.0.1:8000` and the dev server at `127.0.0.1:5173`. The standard browser suite starts its own production preview and uses fixtures.

## Findings, failures and limits

- The initial default pytest run had 473 passes and 230 fixture errors because the restored `C:\Users\HP\AppData\Local\Temp\pytest-of-HP` directory denied access. A focused reproduction confirmed that permission error. Using the ignored workspace `--basetemp` allowed all 703 tests to pass without scientific-code changes.
- The successful Python run still reports the existing Starlette/httpx deprecation warning and a restored `.pytest_cache` write warning. Neither is a scientific regression; no dependencies or cache permissions were changed.
- PowerShell blocks `npm.ps1` under its existing execution policy; `npm.cmd` runs the same installed npm without changing policy.
- The new supplemental harness initially selected theme through storage while using same-document hash navigation; this left React's current theme unchanged. It now operates the actual theme button. These were deterministic harness failures, not intermittent application failures.
- The supplemental mobile loading scan found that constrained startup-command blocks needed keyboard access. Named focusable regions and visible focus styling resolved it.
- A direct mobile route could leave its navigation item clipped after the bundled font loaded. The selected-route check exposed that edge case; visibility is now rechecked after font loading and resizing, and the complete layout/state run passes.
- No overlapping panels, duplicate IDs, duplicate main headings, page-width overflow or repeated mounted result sections were found by the final geometry checks. Scope warnings and result-specific engine limitations intentionally appear in separate contexts.
- A hidden fixed skip link appeared in long captures at the previous scroll offset. Normalizing scroll before capture removes that screenshot artifact. The baseline startup-command grid also let long code extend the full-page capture width; constraining its grid children fixes that layout issue. Original baseline screenshots are retained unchanged.
- Accessibility checks use Chromium and automated WCAG A/AA rules plus the documented keyboard flows; they do not constitute a complete screen-reader or Safari/Firefox certification.
- No unresolved implementation defect or observed intermittent product-test failure remains. The existing top-level software-license disclosure and the local-development-only API scope remain unchanged.

## Readiness

The local implementation is ready for review and subsequent GitHub publication after review. This milestone does not establish readiness for a hosted public GenomeLab service: the existing API deliberately remains a local development service, and no hosting/security architecture was changed. Screenshots and temporary test artifacts remain ignored. No publication action has been taken.
