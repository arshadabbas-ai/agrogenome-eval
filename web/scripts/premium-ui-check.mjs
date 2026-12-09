// Additional Milestone 10A layout/state checks. Run after npm run build.
// Requires the existing local API and Vite dev server (see genomelab-live-check).
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = "http://127.0.0.1:5173";
const output = resolve("../tmp/milestone10a/supplemental");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const report = { layouts: [], states: [], axe: [] };
const routes = ["overview", "results", "benchmark", "methodology", "about", "genomelab"];

async function layout(page, width, theme, route) {
  // Check actual DOM rectangles rather than inferring duplication from a
  // full-page capture of a fixed sidebar. Nested panels are intentional.
  const geometry = await page.evaluate(() => {
    const panels = [...document.querySelectorAll("main .panel, main .metric")];
    const overlaps = [];
    for (let i = 0; i < panels.length; i++) {
      for (let j = i + 1; j < panels.length; j++) {
        const a = panels[i], b = panels[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
        if (Math.min(ar.right, br.right) - Math.max(ar.left, br.left) > 1 &&
            Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top) > 1)
          overlaps.push([a.textContent.slice(0, 60), b.textContent.slice(0, 60)]);
      }
    }
    const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
    const nav = document.querySelector("nav").getBoundingClientRect();
    const selected = document.querySelector('nav a[aria-current="page"]').getBoundingClientRect();
    return {
      overlaps,
      duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      panelCount: panels.length,
      selectedNavigationVisible: selected.left >= nav.left - 1 && selected.right <= nav.right + 1,
    };
  });
  expect(geometry.overlaps, `${width} ${theme} ${route}: overlapping panels`).toEqual([]);
  expect(geometry.duplicateIds, "Unique element IDs").toEqual([]);
  expect(geometry.overflow, "No page-level horizontal overflow").toBe(false);
  expect(geometry.selectedNavigationVisible, "Selected route remains visible in navigation").toBe(true);
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator('nav a[aria-current="page"]')).toHaveCount(1);
  report.layouts.push({ width, theme, route, ...geometry });
}

try {
  for (const width of [1440, 768, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const theme of ["light", "dark"]) {
      await page.goto(base);
      await expect(page.locator("html")).toHaveAttribute("data-theme", /light|dark/);
      if (await page.locator("html").getAttribute("data-theme") !== theme)
        await page.getByRole("button", { name: `Switch to ${theme} theme` }).click();
      for (const route of routes) {
        await page.goto(`${base}/#${route}`);
        await expect(page.locator("main")).toHaveAttribute("data-page", route);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        if (route === "genomelab") {
          await expect(page.getByText("Local API connected · v1.0")).toBeVisible();
          await page.getByRole("textbox", { name: "DNA sequence" }).fill("AAGC");
          await page.getByRole("button", { name: "Analyze", exact: true }).click();
          await expect(page.getByTestId("genomelab-results")).toBeVisible();
          await expect(page.getByRole("heading", { name: "Analysis complete" })).toHaveCount(1);
        }
        await layout(page, width, theme, route);
        // Chromium places offscreen fixed elements at the previous scroll
        // offset during full-page capture. Start at the top for visual proof.
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: resolve(output, `${width}-${route}-${theme}.png`), fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), "No overflow after full-page capture").toBe(false);
      }
    }
    expect(errors, "No browser runtime errors").toEqual([]);
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  // Delay only the response so loading/Cancel can be inspected deterministically.
  let release;
  await page.route("http://127.0.0.1:8000/api/v1/genomelab/analyze-dna", async (route) => {
    const response = await route.fetch();
    await new Promise((done) => { release = done; });
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto(`${base}/#genomelab`);
  await expect(page.getByText("Local API connected · v1.0")).toBeVisible();
  await page.getByRole("textbox", { name: "DNA sequence" }).fill("AAGC");
  const analyze = page.getByRole("button", { name: "Analyze", exact: true });
  await analyze.click();
  await expect(page.getByRole("heading", { name: "Analyzing…" })).toBeVisible();
  expect(await page.locator(".spin").first().evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  const loadingAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(loadingAudit.violations).toEqual([]);
  report.axe.push({ state: "mobile-loading-reduced-motion", violations: loadingAudit.violations });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(output, "390-loading-reduced-motion.png"), fullPage: true });
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });
  await cancel.focus();
  await cancel.press("Enter");
  await expect(analyze).toBeFocused();
  await expect(page.getByRole("heading", { name: "No analysis yet" })).toBeVisible();
  await expect(page.getByTestId("genomelab-announcer")).toHaveText("Analysis cancelled.");
  await expect(page.getByTestId("genomelab-results")).toHaveCount(0);
  await expect.poll(() => Boolean(release)).toBe(true);
  release();
  await page.unrouteAll({ behavior: "wait" });
  report.states.push("Loading, reduced motion, keyboard Cancel and focus restoration: PASS");

  // Long strands remain bounded and scrollable on mobile; clipboard/export
  // parity for 50,000 bases is covered by genomelab-live-check.mjs.
  const long = "ACGT".repeat(2000);
  await page.getByRole("textbox", { name: "DNA sequence" }).fill(long);
  await analyze.click();
  await expect(page.getByTestId("genomelab-results")).toBeVisible();
  const sequence = page.getByRole("region", { name: "Reverse complement, 5′→3′" });
  const scroll = await sequence.evaluate((node) => ({
    bounded: node.clientHeight <= 240,
    horizontal: node.scrollWidth > node.clientWidth,
    vertical: node.scrollHeight > node.clientHeight,
  }));
  expect(scroll).toEqual({ bounded: true, horizontal: true, vertical: true });
  await sequence.focus();
  await sequence.press("PageDown");
  await expect.poll(() => sequence.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await layout(page, 390, "light", "genomelab-long-strands");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(output, "390-long-strands.png"), fullPage: true });
  report.states.push("Mobile 8,000-base strand previews: bounded, keyboard scrollable, no page overflow: PASS");
  await context.close();
} finally {
  await writeFile(resolve(output, "layout-state-results.json"), JSON.stringify(report, null, 2) + "\n");
  await browser.close();
}
console.log(`${report.layouts.length} layout checks, ${report.axe.length} loading accessibility scan, ${report.states.length} state flows passed.`);
