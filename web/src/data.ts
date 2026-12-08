import publicData from "./data/public-data.v01.json";

export const data = publicData;
export const pilot = data.pilot;
export const categories = [
  "FIVE_PRIME_UTR",
  "MISSENSE",
  "START_CODON",
  "STOP_GAINED",
  "SYNONYMOUS",
  "TERMINAL_STOP_CODON",
  "THREE_PRIME_UTR",
];
export const labels: Record<string, string> = {
  FIVE_PRIME_UTR: "5′ UTR",
  THREE_PRIME_UTR: "3′ UTR",
  MISSENSE: "Missense",
  SYNONYMOUS: "Synonymous",
  STOP_GAINED: "Stop-gained",
  START_CODON: "Start codon",
  TERMINAL_STOP_CODON: "Terminal stop codon",
};
export const repository = data.provenance.repository;
export const docs = (path: string) =>
  `${repository}/blob/${data.provenance.sourceCommit}/${path}`;
export const percent = (numerator: number, denominator: number) =>
  denominator ? (numerator / denominator) * 100 : null;
export const formatPercent = (value: number | null) =>
  value === null ? "Not measured" : `${value.toFixed(2)}%`;
export type BenchmarkTask = (typeof data.benchmark.tasks)[number];
export const limitations = [
  [
    "Identity",
    "GPT-6 High identity is researcher-attested; provider origin is independently unverified.",
  ],
  [
    "Biological grading",
    "Twelve invalid responses were rejected before biological grading. Their biological correctness is not comprehensively measured.",
  ],
  [
    "Sampling",
    "Fourteen development tasks share two source transcripts. They cannot establish general plant-genomics competence.",
  ],
  [
    "Public answers",
    "All benchmark gold answers are public. Prior exposure and contamination cannot be excluded.",
  ],
  [
    "Schema disclosure",
    "Original prompts omitted exact UTR enum spellings and required one-letter amino-acid notation.",
  ],
  [
    "Capture fidelity",
    "Two responses contain uncertain copying transformations. Seven captured responses contain Markdown fences.",
  ],
];
