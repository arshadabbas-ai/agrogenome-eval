// Reserved HTTPS origins are intercepted locally; no cloud resources or DNS.
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { spawn, execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, sep, extname } from "node:path";
import { createServer } from "node:net";
import { get } from "node:http";

const api = process.env.VITE_GENOMELAB_API_URL;
if (api !== "https://api.genomelab.example") throw new Error("Build with the reserved smoke-test API origin first.");
const studio = "https://studio.genomelab.example", root = resolve("dist");
const python = process.env.GENOMELAB_PYTHON ?? [resolve("../.venv/Scripts/python.exe"), resolve("../.venv/bin/python")].find(existsSync);
if (!python) throw new Error("Set GENOMELAB_PYTHON to the project Python with API dependencies.");
const socket = createServer();
await new Promise((done) => socket.listen(0, "127.0.0.1", done));
const port = socket.address().port;
await new Promise((done) => socket.close(done));
const code = "from agrogenome_eval.api import app; from agrogenome_eval.api_security import Settings; from agrogenome_eval.serve import server_options; import uvicorn; opts=server_options(Settings.from_env()); opts['host']='127.0.0.1'; uvicorn.run(app, **opts)";
const backend = spawn(python, ["-c", code], { cwd: resolve(".."), windowsHide: true,
  env: { ...process.env, GENOMELAB_ENV: "production", GENOMELAB_ORIGINS: studio,
    GENOMELAB_HOSTS: "api.genomelab.example", GENOMELAB_FORWARDED_ALLOW_IPS: "", PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "", browser;
backend.stdout.on("data", (data) => logs += data);
backend.stderr.on("data", (data) => logs += data);
try {
  const local = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      const status = await new Promise((done, reject) => {
        get(local + "/api/v1/health", { headers: { Host: "api.genomelab.example" } }, (response) => {
          response.resume(); done(response.statusCode);
        }).on("error", reject);
      });
      if (status === 200) break;
    } catch {}
    if (i === 99) throw new Error("Local API readiness failed");
    await new Promise((done) => setTimeout(done, 50));
  }
  const headers = Object.fromEntries((await readFile(resolve(root, "_headers"), "utf8")).split("\n")
    .filter((line) => line.startsWith("  ")).map((line) => {
      const colon = line.indexOf(":"); return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }));
  expect(headers["Content-Security-Policy"]).toContain(`connect-src 'self' ${api}`);
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext(), page = await context.newPage();
  const errors = [], unexpected = []; let posts = 0, healthRequests = 0;
  let sleeping = false, failAnalysis = 0;
  await page.clock.install();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/.test(message.text())) errors.push(message.text());
  });
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === studio) {
      const file = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
      if (!file.startsWith(root + sep)) throw new Error("Unexpected static path");
      const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff" };
      return route.fulfill({ body: await readFile(file), contentType: types[extname(file)] ?? "application/octet-stream", headers });
    }
    if (url.origin === api) {
      if (request.method() === "POST") posts++;
      if (url.pathname === "/api/v1/health") healthRequests++;
      if ((sleeping && url.pathname === "/api/v1/health") ||
          (failAnalysis && request.method() === "POST"))
        return route.fulfill({ status: request.method() === "POST" ? failAnalysis : 200,
          contentType: "text/html", body: "<p>Service starting</p>",
          headers: { "Access-Control-Allow-Origin": studio } });
      const response = await route.fetch({ url: local + url.pathname,
        headers: { ...request.headers(), host: "api.genomelab.example", origin: studio } });
      return route.fulfill({ response });
    }
    unexpected.push(url.origin); return route.abort();
  });
  await page.goto(studio + "/#genomelab");
  await expect(page.getByText("GenomeLab API connected · v1.0")).toBeVisible();
  await expect(page.getByText("Hosted processing", { exact: true })).toBeVisible();
  await expect(page.getByText(/Input is sent over HTTPS/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start the local API" })).toHaveCount(0);
  expect(posts).toBe(0);
  const analyze = page.getByRole("button", { name: "Analyze", exact: true });
  const input = page.getByRole("textbox", { name: "DNA sequence" });
  sleeping = true;
  await input.fill("ACG");
  // Start with stale healthy state; both error pages and HTTP-200 loading
  // pages must show availability guidance, never a partial scientific result.
  for (const status of [503, 200]) {
    failAnalysis = status;
    await analyze.click();
    await expect(page.getByRole("alert")).toBeVisible();
    if (status === 503) await expect(page.getByRole("alert")).toContainText("HTTP 503");
    await expect(page.getByTestId("genomelab-results")).toHaveCount(0);
    await expect(page.getByText(/Startup can take about a minute/)).toBeVisible();
    const failedPosts = posts, checkedHealth = healthRequests;
    await page.clock.fastForward(70_000);
    expect(posts, "A cold-start failure must not automatically resend sequence input").toBe(failedPosts);
    expect(healthRequests, "No uncontrolled health polling during cold starts").toBe(checkedHealth);
  }
  const failedPosts = posts;
  await page.getByRole("button", { name: "Check GenomeLab API connection again" }).click();
  await expect(page.getByText("GenomeLab API unavailable", { exact: true })).toBeVisible();
  await expect(page.getByText(/Startup can take about a minute/)).toBeVisible();
  expect(posts, "An explicit health retry must not resend input").toBe(failedPosts);
  sleeping = false; failAnalysis = 0;
  await page.getByRole("button", { name: "Check GenomeLab API connection again" }).click();
  await expect(page.getByText("GenomeLab API connected · v1.0")).toBeVisible();
  expect(posts, "An explicit health retry must not resend input").toBe(failedPosts);
  async function exported() {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
    return JSON.parse(await readFile(await download.path(), "utf8"));
  }
  for (const sequence of ["ACG", "ACGT".repeat(12500)]) {
    await input.fill(sequence); await analyze.click();
    await expect(page.getByTestId("genomelab-results")).toBeVisible();
    const truth = JSON.parse(execFileSync(python, ["-c", "import json,sys; from agrogenome_eval.sequence_analysis import analyze_sequence; print(json.dumps(analyze_sequence(sys.stdin.read())))"], { input: sequence }).toString());
    expect((await exported()).api_response.result).toEqual(truth);
  }
  await input.fill("ACGN"); await analyze.click();
  await expect(page.getByRole("alert")).toContainText("invalid_dna");
  await page.getByRole("radio", { name: "FASTA (one record)" }).check();
  const fasta = ">synthetic  smoke\r\nAAGC\r\n";
  await page.getByRole("textbox", { name: "FASTA record" }).fill(fasta);
  await analyze.click(); await expect(page.getByTestId("genomelab-results")).toBeVisible();
  const result = (await exported()).api_response.result;
  const fastaTruth = JSON.parse(execFileSync(python, ["-c",
    "import json,sys,tempfile,pathlib; from agrogenome_eval.sequence_analysis import analyze_fasta; d=tempfile.TemporaryDirectory(); p=pathlib.Path(d.name)/'record.fa'; p.write_bytes(sys.stdin.buffer.read()); print(json.dumps(analyze_fasta(p))); d.cleanup()"],
    { input: fasta }).toString());
  expect(result).toEqual(fastaTruth);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]); expect(errors).toEqual([]); expect(unexpected).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/AAGC|synthetic/);
  expect(logs).toBe("");
  console.log("Production bundle, emitted CSP, real local production API: health, cold-start HTML/503, explicit retry without automatic input resend/polling, hosted privacy, exact Python DNA parity (3 and 50,000 bases), FASTA, exports, invalid DNA, axe, no unexpected requests/logs PASS. Live TLS/provider behavior remains unverified.");
} finally {
  await browser?.close(); backend.kill();
  await new Promise((done) => { if (backend.exitCode !== null) done(); else backend.once("exit", done); });
}
