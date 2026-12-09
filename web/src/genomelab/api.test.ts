import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANALYSIS_TIMEOUT_MS,
  GenomeLabError,
  MAX_BODY_BYTES,
  analyze,
  checkHealth,
  dnaRequestBytes,
  exportDocument,
  parseAnalysis,
  preflight,
  rawGcLiteral,
} from "./api";
import { formatSequence } from "./format";
import {
  DNA_AAGC,
  DNA_ACG,
  FASTA_RECORD,
  HEALTH_OK,
  installServer,
  rejectDna,
} from "./testServer";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GenomeLabError);
    return error as GenomeLabError;
  }
  throw new Error("Expected a GenomeLabError");
}

describe("GenomeLab API contract", () => {
  it("posts raw DNA as exact JSON to the loopback endpoint without credentials", async () => {
    const { calls } = installServer({ dna: { status: 200, body: DNA_AAGC } });
    const outcome = await analyze({ mode: "dna", sequence: "aagc" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:8000/api/v1/genomelab/analyze-dna",
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"sequence":"aagc"}',
      credentials: "omit",
    });
    expect(outcome.envelope.result).toEqual({
      sequence: "AAGC",
      length: 4,
      nucleotide_counts: { A: 2, T: 0, G: 1, C: 1 },
      gc_percentage: 50,
      complement: "TTCG",
      reverse_complement: "GCTT",
    });
    expect(outcome.rawJson).toBe(DNA_AAGC);
  });

  it("sends FASTA bytes unchanged as application/octet-stream", async () => {
    const { calls } = installServer({
      fasta: { status: 200, body: FASTA_RECORD },
    });
    const bytes = new Uint8Array([0x3e, 0x64, 0x0d, 0x0a, 0x41, 0xff]);
    const outcome = await analyze({ mode: "fasta", bytes });
    expect(calls[0].url).toBe(
      "http://127.0.0.1:8000/api/v1/genomelab/analyze-fasta",
    );
    expect(calls[0].headers["content-type"]).toBe("application/octet-stream");
    expect(calls[0].body).toBe(bytes);
    expect(outcome.envelope.result.record_id).toBe("demo_1");
    expect(outcome.envelope.result.description).toBe(
      "demo_1  synthetic  record",
    );
  });

  it("keeps the engine's exact numeric serialization in exports", async () => {
    installServer({ dna: { status: 200, body: DNA_AAGC } });
    const outcome = await analyze({ mode: "dna", sequence: "AAGC" });
    const exported = exportDocument(outcome);
    expect(exported).toContain('"gc_percentage":50.0');
    expect(JSON.parse(exported).api_response).toEqual(JSON.parse(DNA_AAGC));
    expect(JSON.parse(exported).api_endpoint).toBe(
      "http://127.0.0.1:8000/api/v1/genomelab/analyze-dna",
    );

    installServer({ dna: { status: 200, body: DNA_ACG } });
    const precise = exportDocument(
      await analyze({ mode: "dna", sequence: "ACG" }),
    );
    expect(precise).toContain('"gc_percentage":66.66666666666667');
  });

  it("shows the GC literal exactly as the engine serialized it", async () => {
    installServer({ dna: { status: 200, body: DNA_AAGC } });
    expect(rawGcLiteral(await analyze({ mode: "dna", sequence: "AAGC" }))).toBe(
      "50.0",
    );
    installServer({ dna: { status: 200, body: DNA_ACG } });
    expect(rawGcLiteral(await analyze({ mode: "dna", sequence: "ACG" }))).toBe(
      "66.66666666666667",
    );
    // A look-alike inside a string value is ignored.
    const decoy = FASTA_RECORD.replace(
      '"description":"demo_1  synthetic  record"',
      '"description":"demo_1 \\"gc_percentage\\":99.0"',
    );
    const parsed = JSON.parse(decoy);
    expect(
      rawGcLiteral({
        envelope: parsed,
        rawJson: decoy,
        endpoint: "",
        receivedAt: "",
      }),
    ).toBe("50.0");
  });

  it("stops empty and oversized input before any request", async () => {
    const { fetchMock } = installServer({});
    expect(
      (await failure(analyze({ mode: "dna", sequence: "" }))).kind,
    ).toBe("empty");
    expect(
      (await failure(analyze({ mode: "fasta", bytes: new Uint8Array() }))).kind,
    ).toBe("empty");
    const envelope = dnaRequestBytes("");
    const fits = "A".repeat(MAX_BODY_BYTES - envelope);
    expect(dnaRequestBytes(fits)).toBe(MAX_BODY_BYTES);
    expect(() => preflight({ mode: "dna", sequence: fits })).not.toThrow();
    expect(
      (await failure(analyze({ mode: "dna", sequence: fits + "A" }))).kind,
    ).toBe("too_large");
    expect(() =>
      preflight({ mode: "fasta", bytes: new Uint8Array(MAX_BODY_BYTES) }),
    ).not.toThrow();
    expect(
      (
        await failure(
          analyze({ mode: "fasta", bytes: new Uint8Array(MAX_BODY_BYTES + 1) }),
        )
      ).kind,
    ).toBe("too_large");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports engine rejections with their code and recovery guidance", async () => {
    installServer({ dna: rejectDna });
    const error = await failure(analyze({ mode: "dna", sequence: "ACGN" }));
    expect(error).toMatchObject({
      kind: "rejected",
      code: "invalid_dna",
      status: 422,
    });
    expect(error.message).toMatch(/A\/C\/G\/T only/);
    expect(error.message).toMatch(/use FASTA format/);
  });

  it("distinguishes unreachable, timed-out and cancelled requests", async () => {
    installServer({ dna: "network-error" });
    expect(
      (await failure(analyze({ mode: "dna", sequence: "ACGT" }))).kind,
    ).toBe("unreachable");

    vi.useFakeTimers();
    installServer({ dna: "hang" });
    const timedOut = failure(analyze({ mode: "dna", sequence: "ACGT" }));
    await vi.advanceTimersByTimeAsync(ANALYSIS_TIMEOUT_MS);
    expect((await timedOut).kind).toBe("timeout");
    vi.useRealTimers();

    const { calls } = installServer({ dna: "hang" });
    const controller = new AbortController();
    const cancelled = failure(
      analyze({ mode: "dna", sequence: "ACGT" }, controller.signal),
    );
    controller.abort();
    expect((await cancelled).kind).toBe("cancelled");
    expect(calls[0].signal?.aborted).toBe(true);
  });

  it.each([
    ["non-JSON", "<html>oops</html>"],
    ["missing result", '{"api_schema_version":"1.0","input_mode":"dna"}'],
    ["wrong mode", DNA_AAGC.replace('"input_mode":"dna"', '"input_mode":"fasta"')],
    ["wrong schema", DNA_AAGC.replace('"api_schema_version":"1.0"', '"api_schema_version":"2.0"')],
    ["string count", DNA_AAGC.replace('"A":2', '"A":"2"')],
    ["count total", DNA_AAGC.replace('"A":2', '"A":3')],
    ["length mismatch", DNA_AAGC.replace('"complement":"TTCG"', '"complement":"TTC"')],
    ["GC out of range", DNA_AAGC.replace("50.0", "150.0")],
    ["lowercase sequence", DNA_AAGC.replace('"sequence":"AAGC"', '"sequence":"aagc"')],
    ["non-DNA complement", DNA_AAGC.replace('"complement":"TTCG"', '"complement":"TTCX"')],
    ["RNA reverse complement", DNA_AAGC.replace('"reverse_complement":"GCTT"', '"reverse_complement":"GCUU"')],
  ])("rejects a malformed success response (%s)", async (_label, body) => {
    installServer({ dna: { status: 200, body } });
    const error = await failure(analyze({ mode: "dna", sequence: "AAGC" }));
    expect(error.kind).toBe("malformed");
    expect(error.message).toMatch(/No result is shown/);
  });

  it("requires FASTA identifiers in FASTA responses", () => {
    const body = JSON.parse(FASTA_RECORD);
    delete body.result.record_id;
    expect(() => parseAnalysis(body, "fasta")).toThrow(GenomeLabError);
  });

  it("checks health with a GET and validates the reply", async () => {
    const { calls } = installServer({ health: { status: 200, body: HEALTH_OK } });
    await expect(checkHealth()).resolves.toEqual({ apiVersion: "1.0" });
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:8000/api/v1/health",
      method: "GET",
      body: undefined,
    });
    installServer({ health: { status: 200, body: '{"status":"maybe"}' } });
    await expect(checkHealth()).rejects.toBeInstanceOf(GenomeLabError);
  });
});

describe("sequence display layout", () => {
  it("groups by ten and numbers lines of sixty without altering bases", () => {
    const sequence = "ACGT".repeat(40); // 160 bases
    const text = formatSequence(sequence);
    const lines = text.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0].startsWith("  1  ACGTACGTAC GTACGTACGT")).toBe(true);
    expect(lines[1].startsWith(" 61  ")).toBe(true);
    expect(lines[2].startsWith("121  ")).toBe(true);
    expect(text.replace(/^\s*\d+\s+/gm, "").replace(/[\s]/g, "")).toBe(
      sequence,
    );
  });
  it("limits the preview length", () => {
    const text = formatSequence("A".repeat(200), 120);
    expect(text.replace(/^\s*\d+\s+/gm, "").replace(/\s/g, "")).toHaveLength(
      120,
    );
  });
});
