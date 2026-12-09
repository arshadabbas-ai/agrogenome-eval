// Opt-in end-to-end check of GenomeLab against the real local FastAPI service.
// Not part of CI. Requires, from the repository root:
//   .venv\Scripts\python.exe -m agrogenome_eval.api      (127.0.0.1:8000)
//   cd web; npm run dev                                   (127.0.0.1:5173)
// Then: npm run test:genomelab-live
// Each UI result is compared with direct calls to the unchanged Python
// functions analyze_sequence / analyze_fasta using the same input.
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const studio = process.env.GENOMELAB_STUDIO_URL ?? "http://127.0.0.1:5173";
const api = "http://127.0.0.1:8000";
const python =
  process.env.GENOMELAB_PYTHON ??
  [resolve("../.venv/Scripts/python.exe"), resolve("../.venv/bin/python")].find(
    existsSync,
  );
if (!python) throw new Error("Set GENOMELAB_PYTHON to the project's Python.");

for (const [name, url] of [
  ["GenomeLab API", `${api}/api/v1/health`],
  ["Studio dev server", studio],
]) {
  try {
    if (!(await fetch(url)).ok) throw new Error(`HTTP error from ${url}`);
  } catch {
    throw new Error(`${name} is not running at ${url}. See this script's header.`);
  }
}

/** Ground truth straight from the Python engine, bypassing the API. */
function engine(kind, bytes) {
  const code = `
import json, sys, tempfile, os
from agrogenome_eval.sequence_analysis import analyze_sequence, analyze_fasta
kind = sys.argv[1]; data = sys.stdin.buffer.read()
if kind == "dna":
    result = analyze_sequence(data.decode("utf-8"))
else:
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "r.fa"); open(p, "wb").write(data)
        result = analyze_fasta(p)
print(json.dumps({"result": result, "gc_literal": json.dumps(result["gc_percentage"])}))
`;
  return JSON.parse(
    execFileSync(python, ["-c", code, kind], { input: bytes }).toString("utf8"),
  );
}

let seed = 20261209;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const longSequence = Array.from({ length: 50_000 }, () => "ACGT"[Math.floor(random() * 4)]).join("");

const browser = await chromium.launch({
  ...(process.env.STUDIO_BROWSER_CHANNEL === "bundled" ? {} : { channel: "chrome" }),
  headless: true,
});
const report = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const foreign = [];
  const posts = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith(studio) && !url.startsWith(api))
      foreign.push(url);
    if (url.startsWith(api) && request.method() === "POST") posts.push(url);
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${studio}/#genomelab`);
  await expect(page.getByText("Local API connected · v1.0")).toBeVisible();
  expect(posts, "No POST before Analyze").toEqual([]);

  const analyzeButton = page.getByRole("button", { name: "Analyze", exact: true });
  const results = page.getByTestId("genomelab-results");
  async function exported() {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export JSON" }).click(),
    ]);
    return JSON.parse(await readFile(await download.path(), "utf8"));
  }
  async function check(label, kind, bytes, mode) {
    const truth = engine(kind, bytes);
    await expect(results).toBeVisible();
    const doc = await exported();
    expect(doc.api_response.input_mode).toBe(mode);
    expect(doc.api_response.result, `${label}: parity with Python`).toEqual(truth.result);
    await expect(results.locator(".metric.highlight p")).toHaveText(
      `Full precision: ${truth.gc_literal}`,
    );
    await expect(results.locator(".metric").first().locator("strong")).toHaveText(
      truth.result.length.toLocaleString("en-US"),
    );
    report.push(`${label}: PASS (length ${truth.result.length}, GC ${truth.gc_literal})`);
  }

  // 1. Raw DNA, mixed case with outer whitespace (trimmed before sending).
  const input = page.getByRole("textbox", { name: "DNA sequence" });
  await input.fill("  acgtTGCAaggcCCGA \n");
  await analyzeButton.click();
  await check("Raw DNA", "dna", Buffer.from("acgtTGCAaggcCCGA"), "dna");
  await page.getByRole("button", { name: "Copy Reverse Complement" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    engine("dna", Buffer.from("acgtTGCAaggcCCGA")).result.reverse_complement,
  );
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id), "axe on live results").toEqual([]);
  report.push("Copy reverse complement and axe scan on live result: PASS");

  // 2. Invalid DNA is rejected by the engine.
  await input.fill("ACGN");
  await analyzeButton.click();
  await expect(page.getByRole("alert")).toContainText("invalid_dna");
  await expect(results).toHaveCount(0);
  report.push("Invalid DNA (ACGN) → invalid_dna, no result: PASS");

  // 3. Long sequence: parity and display truncation.
  await input.fill(longSequence);
  await analyzeButton.click();
  await check("50,000-base DNA", "dna", Buffer.from(longSequence), "dna");
  await expect(results.getByText(/Showing positions 1–6,000 of 50,000/).first()).toBeVisible();

  // 4. Pasted FASTA with multi-line sequence and preserved description spacing.
  await page.getByRole("radio", { name: "FASTA (one record)" }).check();
  const fastaBox = page.getByRole("textbox", { name: "FASTA record" });
  const pasted = ">chr_demo  two  spaces\nACGTAC\n\nGGCCTA\n";
  await fastaBox.fill(pasted);
  await analyzeButton.click();
  await check("Pasted FASTA", "fasta", Buffer.from(pasted), "fasta");

  // 5. FASTA file with CRLF endings, sent as raw bytes.
  const fileBytes = Buffer.from(">file_rec sample\r\nacgt\r\nTTGA\r\n");
  await page.getByRole("button", { name: "Clear" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "record.fa",
    mimeType: "text/plain",
    buffer: fileBytes,
  });
  await expect(page.getByText("record.fa", { exact: true })).toBeVisible();
  await analyzeButton.click();
  await check("FASTA file (CRLF)", "fasta", fileBytes, "fasta");

  // 6. Multi-record FASTA is rejected.
  await page.getByRole("button", { name: "Remove File" }).click();
  await fastaBox.fill(">a\nAC\n>b\nGT\n");
  await analyzeButton.click();
  await expect(page.getByRole("alert")).toContainText("invalid_fasta");
  report.push("Two-record FASTA → invalid_fasta: PASS");

  // 7. Oversized input never leaves the browser.
  const before = posts.length;
  await page.getByRole("radio", { name: "Raw DNA" }).check();
  await input.evaluate((element) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set;
    setter.call(element, "A".repeat(1024 * 1024));
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await analyzeButton.click();
  await expect(page.getByRole("alert")).toContainText("1,048,576");
  expect(posts.length).toBe(before);
  report.push("Oversized DNA stopped before sending: PASS");

  expect(page.url()).not.toMatch(/acgt/i);
  expect(foreign, "No third-party requests").toEqual([]);
  expect(errors, "No page errors").toEqual([]);
  report.push(`Analysis POSTs to loopback API: ${posts.length}; third-party requests: 0`);
  await context.close();
} finally {
  await browser.close();
}
console.log(report.join("\n"));
