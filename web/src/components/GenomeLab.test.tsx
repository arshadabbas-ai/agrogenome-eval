import {
  act,
  fireEvent,
  getDefaultNormalizer,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import {
  DNA_AAGC,
  DNA_ACG,
  FASTA_RECORD,
  HEALTH_OK,
  installServer,
  rejectDna,
  rejectFasta,
  type Call,
  type Reply,
} from "../genomelab/testServer";

afterEach(() => {
  vi.unstubAllGlobals();
});

const healthy: Reply = { status: 200, body: HEALTH_OK };
const posts = (calls: Call[]) =>
  calls.filter((call) => call.method === "POST");

async function openLab() {
  history.replaceState(null, "", "#genomelab");
  const user = userEvent.setup();
  render(<App />);
  // GenomeLab is lazy-loaded; wait for its form. The first full App render
  // and role query in a cold jsdom worker take ~1.2 s even unloaded (later
  // renders ~35 ms), so this readiness wait gets more than the 1 s default.
  // Only the wait budget changes; every assertion is unchanged.
  await screen.findByRole(
    "heading",
    { name: "Sequence input" },
    { timeout: 10_000 },
  );
  return user;
}
const sequenceBox = () => screen.getByRole("textbox", { name: /DNA sequence|FASTA record/ });
const analyzeButton = () => screen.getByRole("button", { name: /^Analyz/ });

describe("GenomeLab route", () => {
  it("adds a sixth route with its own heading, description and boundaries", async () => {
    installServer({ health: healthy });
    await openLab();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Interactive DNA Sequence Analysis",
      }),
    ).toBeVisible();
    expect(document.title).toBe(
      "BioEval Studio · Interactive DNA Sequence Analysis",
    );
    const nav = screen.getByRole("navigation");
    expect(within(nav).getAllByRole("link")).toHaveLength(6);
    expect(within(nav).getByRole("link", { name: "GenomeLab" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByText(/Descriptive facts only/)).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Limitations & reproducibility" }),
    ).toBeVisible();
    // Pilot benchmark framing is not presented as DNA analysis output.
    expect(screen.queryByText(/Strict accuracy includes/)).toBeNull();
    expect(screen.queryByText("Keep the evidence in context")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Download public data" }),
    ).toBeNull();
    expect(await screen.findByText("Local API connected · v1.0")).toBeVisible();
  });

  it("renders all six routes and keeps the original five independent of the API", async () => {
    const { fetchMock } = installServer({});
    render(<App />);
    const expected: [string, string][] = [
      ["overview", "Evaluation overview"],
      ["results", "Results, with their denominators"],
      ["benchmark", "Explore the public benchmark"],
      ["methodology", "Trace the evidence"],
      ["about", "About AgroGenome-Eval"],
    ];
    for (const [hash, title] of expected) {
      history.replaceState(null, "", `#${hash}`);
      fireEvent(window, new HashChangeEvent("hashchange"));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
      expect(
        screen.getByRole("heading", { name: "Keep the evidence in context" }),
      ).toBeVisible();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    history.replaceState(null, "", "#genomelab");
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Interactive DNA Sequence Analysis",
    );
    expect(
      await screen.findByRole(
        "heading",
        { name: "Sequence input" },
        { timeout: 10_000 },
      ),
    ).toBeVisible();
  });

  it("reports an offline API without affecting the page", async () => {
    installServer({ health: "network-error" });
    await openLab();
    expect(await screen.findByText("Local API unavailable")).toBeVisible();
    expect(screen.getByText(/Every other Studio page works/)).toBeVisible();
    expect(analyzeButton()).toBeEnabled();
  });
});

describe("GenomeLab analysis", () => {
  it("sends nothing until Analyze and shows the exact Python result", async () => {
    const { calls } = installServer({
      health: healthy,
      dna: { status: 200, body: DNA_ACG },
    });
    const user = await openLab();
    await user.type(sequenceBox(), "  acg \n");
    expect(posts(calls)).toHaveLength(0);
    await user.click(analyzeButton());
    expect(await screen.findByTestId("genomelab-results")).toBeVisible();
    expect(posts(calls)).toHaveLength(1);
    // Only outer whitespace is removed; validation stays with the engine.
    expect(posts(calls)[0].body).toBe('{"sequence":"acg"}');
    const results = screen.getByTestId("genomelab-results");
    expect(within(results).getByText("66.67%")).toBeVisible();
    expect(within(results).getByText("66.66666666666667")).toBeVisible();
    const composition = within(results).getByRole("table");
    const rows = within(composition).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "NucleotideCountShare of lengthProportion bar",
      "AAdenine133.33%",
      "TThymine00.00%",
      "GGuanine133.33%",
      "CCytosine133.33%",
      "Total3100.00%",
    ]);
    expect(
      within(results).getByRole("region", { name: "Normalized sequence, 5′→3′" }),
    ).toHaveTextContent("1 ACG");
    expect(
      within(results).getByRole("region", { name: "Complement, 3′→5′" }),
    ).toHaveTextContent("1 TGC");
    expect(
      within(results).getByRole("region", {
        name: "Reverse complement, 5′→3′",
      }),
    ).toHaveTextContent("1 CGT");
    expect(screen.getByTestId("genomelab-announcer")).toHaveTextContent(
      "Analysis complete: 3 nucleotides, GC 66.67%.",
    );
  });

  it("keeps sequences out of the URL and browser storage", async () => {
    installServer({ health: healthy, dna: { status: 200, body: DNA_AAGC } });
    const user = await openLab();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await screen.findByTestId("genomelab-results");
    expect(location.href).not.toMatch(/AAGC/i);
    for (const [, value] of setItem.mock.calls) expect(value).not.toMatch(/AAGC/i);
    for (let i = 0; i < localStorage.length; i++)
      expect(localStorage.getItem(localStorage.key(i)!)).not.toMatch(/AAGC/i);
    expect(sessionStorage.length).toBe(0);
  });

  it("validates empty and oversized input accessibly without sending", async () => {
    const { calls } = installServer({ health: healthy });
    const user = await openLab();
    await user.click(analyzeButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Enter a DNA sequence to analyze.");
    expect(sequenceBox()).toHaveFocus();
    expect(sequenceBox()).toHaveAttribute("aria-invalid", "true");
    expect(sequenceBox().getAttribute("aria-describedby")).toContain(alert.id);

    fireEvent.change(sequenceBox(), {
      target: { value: "A".repeat(1024 * 1024) },
    });
    await user.click(analyzeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /This request would be 1,048,591\sbytes\. The local API accepts at most 1,048,576\sbytes/,
    );
    expect(posts(calls)).toHaveLength(0);
  });

  it("replaces a stale server error with a new local validation error", async () => {
    installServer({ health: healthy, dna: rejectDna });
    const user = await openLab();
    await user.type(sequenceBox(), "ACGN");
    await user.click(analyzeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid_dna");
    await user.clear(sequenceBox());
    await user.click(analyzeButton());
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent("Enter a DNA sequence to analyze.");
  });

  it("shows engine rejections as errors with no result", async () => {
    installServer({ health: healthy, dna: rejectDna });
    const user = await openLab();
    await user.type(sequenceBox(), "ACGN");
    await user.click(analyzeButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The engine rejected this input");
    expect(alert).toHaveTextContent("invalid_dna");
    expect(screen.queryByTestId("genomelab-results")).toBeNull();
    expect(sequenceBox()).toHaveAttribute("aria-invalid", "true");
  });

  it("explains an unreachable API and a malformed response", async () => {
    let dna: Reply = "network-error";
    installServer({ health: healthy, dna: () => dna });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not be reached at http:\/\/127\.0\.0\.1:8000/,
    );
    expect(await screen.findByText("Local API unavailable")).toBeVisible();

    dna = { status: 200, body: DNA_AAGC.replace('"A":2', '"A":"two"') };
    await user.click(analyzeButton());
    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert).toHaveTextContent("Unexpected API response"),
    );
    expect(screen.queryByTestId("genomelab-results")).toBeNull();
  });

  it("ignores repeated activation while a request is in flight", async () => {
    const { calls } = installServer({ health: healthy, dna: "hang" });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    const button = analyzeButton();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.keyDown(sequenceBox(), { key: "Enter", ctrlKey: true });
    await screen.findByRole("heading", { name: "Analyzing…" });
    expect(posts(calls)).toHaveLength(1);
    // aria-disabled keeps focus on the button; activation is still ignored.
    expect(analyzeButton()).toHaveAttribute("aria-disabled", "true");
    await user.click(analyzeButton());
    expect(posts(calls)).toHaveLength(1);
    expect(sequenceBox()).toHaveAttribute("readonly");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("cancels in-flight requests and discards late answers", async () => {
    const { calls } = installServer({ health: healthy, dna: "hang" });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(posts(calls)[0].signal?.aborted).toBe(true);
    expect(screen.getByRole("heading", { name: "No analysis yet" })).toBeVisible();
    expect(screen.getByText("Analysis cancelled.")).toBeInTheDocument();
    expect(sequenceBox()).toHaveValue("AAGC");
  });

  it("clears input and aborts the request when Clear is used mid-analysis", async () => {
    const { calls } = installServer({ health: healthy, dna: "hang" });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(posts(calls)[0].signal?.aborted).toBe(true);
    expect(sequenceBox()).toHaveValue("");
    await waitFor(() => expect(sequenceBox()).toHaveFocus());
    expect(screen.getByRole("heading", { name: "No analysis yet" })).toBeVisible();
  });

  it("keeps keyboard focus on a control through Analyze, Cancel and late results", async () => {
    let dna: Reply = "hang";
    installServer({ health: healthy, dna: () => dna });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    analyzeButton().focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Analyzing…" });
    expect(analyzeButton()).toHaveFocus();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(analyzeButton()).toHaveFocus());
    // A result arriving while Cancel has focus moves focus to Analyze.
    dna = { status: 200, body: DNA_AAGC };
    await user.keyboard("{Enter}");
    await screen.findByTestId("genomelab-results");
    await waitFor(() => expect(analyzeButton()).toHaveFocus());
  });

  it("aborts the request when navigating away", async () => {
    const { calls } = installServer({ health: healthy, dna: "hang" });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    act(() => {
      history.replaceState(null, "", "#overview");
      fireEvent(window, new HashChangeEvent("hashchange"));
    });
    expect(posts(calls)[0].signal?.aborted).toBe(true);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Evaluation overview",
    );
  });

  it("marks results stale when the input changes", async () => {
    installServer({ health: healthy, dna: { status: 200, body: DNA_AAGC } });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await screen.findByTestId("genomelab-results");
    expect(screen.queryByText("Input changed.")).toBeNull();
    await user.type(sequenceBox(), "T");
    expect(screen.getByText("Input changed.")).toBeVisible();
  });

  it("supports Ctrl+Enter and keyboard-only operation", async () => {
    const { calls } = installServer({
      health: healthy,
      dna: { status: 200, body: DNA_AAGC },
    });
    const user = await openLab();
    await screen.findByText("Local API connected · v1.0");
    sequenceBox().focus();
    await user.keyboard("AAGC{Control>}{Enter}{/Control}");
    await screen.findByTestId("genomelab-results");
    expect(posts(calls)).toHaveLength(1);
    // Raw DNA → FASTA via arrow keys within the radio group.
    screen.getByRole("radio", { name: "Raw DNA" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "FASTA (one record)" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "FASTA record" })).toBeVisible();
  });
});

describe("GenomeLab FASTA input", () => {
  it("analyzes a pasted single record and shows header metadata", async () => {
    const { calls } = installServer({
      health: healthy,
      fasta: { status: 200, body: FASTA_RECORD },
    });
    const user = await openLab();
    await user.click(screen.getByRole("radio", { name: "FASTA (one record)" }));
    fireEvent.change(sequenceBox(), {
      target: { value: ">demo_1  synthetic  record\nACG\nTAC\n" },
    });
    await user.click(analyzeButton());
    const results = await screen.findByTestId("genomelab-results");
    const body = posts(calls)[0].body as Uint8Array;
    expect(new TextDecoder().decode(body)).toBe(
      ">demo_1  synthetic  record\nACG\nTAC\n",
    );
    expect(posts(calls)[0].headers["content-type"]).toBe(
      "application/octet-stream",
    );
    expect(within(results).getAllByText("demo_1")).not.toHaveLength(0);
    // Header spacing is preserved exactly as returned.
    expect(
      within(results).getByText("demo_1  synthetic  record", {
        normalizer: getDefaultNormalizer({ collapseWhitespace: false }),
      }),
    ).toBeVisible();
  });

  it("uploads chosen file bytes unchanged and supports removing the file", async () => {
    const { calls } = installServer({
      health: healthy,
      fasta: { status: 200, body: FASTA_RECORD },
    });
    const user = await openLab();
    await user.click(screen.getByRole("radio", { name: "FASTA (one record)" }));
    const bytes = new Uint8Array([0x3e, 0x64, 0x0d, 0x0a, 0x41, 0x43]);
    await user.upload(
      screen.getByLabelText("FASTA file"),
      new File([bytes], "record.fa", { type: "" }),
    );
    expect(await screen.findByText("record.fa")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Remove File" })).toHaveFocus(),
    );
    await user.click(analyzeButton());
    await screen.findByTestId("genomelab-results");
    expect([...new Uint8Array(posts(calls)[0].body as ArrayBuffer)]).toEqual([
      ...bytes,
    ]);
    await user.click(screen.getByRole("button", { name: "Remove File" }));
    expect(screen.queryByText("record.fa")).toBeNull();
    await waitFor(() => expect(sequenceBox()).toHaveFocus());
    expect(screen.getByText("Input changed.")).toBeVisible();
  });

  it("refuses files over 1 MiB without reading or sending them", async () => {
    const { calls } = installServer({ health: healthy });
    const user = await openLab();
    await user.click(screen.getByRole("radio", { name: "FASTA (one record)" }));
    const big = new File(["A"], "big.fa");
    Object.defineProperty(big, "size", { value: 1024 * 1024 + 1 });
    const read = vi.spyOn(big, "arrayBuffer");
    await user.upload(screen.getByLabelText("FASTA file"), big);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /big\.fa” is 1,048,577\sbytes\. The local API accepts at most 1,048,576\sbytes/,
    );
    expect(read).not.toHaveBeenCalled();
    expect(posts(calls)).toHaveLength(0);
  });

  it("shows FASTA rejections", async () => {
    installServer({ health: healthy, fasta: rejectFasta });
    const user = await openLab();
    await user.click(screen.getByRole("radio", { name: "FASTA (one record)" }));
    fireEvent.change(sequenceBox(), { target: { value: ">a\nAC\n>b\nGT" } });
    await user.click(analyzeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Provide exactly one record/,
    );
  });
});

describe("GenomeLab copy and export", () => {
  it("copies exact sequences and the export JSON", async () => {
    installServer({ health: healthy, dna: { status: 200, body: DNA_AAGC } });
    const user = await openLab();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await screen.findByTestId("genomelab-results");
    for (const [label, value] of [
      ["Copy Sequence", "AAGC"],
      ["Copy Complement", "TTCG"],
      ["Copy Reverse Complement", "GCTT"],
    ]) {
      await user.click(screen.getByRole("button", { name: label }));
      expect(write).toHaveBeenLastCalledWith(value);
    }
    await user.click(screen.getByRole("button", { name: "Copy JSON" }));
    const copied = write.mock.lastCall![0];
    expect(copied).toContain('"gc_percentage":50.0');
    expect(JSON.parse(copied).api_response).toEqual(JSON.parse(DNA_AAGC));
    expect(await screen.findByText("Analysis JSON copied.")).toBeVisible();
  });

  it("downloads the unmodified API response as JSON", async () => {
    installServer({ health: healthy, dna: { status: 200, body: DNA_AAGC } });
    const blobs: Blob[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return "blob:genomelab";
      }),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe("genomelab-dna-analysis.json");
      });
    const user = await openLab();
    await user.type(sequenceBox(), "AAGC");
    await user.click(analyzeButton());
    await screen.findByTestId("genomelab-results");
    await user.click(screen.getByRole("button", { name: "Export JSON" }));
    expect(click).toHaveBeenCalledOnce();
    const text = await blobs[0].text();
    expect(blobs[0].type).toBe("application/json");
    expect(text).toContain(DNA_AAGC);
  });
});

it("applies the dark theme on GenomeLab", async () => {
  installServer({ health: healthy });
  const user = await openLab();
  await user.click(screen.getByRole("button", { name: "Switch to dark theme" }));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(
    screen.getByRole("heading", { level: 1, name: "Interactive DNA Sequence Analysis" }),
  ).toBeVisible();
});
