/**
 * Deterministic stand-in for the local FastAPI service, used by unit tests.
 * Response bodies mirror the documented GenomeLab 1.0 contract; scientific
 * values are fixed fixtures copied from the Python engine's documented output,
 * never computed here.
 */
import { vi } from "vitest";

export const LIMITS = [
  "Unambiguous A/C/G/T DNA only; exactly one record for FASTA.",
  "Descriptive sequence facts only; no species, phenotype, function, or clinical inference.",
  "Complement retains input order (3-prime to 5-prime); reverse complement is 5-prime to 3-prime.",
];

/** Exact JSON text as FastAPI serializes it for AAGC (note "50.0"). */
export const DNA_AAGC =
  '{"api_schema_version":"1.0","input_mode":"dna","engine_version":"0.1.0","scientific_limitations":' +
  JSON.stringify(LIMITS) +
  ',"result":{"sequence":"AAGC","length":4,"nucleotide_counts":{"A":2,"T":0,"G":1,"C":1},"gc_percentage":50.0,"complement":"TTCG","reverse_complement":"GCTT"}}';

/** ACG: a GC value whose full-precision float serialization must survive export. */
export const DNA_ACG =
  '{"api_schema_version":"1.0","input_mode":"dna","engine_version":"0.1.0","scientific_limitations":' +
  JSON.stringify(LIMITS) +
  ',"result":{"sequence":"ACG","length":3,"nucleotide_counts":{"A":1,"T":0,"G":1,"C":1},"gc_percentage":66.66666666666667,"complement":"TGC","reverse_complement":"CGT"}}';

export const FASTA_RECORD =
  '{"api_schema_version":"1.0","input_mode":"fasta","engine_version":"0.1.0","scientific_limitations":' +
  JSON.stringify(LIMITS) +
  ',"result":{"record_id":"demo_1","description":"demo_1  synthetic  record","sequence":"ACGTAC","length":6,"nucleotide_counts":{"A":2,"T":1,"G":1,"C":2},"gc_percentage":50.0,"complement":"TGCATG","reverse_complement":"GTACGT"}}';

export const HEALTH_OK = '{"status":"ok","api_version":"1.0"}';

export type Reply =
  | { status: number; body: string }
  | "network-error"
  | "hang";

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal | null;
  credentials?: RequestCredentials;
}

export function installServer(
  routes: Partial<Record<"health" | "dna" | "fasta", Reply | (() => Reply)>>,
) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(
    (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
      const url = String(input);
      calls.push({
        url,
        method: init.method ?? "GET",
        headers: Object.fromEntries(new Headers(init.headers).entries()),
        body: init.body,
        signal: init.signal,
        credentials: init.credentials,
      });
      const key = url.endsWith("/api/v1/health")
        ? "health"
        : url.endsWith("/analyze-dna")
          ? "dna"
          : url.endsWith("/analyze-fasta")
            ? "fasta"
            : undefined;
      const route = key ? routes[key] : undefined;
      const reply = typeof route === "function" ? route() : route;
      return new Promise((resolve, reject) => {
        const signal = init.signal;
        const abort = () =>
          reject(new DOMException("The operation was aborted.", "AbortError"));
        if (signal?.aborted) return abort();
        signal?.addEventListener("abort", abort, { once: true });
        if (!reply || reply === "network-error")
          return reject(new TypeError("Failed to fetch"));
        if (reply === "hang") return;
        resolve(
          new Response(reply.body, {
            status: reply.status,
            headers: { "Content-Type": "application/json" },
          }),
        );
      });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

export const rejectDna = {
  status: 422,
  body: '{"error":{"code":"invalid_dna","message":"DNA must be nonempty A/C/G/T only, without whitespace."}}',
};
export const rejectFasta = {
  status: 422,
  body: '{"error":{"code":"invalid_fasta","message":"Expected one valid UTF-8 FASTA record with unambiguous DNA."}}',
};
