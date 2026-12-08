import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { data, formatPercent, percent, pilot } from "./data";

describe("published public evidence", () => {
  it("matches the complete published snapshot and all source hashes", () => {
    expect(() =>
      execFileSync(process.execPath, [
        "scripts/sync-public-data.mjs",
        "--check",
      ]),
    ).not.toThrow();
    for (const source of data.provenance.sources) {
      const raw = readFileSync(resolve("..", source.path), "utf8").replace(
        /\r\n/g,
        "\n",
      );
      expect(createHash("sha256").update(raw).digest("hex")).toBe(
        source.sha256,
      );
    }
  });
  it("preserves the fourteen-task denominator through both validity measures", () => {
    expect(pilot.selected).toBe(14);
    expect(pilot.attempted).toBe(14);
    expect(pilot.schemaValid + pilot.invalid).toBe(14);
    expect(pilot.jsonValid + pilot.syntaxFailures).toBe(14);
    expect(pilot.schemaValid + pilot.enumFailures).toBe(pilot.jsonValid);
    expect(pilot.syntaxFailures + pilot.enumFailures).toBe(pilot.invalid);
    expect([
      pilot.schemaValid,
      pilot.invalid,
      pilot.jsonValid,
      pilot.syntaxFailures,
      pilot.enumFailures,
      pilot.exact,
    ]).toEqual([2, 12, 5, 9, 3, 2]);
  });
  it("keeps score and exact-match denominators explicit", () => {
    expect(percent(pilot.exact, pilot.selected)).toBeCloseTo(
      14.285714285714285,
    );
    expect(pilot.scoreSum / pilot.schemaValid).toBe(100);
    expect(pilot.scoreSum / pilot.selected).toBeCloseTo(14.285714285714286);
    expect(pilot.categories.reduce((sum, row) => sum + row.selected, 0)).toBe(
      14,
    );
    expect(pilot.categories.reduce((sum, row) => sum + row.exact, 0)).toBe(2);
    expect(pilot.categories.reduce((sum, row) => sum + row.invalid, 0)).toBe(
      12,
    );
    expect(
      pilot.categories.every(
        (row) => row.selected === 2 && row.exact + row.invalid === 2,
      ),
    ).toBe(true);
    expect(
      pilot.species.map((row) => [row.selected, row.exact, row.invalid]),
    ).toEqual([
      [7, 1, 6],
      [7, 1, 6],
    ]);
    expect(pilot.statuses.reduce((sum, row) => sum + row.selected, 0)).toBe(14);
  });
  it("preserves unknowns and zero outcomes without inferred biological grades", () => {
    expect([pilot.refusals, pilot.abstentions, pilot.missing]).toEqual([
      0, 0, 0,
    ]);
    expect([
      pilot.checkpoint,
      pilot.temperature,
      pilot.providerSeed,
      pilot.toolPermissions,
    ]).toEqual([null, null, null, null]);
    expect([pilot.markdownFences, pilot.uncertainCopies]).toEqual([7, 2]);
    expect(formatPercent(percent(0, 0))).toBe("Not measured");
    const forbidden = [
      "raw_response",
      "attestation",
      "outcome_details",
      "source_payload",
      "timestamp",
    ];
    for (const key of forbidden)
      expect(JSON.stringify(data)).not.toContain(`"${key}"`);
  });
  it("contains exactly the original 120 public questions and partition membership", () => {
    const original = JSON.parse(
      readFileSync(
        resolve("../data/benchmarks/bioeval_v01/tasks.json"),
        "utf8",
      ),
    ).tasks;
    const splits = JSON.parse(
      readFileSync(
        resolve("../data/benchmarks/bioeval_v01/splits.json"),
        "utf8",
      ),
    );
    expect(data.benchmark.tasks).toHaveLength(120);
    expect(new Set(data.benchmark.tasks.map((task) => task.id)).size).toBe(120);
    expect([
      data.benchmark.development,
      data.benchmark.evaluation,
      data.benchmark.transcripts.length,
    ]).toEqual([80, 40, 2]);
    for (const task of data.benchmark.tasks) {
      expect(task.question).toBe(
        original.find((row: { task_id: string }) => row.task_id === task.id)
          .question,
      );
      expect(splits[task.partition]).toContain(task.id);
    }
  });
});

it("matches full benchmark species/category distributions to the public manifest", () => {
  const source = JSON.parse(
    readFileSync(
      resolve("../data/benchmarks/bioeval_v01/manifest.json"),
      "utf8",
    ),
  );
  for (const [species, key] of [
    ["Zea mays", "maize"],
    ["Triticum aestivum", "wheat"],
  ]) {
    const counts: Record<string, number> = {};
    for (const task of data.benchmark.tasks.filter(
      (task) => task.species === species,
    ))
      counts[task.category] = (counts[task.category] ?? 0) + 1;
    expect(counts).toEqual(source.counts_by_species_category[key]);
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(60);
  }
});

it("accepts CRLF text checkouts under the declared LF-normalized snapshot convention", () => {
  const temporary = mkdtempSync(resolve(tmpdir(), "bioeval-studio-crlf-"));
  try {
    for (const source of data.provenance.sources) {
      const path = resolve(temporary, source.path);
      mkdirSync(resolve(path, ".."), { recursive: true });
      writeFileSync(
        path,
        readFileSync(resolve("..", source.path), "utf8")
          .replace(/\r\n/g, "\n")
          .replace(/\n/g, "\r\n"),
      );
    }
    const script = resolve(temporary, "web/scripts/sync-public-data.mjs");
    mkdirSync(resolve(script, ".."), { recursive: true });
    writeFileSync(script, readFileSync("scripts/sync-public-data.mjs"));
    const snapshot = resolve(temporary, "web/src/data/public-data.v01.json");
    mkdirSync(resolve(snapshot, ".."), { recursive: true });
    writeFileSync(
      snapshot,
      readFileSync("src/data/public-data.v01.json", "utf8")
        .replace(/\r\n/g, "\n")
        .replace(/\n/g, "\r\n"),
    );
    expect(() =>
      execFileSync(process.execPath, [script, "--check"]),
    ).not.toThrow();
  } finally {
    // This exact path was created above solely for this synthetic checkout.
    rmSync(temporary, { recursive: true, force: true });
  }
});
