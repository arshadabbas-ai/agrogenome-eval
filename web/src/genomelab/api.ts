/**
 * GenomeLab API client with explicit deployment configuration.
 *
 * The Python engine (src/agrogenome_eval/sequence_analysis.py, exposed by
 * src/agrogenome_eval/api.py) is the only source of scientific results. This
 * module transports input to the configured API, bounds request size, and checks
 * that responses match the documented schema. It performs no DNA analysis.
 */

import { resolveApiBase } from "./config";
export const API_BASE = resolveApiBase(import.meta.env.VITE_GENOMELAB_API_URL, import.meta.env.PROD);
export const API_IS_LOCAL = API_BASE.startsWith("http://");
export const API_LABEL = API_IS_LOCAL ? "Local API" : "GenomeLab API";
export const MAX_BODY_BYTES = 1024 * 1024;
export const ANALYSIS_TIMEOUT_MS = 30_000;
export const HEALTH_TIMEOUT_MS = 4_000;
export const ENDPOINTS = {
  health: "/api/v1/health",
  dna: "/api/v1/genomelab/analyze-dna",
  fasta: "/api/v1/genomelab/analyze-fasta",
} as const;

export type InputMode = "dna" | "fasta";
export type Nucleotide = "A" | "T" | "G" | "C";
export const NUCLEOTIDES: readonly Nucleotide[] = ["A", "T", "G", "C"];

export interface SequenceAnalysis {
  sequence: string;
  length: number;
  nucleotide_counts: Record<Nucleotide, number>;
  gc_percentage: number;
  complement: string;
  reverse_complement: string;
  record_id?: string;
  description?: string;
}

export interface AnalysisEnvelope {
  api_schema_version: "1.0";
  input_mode: InputMode;
  engine_version: string;
  scientific_limitations: string[];
  result: SequenceAnalysis;
}

/** A validated response, plus the exact JSON text the Python service returned. */
export interface AnalysisOutcome {
  envelope: AnalysisEnvelope;
  rawJson: string;
  endpoint: string;
  receivedAt: string;
}

export type GenomeLabErrorKind =
  | "empty"
  | "too_large"
  | "unreachable"
  | "timeout"
  | "rejected"
  | "malformed"
  | "cancelled";

export class GenomeLabError extends Error {
  constructor(
    readonly kind: GenomeLabErrorKind,
    message: string,
    readonly code?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GenomeLabError";
  }
}

const encoder = new TextEncoder();

/** Byte size of the exact JSON body sent to analyze-dna. */
export function dnaRequestBytes(sequence: string) {
  return encoder.encode(JSON.stringify({ sequence })).byteLength;
}

export function textBytes(text: string) {
  return encoder.encode(text).byteLength;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes.toLocaleString("en-US")} B`;
  const kib = bytes / 1024;
  return kib < 1024
    ? `${kib.toLocaleString("en-US", { maximumFractionDigits: 1 })} KiB`
    : `${(kib / 1024).toLocaleString("en-US", { maximumFractionDigits: 2 })} MiB`;
}

/** Exact byte counts for limit messages, where rounding could mislead. */
export const exactBytes = (bytes: number) =>
  `${bytes.toLocaleString("en-US")} bytes`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * Structural checks only: field presence and types, and internal consistency
 * that a well-formed engine response always satisfies. Values are never
 * recomputed or replaced; any mismatch rejects the whole response.
 */
export function parseAnalysis(
  value: unknown,
  mode: InputMode,
): AnalysisEnvelope {
  const fail = (detail: string): never => {
    throw new GenomeLabError(
      "malformed",
      `The API response did not match the GenomeLab 1.0 schema (${detail}). No result is shown.`,
    );
  };
  if (!isRecord(value)) return fail("not a JSON object");
  if (value.api_schema_version !== "1.0") fail("api_schema_version");
  if (value.input_mode !== mode) fail("input_mode");
  if (typeof value.engine_version !== "string" || !value.engine_version)
    fail("engine_version");
  const limits = value.scientific_limitations;
  if (!Array.isArray(limits) || !limits.every((item) => typeof item === "string"))
    fail("scientific_limitations");
  const result = value.result;
  if (!isRecord(result)) return fail("result");
  for (const field of ["sequence", "complement", "reverse_complement"])
    if (typeof result[field] !== "string") fail(field);
  if (!isCount(result.length) || result.length < 1) fail("length");
  const length = result.length as number;
  for (const field of ["sequence", "complement", "reverse_complement"])
    if ((result[field] as string).length !== length) fail(`${field} length`);
  for (const field of ["sequence", "complement", "reverse_complement"])
    if (!/^[ACGT]+$/.test(result[field] as string)) fail(`${field} alphabet`);
  const counts = result.nucleotide_counts;
  if (
    !isRecord(counts) ||
    Object.keys(counts).length !== 4 ||
    !NUCLEOTIDES.every((base) => isCount(counts[base]))
  )
    return fail("nucleotide_counts");
  if (NUCLEOTIDES.reduce((sum, base) => sum + (counts[base] as number), 0) !== length)
    fail("nucleotide_counts total");
  const gc = result.gc_percentage;
  if (typeof gc !== "number" || !Number.isFinite(gc) || gc < 0 || gc > 100)
    fail("gc_percentage");
  if (mode === "fasta") {
    if (typeof result.record_id !== "string" || !result.record_id)
      fail("record_id");
    if (typeof result.description !== "string") fail("description");
  }
  return value as unknown as AnalysisEnvelope;
}

function combineSignals(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forward = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", forward, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", forward);
    },
  };
}

const unreachableMessage = API_IS_LOCAL
  ? `The local GenomeLab API could not be reached at ${API_BASE}. Start it with python -m agrogenome_eval.api, then open npm run dev at http://127.0.0.1:5173.`
  : `GenomeLab could not be reached at ${API_BASE}. Try again later; other Studio pages remain available.`;

async function request(
  path: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
) {
  const combined = combineSignals(signal, timeoutMs);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: combined.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    const text = await response.text();
    return { response, text };
  } catch (error) {
    if (signal?.aborted)
      throw new GenomeLabError("cancelled", "Analysis was cancelled.");
    if (combined.timedOut())
      throw new GenomeLabError(
        "timeout",
        `The ${API_LABEL} did not respond within ${Math.round(timeoutMs / 1000)} seconds. Check that it is running, then try again.`,
      );
    if (error instanceof GenomeLabError) throw error;
    throw new GenomeLabError("unreachable", unreachableMessage);
  } finally {
    combined.dispose();
  }
}

export async function checkHealth(signal?: AbortSignal) {
  const { response, text } = await request(
    ENDPOINTS.health,
    { method: "GET" },
    signal,
    HEALTH_TIMEOUT_MS,
  );
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (
    !response.ok ||
    !isRecord(body) ||
    body.status !== "ok" ||
    body.api_version !== "1.0"
  )
    throw new GenomeLabError(
      "malformed",
      "The service did not return the GenomeLab 1.0 health response.",
    );
  return { apiVersion: "1.0" as const };
}

const errorGuidance: Record<string, string> = {
  invalid_dna:
    "Use only the letters A, C, G and T, with no spaces, line breaks, gaps, RNA U or ambiguity codes. For multi-line sequences, use FASTA format.",
  invalid_fasta:
    "Provide exactly one record: a header line starting with “>” and an identifier, followed by A/C/G/T sequence lines, in UTF-8 text.",
  body_too_large: "Reduce the input to at most 1 MiB, including the request envelope.",
  forbidden_origin: API_IS_LOCAL ?
    "Open the Studio through “npm run dev” at http://127.0.0.1:5173; the API rejects other browser origins." : "This Studio origin is not approved by the API operator.",
  invalid_host: `Use the configured API at ${API_BASE}.`,
  rate_limited: "The request budget is exhausted. Wait before trying again.",
  busy: "The analysis service is busy. Try again shortly.",
  request_timeout: "The upload deadline was exceeded.",
  analysis_timeout: "The analysis response deadline was exceeded.",
  unsupported_media_type: "The request format was not accepted by the API.",
  invalid_request: "The request did not match the documented schema.",
  internal_error: "The engine could not complete this analysis.",
};

function rejection(status: number, text: string) {
  let detail: { code?: unknown; message?: unknown } | undefined;
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body) && isRecord(body.error)) detail = body.error;
  } catch {
    /* Non-JSON error bodies are reported generically. */
  }
  const code = typeof detail?.code === "string" ? detail.code : undefined;
  const serverMessage =
    typeof detail?.message === "string" ? detail.message : undefined;
  const guidance = code ? errorGuidance[code] : undefined;
  return new GenomeLabError(
    "rejected",
    [serverMessage ?? `The API returned HTTP ${status}.`, guidance]
      .filter(Boolean)
      .join(" "),
    code,
    status,
  );
}

export type AnalysisInput =
  | { mode: "dna"; sequence: string }
  | { mode: "fasta"; bytes: ArrayBuffer | Uint8Array };

/** Size and emptiness checks that need no scientific knowledge. */
export function preflight(input: AnalysisInput) {
  if (input.mode === "dna") {
    if (!input.sequence)
      throw new GenomeLabError("empty", "Enter a DNA sequence to analyze.");
    if (dnaRequestBytes(input.sequence) > MAX_BODY_BYTES)
      throw new GenomeLabError(
        "too_large",
        `This request would be ${exactBytes(dnaRequestBytes(input.sequence))}. The ${API_IS_LOCAL ? "local API" : "API"} accepts at most ${exactBytes(MAX_BODY_BYTES)} (1 MiB) per request; shorten the sequence.`,
      );
    return;
  }
  if (!input.bytes.byteLength)
    throw new GenomeLabError(
      "empty",
      "Paste one FASTA record or choose a FASTA file to analyze.",
    );
  if (input.bytes.byteLength > MAX_BODY_BYTES)
    throw new GenomeLabError(
      "too_large",
      `This FASTA input is ${exactBytes(input.bytes.byteLength)}. The ${API_IS_LOCAL ? "local API" : "API"} accepts at most ${exactBytes(MAX_BODY_BYTES)} (1 MiB) per request.`,
    );
}

export async function analyze(
  input: AnalysisInput,
  signal?: AbortSignal,
): Promise<AnalysisOutcome> {
  preflight(input);
  const endpoint = input.mode === "dna" ? ENDPOINTS.dna : ENDPOINTS.fasta;
  const init: RequestInit =
    input.mode === "dna"
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sequence: input.sequence }),
        }
      : {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: input.bytes as BodyInit,
        };
  const { response, text } = await request(
    endpoint,
    init,
    signal,
    ANALYSIS_TIMEOUT_MS,
  );
  if (signal?.aborted)
    throw new GenomeLabError("cancelled", "Analysis was cancelled.");
  if (!response.ok) throw rejection(response.status, text);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new GenomeLabError(
      "malformed",
      "The API response was not valid JSON. No result is shown.",
    );
  }
  return {
    envelope: parseAnalysis(body, input.mode),
    rawJson: text,
    endpoint,
    receivedAt: new Date().toISOString(),
  };
}

/**
 * The GC value exactly as the engine serialized it (e.g. "50.0"), read from the
 * raw response text. Falls back to JavaScript's rendering if the literal cannot
 * be located or does not parse to the validated number.
 */
export function rawGcLiteral(outcome: AnalysisOutcome) {
  const value = outcome.envelope.result.gc_percentage;
  // A quote preceded by a backslash would be inside a JSON string value.
  const match = /(?<!\\)"gc_percentage"\s*:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
    outcome.rawJson,
  );
  return match && Number(match[1]) === value ? match[1] : String(value);
}

/**
 * Export document. The Python response is embedded verbatim, so floating-point
 * values keep the engine's exact serialization rather than being re-encoded.
 */
export function exportDocument(outcome: AnalysisOutcome) {
  return (
    "{\n" +
    `  "export_format": "genomelab-analysis-export/1",\n` +
    `  "exported_from": "BioEval Studio GenomeLab",\n` +
    `  "api_endpoint": ${JSON.stringify(`${API_BASE}${outcome.endpoint}`)},\n` +
    `  "received_at": ${JSON.stringify(outcome.receivedAt)},\n` +
    `  "api_response": ${outcome.rawJson.trim()}\n` +
    "}\n"
  );
}
