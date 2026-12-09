import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const base = "http://127.0.0.1:4173";
const output = resolve(
  process.env.STUDIO_SCREENSHOT_DIR ??
    "../tmp/bioeval_studio_final_qa_v01/browser",
);
const data = JSON.parse(
  await readFile("src/data/public-data.v01.json", "utf8"),
);
const evidenceHeading = "Keep the evidence in context";
const routes = [
  ["overview", "Overview", "Evaluation overview", evidenceHeading],
  ["results", "BioEval Results", "Results, with their denominators", evidenceHeading],
  ["benchmark", "Benchmark Explorer", "Explore the public benchmark", evidenceHeading],
  ["methodology", "Methodology", "Trace the evidence", evidenceHeading],
  ["about", "About the Project", "About AgroGenome-Eval", evidenceHeading],
  [
    "genomelab",
    "GenomeLab",
    "Interactive DNA Sequence Analysis",
    "Limitations & reproducibility",
  ],
];
// GenomeLab's local API is mocked here so CI needs no Python service. The
// fixture is the documented FastAPI serialization for AAGC.
const apiBase = process.env.VITE_GENOMELAB_API_URL ?? "http://127.0.0.1:8000";
const apiLabel = apiBase.startsWith("http://") ? "Local API" : "GenomeLab API";
const retryLabel = `Check ${apiBase.startsWith("http://") ? "local API" : "GenomeLab API"} connection again`;
const limitationsFixture = [
  "Unambiguous A/C/G/T DNA only; exactly one record for FASTA.",
  "Descriptive sequence facts only; no species, phenotype, function, or clinical inference.",
  "Complement retains input order (3-prime to 5-prime); reverse complement is 5-prime to 3-prime.",
];
const aagcFixture =
  '{"api_schema_version":"1.0","input_mode":"dna","engine_version":"0.1.0","scientific_limitations":' +
  JSON.stringify(limitationsFixture) +
  ',"result":{"sequence":"AAGC","length":4,"nucleotide_counts":{"A":2,"T":0,"G":1,"C":1},"gc_percentage":50.0,"complement":"TTCG","reverse_complement":"GCTT"}}';
const invalidDnaFixture =
  '{"error":{"code":"invalid_dna","message":"DNA must be nonempty A/C/G/T only, without whitespace."}}';
await mkdir(output, { recursive: true });
let server;
let browser;
const scans = [];
const contrastPairs = [];
const completed = [];
const navigationChecks = [];
async function ready() {
  try {
    return (await fetch(base)).ok;
  } catch {
    return false;
  }
}
function contrast(foreground, background) {
  function luminance(hex) {
    const value = hex.trim().replace("#", "");
    const expanded =
      value.length === 3
        ? [...value].map((character) => character + character).join("")
        : value;
    if (!/^[0-9a-f]{6}$/i.test(expanded))
      throw new Error(`Unsupported color token ${hex}`);
    const values = expanded
      .match(/../g)
      .map((channel) => parseInt(channel, 16) / 255);
    const linear = values.map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }
  const first = luminance(foreground),
    second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
async function saveReport() {
  await writeFile(
    resolve(output, "browser-results.json"),
    JSON.stringify({ scans, contrastPairs, completed, navigationChecks }, null, 2) + "\n",
  );
}
async function audit(page, width, theme, route) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  scans.push({
    width,
    theme,
    route,
    violations: result.violations,
    incomplete: result.incomplete.map((rule) => ({
      id: rule.id,
      targets: rule.nodes.map((node) => node.target),
    })),
  });
  await saveReport();
  expect(
    result.violations.map((rule) => ({
      id: rule.id,
      targets: rule.nodes.map((node) => node.target),
    })),
    `${width}px ${theme} ${route} accessibility`,
  ).toEqual([]);
}
async function auditNavigationTransition(page, width, theme, mode, motion) {
  const overview = page.locator('nav a[href="#overview"]');
  const results = page.locator('nav a[href="#results"]');
  await overview.click();
  await expect(overview).toHaveAttribute("aria-current", "page");
  if (mode === "keyboard") await page.mouse.move(0, 0);
  await page.evaluate(() => {
    const nav = document.querySelector("nav");
    // Establish a settled starting state, without a timing-dependent sleep.
    getComputedStyle(nav.querySelector('[aria-current="page"]')).backgroundColor;
    nav.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
    window.navigationTransition = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!nav.querySelector('a[href="#results"][aria-current="page"]')) return;
        observer.disconnect();
        // Hold the real transition's first frame. Otherwise axe's injection
        // overhead can miss a brief low-contrast frame on faster machines.
        getComputedStyle(nav.querySelector('a[href="#overview"]')).backgroundColor;
        nav.getAnimations({ subtree: true }).forEach((animation) => {
          animation.pause();
          animation.currentTime = 0;
        });
        resolve([...nav.querySelectorAll("a")].map((link) => {
          const style = getComputedStyle(link);
          return { href: link.hash, color: style.color, background: style.backgroundColor,
            transition: style.transition, duration: style.transitionDuration };
        }));
      });
      observer.observe(nav, { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
    });
  });
  if (mode === "keyboard") {
    await results.focus();
    await results.press("Enter");
  } else if (mode === "touch") await results.tap();
  else await results.click();
  await expect(results).toHaveAttribute("aria-current", "page");
  const colors = await page.evaluate(() => window.navigationTransition);
  if (motion === "reduce")
    for (const link of colors)
      expect(link.duration.split(",").every((duration) => parseFloat(duration) === 0),
        "Reduced motion disables navigation transitions").toBe(true);
  const label = `navigation-${mode}-${motion}`;
  navigationChecks.push({ width, theme, mode, motion, colors });
  await audit(page, width, theme, `${label}-immediate`);
  await page.evaluate(() => {
    document.querySelector("nav").getAnimations({ subtree: true })
      .forEach((animation) => animation.finish());
  });
  await audit(page, width, theme, `${label}-settled`);
}
try {
  if (!(await ready())) {
    server = spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "preview",
        "--host",
        "127.0.0.1",
        "--port",
        "4173",
        "--strictPort",
      ],
      { windowsHide: true, stdio: "ignore" },
    );
    for (let attempt = 0; attempt < 60 && !(await ready()); attempt++)
      await new Promise((done) => setTimeout(done, 250));
    if (!(await ready()))
      throw new Error(
        "Production preview did not become ready. Run npm run build first.",
      );
  }
  const channel = process.env.STUDIO_BROWSER_CHANNEL ?? "chrome";
  browser = await chromium.launch(
    channel === "bundled" ? { headless: true } : { channel, headless: true },
  );
  for (const viewport of [
    { name: "desktop", width: 1440, height: 1100 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport,
      colorScheme: "light",
      hasTouch: viewport.width === 390,
      isMobile: viewport.width === 390,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    let apiDown = false;
    let currentRoute = "overview";
    let analyzeArmed = false;
    const cors = {
      "Access-Control-Allow-Origin": base,
      "Access-Control-Allow-Methods": "GET, POST",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    };
    await context.route(`${apiBase}/**`, async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: cors });
      if (apiDown) return route.abort("connectionrefused");
      const path = new URL(request.url()).pathname;
      const json = (status, body) =>
        route.fulfill({
          status,
          headers: { ...cors, "Content-Type": "application/json" },
          body,
        });
      if (path === "/api/v1/health")
        return json(200, '{"status":"ok","api_version":"1.0"}');
      if (path === "/api/v1/genomelab/analyze-dna") {
        const { sequence } = JSON.parse(request.postData() ?? "{}");
        return sequence.toUpperCase() === "AAGC"
          ? json(200, aagcFixture)
          : json(422, invalidDnaFixture);
      }
      return json(404, '{"error":{"code":"http_error","message":"Not found."}}');
    });
    const page = await context.newPage();
    const errors = [],
      externalRequests = [],
      misplacedApiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      const url = request.url();
      if (url.startsWith(apiBase)) {
        if (currentRoute !== "genomelab")
          misplacedApiRequests.push(`${currentRoute}: ${url}`);
        if (request.method() === "POST" && !analyzeArmed)
          misplacedApiRequests.push(`POST before Analyze: ${url}`);
        return;
      }
      if (!url.startsWith(base) && /^https?:/.test(url))
        externalRequests.push(url);
    });
    await page.goto(base);
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
    async function navigate(label, heading) {
      currentRoute = routes.find(([, name]) => name === label)[0];
      const link = page
        .getByRole("navigation")
        .getByRole("link", { name: label, exact: true });
      if (viewport.width === 390) await link.tap();
      else await link.click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await page.evaluate(() => document.fonts.ready);
    }
    for (const theme of ["light", "dark"]) {
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await page
          .getByRole("button", {
            name:
              theme === "dark"
                ? "Switch to dark theme"
                : "Switch to light theme",
          })
          .click();
      for (const motion of ["no-preference", "reduce"]) {
        await page.emulateMedia({ reducedMotion: motion });
        for (const mode of [viewport.width === 390 ? "touch" : "mouse", "keyboard"])
          await auditNavigationTransition(page, viewport.width, theme, mode, motion);
      }
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const [route, label, heading, boundary] of routes) {
        await navigate(label, heading);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(
          page.getByRole("heading", { name: boundary }),
        ).toBeVisible();
        expect(
          await overflow(),
          `${viewport.width}px ${theme} ${route} overflow`,
        ).toBe(false);
        expect(await page.locator("body").innerText()).not.toMatch(
          /\u00c3|\u00c2|\ufffd/,
        );
        await audit(page, viewport.width, theme, route);
        // Normalize scroll before full-page screenshots so offscreen fixed
        // controls are not painted at the previous document scroll offset.
        await page.evaluate(() => window.scrollTo(0, 0));
        if (theme === "light" || route === "overview")
          await page.screenshot({
            path: resolve(output, `${viewport.name}-${route}-${theme}.png`),
            fullPage: true,
          });
        if (route === "overview") {
          const tokens = await page.evaluate(() => {
            const style = getComputedStyle(document.documentElement);
            return Object.fromEntries(
              [
                "text",
                "muted",
                "surface",
                "bg",
                "green",
                "green-soft",
                "notice-text",
                "notice",
              ].map((token) => [token, style.getPropertyValue("--" + token)]),
            );
          });
          for (const [foreground, background] of [
            ["text", "surface"],
            ["text", "bg"],
            ["muted", "surface"],
            ["muted", "bg"],
            ["green", "surface"],
            ["green", "green-soft"],
            ["notice-text", "notice"],
          ]) {
            const ratio = contrast(tokens[foreground], tokens[background]);
            contrastPairs.push({
              width: viewport.width,
              theme,
              foreground,
              background,
              ratio,
            });
            expect(
              ratio,
              `${theme} ${foreground} on ${background} normal-text contrast`,
            ).toBeGreaterThanOrEqual(4.5);
          }
          await expect(
            page.getByRole("img", {
              name: "Schema-valid: 2 of 14. Invalid: 12 of 14.",
            }),
          ).toBeVisible();
          const syntaxControl = page.getByRole("button", {
            name: "JSON syntax",
            exact: true,
          });
          await syntaxControl.focus();
          await syntaxControl.press("Enter");
          await expect(
            page.getByRole("img", {
              name: "Valid JSON syntax: 5 of 14. Invalid JSON syntax: 9 of 14.",
            }),
          ).toBeVisible();
          await page.getByRole("button", { name: /Enumeration/ }).click();
          await expect(
            page.getByText(/Three valid JSON objects used UTR labels/),
          ).toBeVisible();
          await page
            .getByRole("combobox", { name: "Measure", exact: true })
            .selectOption("invalid");
          await expect(
            page.getByRole("img", { name: "Missense: 2 invalid out of 2" }),
          ).toBeVisible();
          // Returning to overview later remounts the default chart controls.
        }
        if (route === "results") {
          const region = page.getByRole("region", {
            name: "Scoring denominators table",
          });
          await region.focus();
          expect(
            await region.evaluate((element) =>
              parseFloat(getComputedStyle(element).outlineWidth),
            ),
          ).toBeGreaterThanOrEqual(2);
          if (viewport.width === 390) {
            await region.press("ArrowRight");
            await expect
              .poll(() => region.evaluate((element) => element.scrollLeft))
              .toBeGreaterThan(0);
          }
          await expect(region.getByRole("table")).toContainText(
            "200 / 2 valid",
          );
          await expect(region.getByRole("table")).toContainText(
            "200 / 14 selected",
          );
        }
        if (route === "benchmark") {
          await page
            .getByRole("combobox", { name: "Species", exact: true })
            .selectOption("Zea mays");
          await page
            .getByRole("combobox", { name: "Category", exact: true })
            .selectOption("MISSENSE");
          await page
            .getByRole("combobox", { name: "Partition", exact: true })
            .selectOption("evaluation");
          await expect(page.getByRole("status")).toHaveText(
            "4 of 120 public tasks",
          );
          const tableRegion = page.getByRole("region", {
            name: "Public benchmark table",
          });
          if (viewport.width === 390) {
            await tableRegion.focus();
            await tableRegion.press("ArrowRight");
            await expect
              .poll(() => tableRegion.evaluate((element) => element.scrollLeft))
              .toBeGreaterThan(0);
          }
          const inspect = page
            .getByRole("button", { name: /Inspect BE01-/ })
            .first();
          const id = await inspect.innerText();
          const original = data.benchmark.tasks.find(
            (task) => task.id === id,
          ).question;
          await inspect.click();
          const dialog = page.getByRole("dialog");
          await expect(dialog).toBeVisible();
          await expect(
            dialog.getByRole("button", { name: "Close task" }),
          ).toBeFocused();
          await expect(
            dialog.getByText("Public benchmark gold metadata"),
          ).toBeVisible();
          for (const key of [
            "Shift+Tab",
            "Tab",
            "Tab",
            "Tab",
            "Tab",
            "Tab",
            "Tab",
          ]) {
            await page.keyboard.press(key);
            expect(
              await dialog.evaluate((element) =>
                element.contains(document.activeElement),
              ),
              `Dialog focus escaped after ${key}`,
            ).toBe(true);
          }
          const copyQuestion = dialog.getByRole("button", {
            name: "Copy Original Question",
          });
          await copyQuestion.focus();
          await copyQuestion.press("Enter");
          await expect(dialog.getByRole("status")).toHaveText(
            "Original question copied.",
          );
          expect(
            await page.evaluate(() => navigator.clipboard.readText()),
          ).toBe(original);
          const bounds = await dialog.boundingBox();
          expect(bounds.width).toBeLessThanOrEqual(viewport.width);
          expect(bounds.height).toBeLessThanOrEqual(viewport.height * 0.85 + 2);
          if (viewport.width === 390) {
            const question = dialog.getByRole("region", {
              name: "Original question text",
            });
            await question.focus();
            await question.press("PageDown");
            await expect
              .poll(() => question.evaluate((element) => element.scrollTop))
              .toBeGreaterThan(0);
          }
          await audit(page, viewport.width, theme, "task-dialog");
          await dialog
            .getByRole("region", { name: "Original question text" })
            .evaluate((element) => {
              element.scrollTop = 0;
            });
          await dialog.getByRole("button", { name: "Close task" }).focus();
          await page.screenshot({
            path: resolve(output, `${viewport.name}-dialog-${theme}.png`),
            fullPage: false,
          });
          await page.keyboard.press("Escape");
          await expect(dialog).not.toBeVisible();
          await expect(inspect).toBeFocused();
          await page.getByRole("searchbox").fill("no-such-task");
          await expect(page.getByText(/No matching tasks/)).toBeVisible();
          await page.getByRole("button", { name: "Reset filters" }).click();
          await expect(page.getByRole("status")).toHaveText(
            "120 of 120 public tasks",
          );
          await page.getByRole("button", { name: "Next", exact: true }).click();
          await expect(page.getByText("Page 2 of 12")).toBeVisible();
          await page
            .getByRole("combobox", { name: "Category", exact: true })
            .selectOption("MISSENSE");
          await expect(page.getByText("Page 1 of 3")).toBeVisible();
        }
        if (route === "genomelab") {
          await expect(
            page.getByText(`${apiLabel} connected · v1.0`),
          ).toBeVisible();
          await expect(
            page.getByText(/Strict accuracy includes/),
          ).toHaveCount(0);
          const input = page.getByRole("textbox", { name: "DNA sequence" });
          const analyzeButton = page.getByRole("button", {
            name: "Analyze",
            exact: true,
          });
          if (viewport.width === 390) {
            for (const control of [
              analyzeButton,
              page.getByRole("button", { name: "Clear", exact: true }),
            ]) {
              const box = await control.boundingBox();
              expect(box.height, "GenomeLab touch target").toBeGreaterThanOrEqual(44);
            }
          }
          // Invalid input: accessible error, no result.
          await input.fill("ACGN");
          analyzeArmed = true;
          if (viewport.width === 390) await analyzeButton.tap();
          else await analyzeButton.click();
          const alert = page.getByRole("alert");
          await expect(alert).toContainText("The engine rejected this input");
          await expect(alert).toContainText("invalid_dna");
          await expect(page.getByTestId("genomelab-results")).toHaveCount(0);
          await expect(input).toHaveAttribute("aria-invalid", "true");
          await audit(page, viewport.width, theme, "genomelab-error");
          // Valid input submitted from the keyboard.
          await input.fill("aagc");
          await input.focus();
          await page.keyboard.press("Control+Enter");
          const results = page.getByTestId("genomelab-results");
          await expect(results).toBeVisible();
          await expect(results.locator(".metric.highlight > strong")).toHaveText(
            "50.00%",
          );
          await expect(
            results.getByRole("region", { name: "Reverse complement, 5′→3′" }),
          ).toContainText("GCTT");
          analyzeArmed = false;
          expect(
            await overflow(),
            `${viewport.width}px ${theme} genomelab results overflow`,
          ).toBe(false);
          await audit(page, viewport.width, theme, "genomelab-results");
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: resolve(output, `${viewport.name}-genomelab-results-${theme}.png`),
            fullPage: true,
          });
          await page
            .getByRole("button", { name: "Copy Reverse Complement" })
            .click();
          expect(
            await page.evaluate(() => navigator.clipboard.readText()),
          ).toBe("GCTT");
          const [labDownload] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("button", { name: "Export JSON" }).click(),
          ]);
          const exported = await readFile(await labDownload.path(), "utf8");
          expect(exported).toContain(aagcFixture);
          expect(JSON.parse(exported).api_response).toEqual(
            JSON.parse(aagcFixture),
          );
          // Clear resets input and results; nothing persists in storage or URL.
          await page.getByRole("button", { name: "Clear", exact: true }).click();
          await expect(input).toHaveValue("");
          await expect(
            page.getByRole("heading", { name: "No analysis yet" }),
          ).toBeVisible();
          expect(page.url()).not.toMatch(/aagc/i);
          expect(
            await page.evaluate(() =>
              JSON.stringify({ ...localStorage, ...sessionStorage }),
            ),
          ).not.toMatch(/aagc/i);
          // Offline API: the page reports it and stays usable.
          apiDown = true;
          await page
            .getByRole("button", { name: retryLabel })
            .click();
          await expect(page.getByText(`${apiLabel} unavailable`)).toBeVisible();
          await audit(page, viewport.width, theme, "genomelab-offline");
          apiDown = false;
          await page
            .getByRole("button", { name: retryLabel })
            .click();
          await expect(
            page.getByText(`${apiLabel} connected · v1.0`),
          ).toBeVisible();
        }
        if (route === "methodology") {
          await expect(
            page.getByText(/Run these frontend commands/),
          ).toContainText("web/ directory");
          const commands = await page.locator("pre code").innerText();
          await page.getByRole("button", { name: "Copy Commands" }).click();
          await expect(page.getByRole("status")).toHaveText(
            "Frontend commands copied.",
          );
          // Windows' native text clipboard uses CRLF for multiline commands.
          const copiedCommands = await page.evaluate(() =>
            navigator.clipboard.readText(),
          );
          expect(copiedCommands.replace(/\r\n/g, "\n")).toBe(
            commands.replace(/\r\n/g, "\n"),
          );
        }
      }
    }
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const resultsLink = page
      .getByRole("navigation")
      .getByRole("link", { name: "BioEval Results" });
    await resultsLink.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Results, with their denominators",
    );
    await page.getByRole("link", { name: "Skip to content" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download public data" }).click(),
    ]);
    expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual(
      data,
    );
    expect(
      externalRequests,
      "Application initiated external network requests",
    ).toEqual([]);
    expect(
      misplacedApiRequests,
      "Local API requests outside GenomeLab or before Analyze",
    ).toEqual([]);
    expect(errors, "Browser JavaScript errors").toEqual([]);
    completed.push({
      width: viewport.width,
      routes: routes.length,
      genomelab: "mocked API: success, rejection, offline, copy, export",
      themes: 2,
      keyboard: "PASS",
      touch: viewport.width === 390 ? "PASS" : "not applicable",
      clipboard: "exact original strings",
      downloads: "public snapshot only",
      externalRequests: 0,
      pageErrors: 0,
    });
    await saveReport();
    await context.close();
    console.log(
      `${viewport.name} ${viewport.width}px: six pages (GenomeLab with mocked API), both themes, exact clipboard, filters, focus containment/restoration, table scrolling and accessibility PASS`,
    );
  }
  console.log(
    `${scans.length} axe scans, ${contrastPairs.length} normal-text contrast pairs, ${navigationChecks.length} immediate/settled navigation checks, and three complete browser flows passed.`,
  );
} finally {
  await browser?.close();
  server?.kill();
}
