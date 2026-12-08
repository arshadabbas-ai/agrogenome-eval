import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const paths = [
  "docs/bioeval_pilot_results_v01.md",
  "docs/bioeval_scoring_v01.md",
  "data/benchmarks/bioeval_v01/manifest.json",
  "data/benchmarks/bioeval_v01/tasks.json",
  "data/benchmarks/bioeval_v01/gold_answers.json",
  "data/benchmarks/bioeval_v01/splits.json",
];
const contents = Object.fromEntries(
  paths.map((path) => [
    path,
    readFileSync(resolve(root, path), "utf8").replace(/\r\n/g, "\n"),
  ]),
);
const summary = contents[paths[0]];
function table(header) {
  const start = summary.indexOf(header);
  if (start < 0) throw new Error(`Published table missing: ${header}`);
  return summary
    .slice(start)
    .split("\n")
    .slice(2)
    .filter(
      (line, index, lines) =>
        line.startsWith("|") &&
        lines.slice(0, index).every((previous) => previous.startsWith("|")),
    )
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}
const metrics = Object.fromEntries(
  table("| Metric |").map((row) => [row[0], row[2]]),
);
function count(label) {
  const value = Number.parseFloat(metrics[label]);
  if (!Number.isFinite(value))
    throw new Error(`Published metric missing: ${label}`);
  return value;
}
const tasks = JSON.parse(contents[paths[3]]).tasks;
const gold = JSON.parse(contents[paths[4]]).answers;
const splits = JSON.parse(contents[paths[5]]);
const development = new Set(splits.development);
// These are existing public reference categories, never model-derived grades.
const category = (answer) =>
  answer.analysis_status === "ASSESSED"
    ? answer.molecular_consequence
    : answer.analysis_status === "UNSUPPORTED"
      ? answer.unsupported_region
      : answer.transcript_region;
const result = {
  schemaVersion: "0.1.0",
  provenance: {
    sourceCommit: "951fd3d21ab806de00f565233376496a8eeb42bd",
    repository: "https://github.com/arshadabbas-ai/agrogenome-eval",
    derivation:
      "Published aggregate tables and public benchmark records; no private capture inputs.",
    hashConvention:
      "SHA-256 over repository UTF-8 text normalized to LF line endings.",
    sources: paths.map((path) => ({
      path,
      sha256: createHash("sha256").update(contents[path]).digest("hex"),
    })),
  },
  pilot: {
    model: "GPT-6 High",
    provider: "OpenAI",
    identity: "Researcher-attested",
    interface: "Manual ChatGPT interface",
    checkpoint: null,
    temperature: null,
    providerSeed: null,
    toolPermissions: null,
    partition: "development",
    samplingSeed: 20261112,
    selected: count("Selected tasks"),
    attempted: count("Recorded attempts"),
    jsonValid: count("Syntactically valid JSON objects"),
    schemaValid: count("Schema-valid responses"),
    invalid: count("Invalid structured responses"),
    syntaxFailures: count("JSON syntax failures"),
    enumFailures: count("Enumeration failures"),
    exact: count("Strict exact matches"),
    scoreSum: count("Final score sum"),
    refusals: count("Refusals"),
    abstentions: count("Explicit abstentions"),
    missing: count("Missing outcomes or responses"),
    markdownFences: 7,
    uncertainCopies: 2,
    species: table("| Species |").map((row) => ({
      name: row[0],
      selected: +row[1],
      valid: +row[2],
      invalid: +row[3],
      exact: +row[4],
    })),
    categories: table("| Gold category |").map((row) => ({
      category: row[0],
      selected: +row[1],
      exact: +row[2],
      invalid: +row[3],
    })),
    statuses: table("| Gold analysis status |").map((row) => ({
      status: row[0],
      selected: +row[1],
      exact: +row[2],
      invalid: +row[3],
    })),
  },
  benchmark: {
    total: tasks.length,
    development: splits.development.length,
    evaluation: splits.evaluation.length,
    transcripts: [
      ...new Map(
        tasks.map((task) => [
          task.input.transcript_accession,
          {
            species: task.input.scientific_name,
            accession: task.input.transcript_accession,
            length: task.input.transcript_length,
            cdsStart: task.input.cds_start,
            cdsEnd: task.input.cds_end,
            protein: task.input.protein_accession,
            refseqStatus: task.input.refseq_status,
          },
        ]),
      ).values(),
    ],
    tasks: tasks.map((task) => ({
      id: task.task_id,
      species: task.input.scientific_name,
      accession: task.input.transcript_accession,
      partition: development.has(task.task_id) ? "development" : "evaluation",
      category: category(gold[task.task_id]),
      position: task.input.position,
      substitution: `${task.input.reference}>${task.input.alternative}`,
      question: task.question,
    })),
  },
};
if (
  !summary.includes("Seven captured responses") ||
  !summary.includes("Two further")
)
  throw new Error("Capture limitation source text changed; review derivation.");
const encoded = JSON.stringify(result, null, 2) + "\n";
const target = resolve(root, "web/src/data/public-data.v01.json");
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8").replace(/\r\n/g, "\n") !== encoded)
    throw new Error(
      "Public data is stale. Review source changes, then run npm run data:sync.",
    );
  console.log(
    "Public aggregates, 120 prompts, and six source hashes match the repository.",
  );
} else {
  writeFileSync(target, encoded);
  console.log("Wrote versioned public aggregate and benchmark data.");
}
