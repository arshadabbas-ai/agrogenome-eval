import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CircleCheck,
  CircleX,
  Dna,
  Eraser,
  FileDown,
  LoaderCircle,
  Play,
  RefreshCw,
  Server,
  ServerOff,
  Upload,
  X,
} from "lucide-react";
import {
  API_BASE,
  API_IS_LOCAL,
  API_LABEL,
  GenomeLabError,
  MAX_BODY_BYTES,
  NUCLEOTIDES,
  analyze,
  checkHealth,
  dnaRequestBytes,
  exactBytes,
  exportDocument,
  formatBytes,
  preflight,
  rawGcLiteral,
  textBytes,
  type AnalysisInput,
  type AnalysisOutcome,
  type InputMode,
  type Nucleotide,
} from "../genomelab/api";
import { formatSequence, SEQUENCE_PREVIEW_LIMIT } from "../genomelab/format";
import CopyButton from "./CopyButton";

const EXAMPLES: Record<InputMode, string> = {
  dna: "ATGGCGTACGCTTAGGCTAACGTTGCAGGT",
  fasta:
    ">synthetic_demo Synthetic teaching record; not a real gene\nATGGCGTACGCTTAGGCTAACG\nTTGCAGGTCCATGA",
};
const BASE_NAMES: Record<Nucleotide, string> = {
  A: "Adenine",
  T: "Thymine",
  G: "Guanine",
  C: "Cytosine",
};
const SERVER_COMMANDS =
  'python -m venv .venv\n.venv\\Scripts\\python.exe -m pip install -e ".[api,dev]"\n.venv\\Scripts\\python.exe -m agrogenome_eval.api';
const STUDIO_COMMANDS = "cd web\nnpm ci\nnpm run dev";

type SelectedFile = {
  name: string;
  size: number;
  lastModified: number;
  bytes: ArrayBuffer;
};
type Health = "checking" | "online" | "offline";
type Status =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "success"; outcome: AnalysisOutcome; signature: string }
  | { phase: "error"; error: GenomeLabError; inputRelated: boolean };

const percentText = (value: number) => `${value.toFixed(2)}%`;
const integer = (value: number) => value.toLocaleString("en-US");

function SequenceBlock({
  id,
  title,
  orientation,
  explanation,
  value,
  copyLabel,
}: {
  id: string;
  title: string;
  orientation: string;
  explanation: string;
  value: string;
  copyLabel: string;
}) {
  const formatted = useMemo(() => formatSequence(value), [value]);
  const truncated = value.length > SEQUENCE_PREVIEW_LIMIT;
  return (
    <section className="sequence-block" aria-labelledby={`${id}-title`}>
      <div className="sequence-heading">
        <div>
          <h3 id={`${id}-title`}>
            {title} <span className="orientation">{orientation}</span>
          </h3>
          <p>{explanation}</p>
        </div>
        <CopyButton
          text={value}
          label={copyLabel}
          successMessage={`${title} copied (${integer(value.length)} bases).`}
        />
      </div>
      <pre
        className="sequence-text"
        tabIndex={0}
        role="region"
        aria-label={`${title}, ${orientation}`}
        translate="no"
      >
        <code>{formatted}</code>
      </pre>
      <p className="sequence-meta tabular">
        {integer(value.length)} nt · {truncated ? "Preview" : "Complete sequence"}
        <span>Copy preserves the full contiguous string</span>
      </p>
      {truncated && (
        <p className="footnote">
          Showing positions 1–{integer(SEQUENCE_PREVIEW_LIMIT)} of{" "}
          {integer(value.length)}. Copy or export to obtain the complete
          sequence.
        </p>
      )}
    </section>
  );
}

function Composition({ outcome }: { outcome: AnalysisOutcome }) {
  const { result } = outcome.envelope;
  return (
    <section
      className="panel composition-panel"
      aria-labelledby="composition-title"
      data-testid="composition"
    >
      <div className="panel-heading">
        <div>
          <h2 id="composition-title">Nucleotide composition</h2>
          <p>Counts returned by the Python engine</p>
        </div>
      </div>
      <div className="composition-strip" aria-hidden="true">
        {NUCLEOTIDES.map((base) => (
          <span
            key={base}
            className={`base-fill base-${base}`}
            style={{ width: `${(result.nucleotide_counts[base] / result.length) * 100}%` }}
          />
        ))}
      </div>
      <div className="table-scroll">
        <table className="composition-table">
          <caption className="sr-only">
            Nucleotide counts for a {integer(result.length)}-nucleotide sequence
          </caption>
          <thead>
            <tr>
              <th scope="col">Nucleotide</th>
              <th scope="col" className="numeric">
                Count
              </th>
              <th scope="col" className="numeric">
                Share of length
              </th>
              <th scope="col" className="bar-column">
                <span className="sr-only">Proportion bar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {NUCLEOTIDES.map((base) => {
              const count = result.nucleotide_counts[base];
              const share = (count / result.length) * 100;
              return (
                <tr key={base}>
                  <th scope="row">
                    <span
                      className={`base-key base-${base}`}
                      aria-hidden="true"
                    >
                      {base}
                    </span>
                    {BASE_NAMES[base]}
                  </th>
                  <td className="numeric">{integer(count)}</td>
                  <td className="numeric">{percentText(share)}</td>
                  <td className="bar-column" aria-hidden="true">
                    <span className="track">
                      <span
                        className={`base-fill base-${base}`}
                        style={{ width: `${share}%` }}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td className="numeric">{integer(result.length)}</td>
              <td className="numeric">100.00%</td>
              <td className="bar-column" />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="footnote">
        Shares are display proportions of the returned counts, rounded to two
        decimals. The GC percentage above is the engine&apos;s value; exports
        keep every number exactly as returned.
      </p>
    </section>
  );
}

function Provenance({ outcome }: { outcome: AnalysisOutcome }) {
  const { envelope } = outcome;
  const exported = useMemo(() => exportDocument(outcome), [outcome]);
  function download() {
    const url = URL.createObjectURL(
      new Blob([exported], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `genomelab-${envelope.input_mode}-analysis.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="panel provenance-panel" aria-labelledby="provenance-title">
      <div className="panel-heading">
        <div>
          <h2 id="provenance-title">Provenance &amp; export</h2>
          <p>Recorded with this result</p>
        </div>
      </div>
      <dl className="experiment-details">
        <div>
          <dt>Engine</dt>
          <dd translate="no">agrogenome-eval {envelope.engine_version}</dd>
        </div>
        <div>
          <dt>API schema</dt>
          <dd>{envelope.api_schema_version}</dd>
        </div>
        <div>
          <dt>Endpoint</dt>
          <dd translate="no">
            <code>{outcome.endpoint}</code>
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>
            <time dateTime={outcome.receivedAt}>{outcome.receivedAt}</time>
          </dd>
        </div>
      </dl>
      <div className="provenance-notes">
        <h3 className="minor-heading">Limitations reported by the engine</h3>
        <ul className="engine-limitations">
          {envelope.scientific_limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className="export-actions">
          <button className="secondary-button" onClick={download}>
            <FileDown size={16} aria-hidden="true" />
            Export JSON
          </button>
          <CopyButton
            text={exported}
            label="Copy JSON"
            successMessage="Analysis JSON copied."
          />
        </div>
        <p className="footnote">
          The export embeds the unmodified API response, including the
          full-precision GC value, with the endpoint and time received.
        </p>
      </div>
    </section>
  );
}

function Results({
  outcome,
  stale,
}: {
  outcome: AnalysisOutcome;
  stale: boolean;
}) {
  const { result, input_mode: mode } = outcome.envelope;
  return (
    <div className="genomelab-results" data-testid="genomelab-results">
      <div className="result-heading">
        <div>
          <p className="eyebrow">02 / Inspect the result</p>
          <h2><CircleCheck size={20} aria-hidden="true" /> Analysis complete</h2>
        </div>
        <span className="result-source">Returned by the Python engine</span>
      </div>
      {stale && (
        <div className="interpretation-note stale-note" role="note">
          <RefreshCw size={18} aria-hidden="true" />
          <p>
            <strong>Input changed.</strong> These results describe the previous
            submission. Select Analyze to update them.
          </p>
        </div>
      )}
      <div className="metrics genomelab-metrics">
        <section className="metric">
          <h2>Sequence length</h2>
          <strong>{integer(result.length)}</strong>
          <p>nucleotides (A/C/G/T)</p>
        </section>
        <section className="metric highlight">
          <h2>GC percentage</h2>
          <strong>{percentText(result.gc_percentage)}</strong>
          <p>
            Full precision: <span translate="no">{rawGcLiteral(outcome)}</span>
          </p>
        </section>
        <section className="metric text-metric">
          <h2>Engine</h2>
          <strong translate="no">{outcome.envelope.engine_version}</strong>
          <p>agrogenome-eval · API schema {outcome.envelope.api_schema_version}</p>
        </section>
        <section className="metric text-metric">
          <h2>{mode === "fasta" ? "FASTA record" : "Input format"}</h2>
          <strong translate="no">
            {mode === "fasta" ? result.record_id : "Raw DNA"}
          </strong>
          <p>
            {mode === "fasta"
              ? "Identifier from the header line"
              : "Single unannotated sequence"}
          </p>
        </section>
      </div>
      {mode === "fasta" && (
        <section className="panel fasta-header" aria-labelledby="header-title">
          <h2 id="header-title">FASTA header</h2>
          <dl className="experiment-details">
            <div>
              <dt>Identifier</dt>
              <dd translate="no">{result.record_id}</dd>
            </div>
            <div>
              <dt>Full description</dt>
              <dd className="preserve-space" translate="no">
                {result.description}
              </dd>
            </div>
          </dl>
        </section>
      )}
      <div className="lab-output-grid">
        <Composition outcome={outcome} />
        <section className="panel sequences-panel" aria-labelledby="sequences-title">
          <div className="panel-heading">
            <div>
              <h2 id="sequences-title">Sequences</h2>
              <p>
                Lines of 60 in groups of 10, numbered along each displayed
                string. Copy buttons copy the contiguous sequence.
              </p>
            </div>
          </div>
          <SequenceBlock
            id="normalized"
            title="Normalized sequence"
            orientation="5′→3′"
            explanation="Uppercase input as analyzed, read 5′ to 3′ by convention."
            value={result.sequence}
            copyLabel="Copy Sequence"
          />
          <SequenceBlock
            id="complement"
            title="Complement"
            orientation="3′→5′"
            explanation="Paired base-by-base with the input, in input order; read 3′ to 5′."
            value={result.complement}
            copyLabel="Copy Complement"
          />
          <SequenceBlock
            id="reverse-complement"
            title="Reverse complement"
            orientation="5′→3′"
            explanation="The opposite strand written in the standard 5′ to 3′ direction."
            value={result.reverse_complement}
            copyLabel="Copy Reverse Complement"
          />
        </section>
      </div>
      <Provenance outcome={outcome} />
    </div>
  );
}

function Scope() {
  const items = [
    [
      "Input scope",
      "Unambiguous A/C/G/T DNA, case-insensitive; results are uppercase. FASTA must contain exactly one record; its sequence lines are joined. Ambiguity codes, RNA U, gaps and comments are rejected.",
    ],
    [
      "Interpretation",
      "Descriptive sequence facts only. Length, composition and complements do not identify species, gene function, expression, drought tolerance, yield or phenotype.",
    ],
    [
      "Strand orientation",
      "Input is read 5′→3′ by convention. The complement keeps input order (3′→5′); the reverse complement is 5′→3′.",
    ],
    [
      API_IS_LOCAL ? "Local processing" : "Hosted processing",
      API_IS_LOCAL ? "The API is a local development service on this computer (127.0.0.1:8000), not a hosted or public service. Input is sent to it only when you select Analyze, is not saved in browser storage or the address bar, and is discarded when you leave this page." :
        `Input is sent over HTTPS to ${API_BASE} only when you select Analyze. The hosting provider processes the request. Do not submit private or sensitive sequences. The application does not log sequence content or persist results; browser input is discarded when you leave this page. FASTA uses temporary server files with ordinary deletion, not secure erasure.`,
    ],
    [
      "Size limit",
      "Each request may be at most 1 MiB, including the JSON envelope for raw DNA. Larger inputs are stopped before sending.",
    ],
    [
      "Reproducibility",
      "Every result records the engine and API schema versions. Exports embed the unmodified API response for re-checking against the Python functions.",
    ],
  ];
  return (
    <section className="limitations" aria-labelledby="genomelab-scope-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Scientific scope</p>
          <h2 id="genomelab-scope-title">Limitations &amp; reproducibility</h2>
        </div>
      </div>
      <ul>
        {items.map(([label, text]) => (
          <li key={label}>
            <strong>{label}</strong>
            <p>{text}</p>
          </li>
        ))}
      </ul>
      {API_IS_LOCAL && <div className="run-locally">
        <div>
          <h3>Start the local API</h3>
          <p>PowerShell, from the repository root.</p>
          <CopyButton
            text={SERVER_COMMANDS}
            label="Copy API Commands"
            successMessage="API commands copied."
          />
          <pre tabIndex={0} role="region" aria-label="Local API startup commands">
            <code>{SERVER_COMMANDS}</code>
          </pre>
        </div>
        <div>
          <h3>Open the Studio</h3>
          <p>
            The API accepts browser requests only from the local development
            origin, http://127.0.0.1:5173 or http://localhost:5173.
          </p>
          <CopyButton
            text={STUDIO_COMMANDS}
            label="Copy Studio Commands"
            successMessage="Studio commands copied."
          />
          <pre tabIndex={0} role="region" aria-label="Studio startup commands">
            <code>{STUDIO_COMMANDS}</code>
          </pre>
        </div>
      </div>}
    </section>
  );
}

export default function GenomeLab() {
  const [mode, setMode] = useState<InputMode>("dna");
  const [dnaText, setDnaText] = useState("");
  const [fastaText, setFastaText] = useState("");
  const [file, setFile] = useState<SelectedFile | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ phase: "idle" });
  const [health, setHealth] = useState<Health>("checking");
  const [announcement, setAnnouncement] = useState("");
  const controllerRef = useRef<AbortController | null>(null);
  const healthRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileButtonRef = useRef<HTMLButtonElement>(null);
  const analyzeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const removeFileRef = useRef<HTMLButtonElement>(null);
  // Controls that unmount while focused would drop keyboard focus to <body>;
  // move it to their replacement after the next render instead.
  const focusSoon = (target: { current: HTMLElement | null }) =>
    requestAnimationFrame(() => target.current?.focus());
  const leaveCancel = () => {
    if (document.activeElement === cancelRef.current) focusSoon(analyzeRef);
  };
  const uid = useId();
  const ids = {
    input: `${uid}-input`,
    help: `${uid}-help`,
    size: `${uid}-size`,
    error: `${uid}-error`,
    alert: `${uid}-alert`,
  };
  const loading = status.phase === "loading";
  const dnaSequence = dnaText.trim();

  const signature =
    mode === "dna"
      ? `dna\u0000${dnaSequence}`
      : file
        ? `file\u0000${file.name}\u0000${file.size}\u0000${file.lastModified}`
        : `fasta\u0000${fastaText}`;
  const requestBytes =
    mode === "dna"
      ? dnaSequence
        ? dnaRequestBytes(dnaSequence)
        : 0
      : file
        ? file.size
        : textBytes(fastaText);

  function runHealthCheck() {
    healthRef.current?.abort();
    const controller = new AbortController();
    healthRef.current = controller;
    setHealth("checking");
    checkHealth(controller.signal).then(
      () => {
        if (healthRef.current === controller) setHealth("online");
      },
      () => {
        if (healthRef.current === controller) setHealth("offline");
      },
    );
  }

  useEffect(() => {
    runHealthCheck();
    return () => {
      healthRef.current?.abort();
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  function cancelRequest() {
    const controller = controllerRef.current;
    controllerRef.current = null;
    controller?.abort();
    return Boolean(controller);
  }

  async function submit() {
    if (controllerRef.current) return; // Ignore repeated activation.
    setFieldError(null);
    let input: AnalysisInput;
    if (mode === "dna") input = { mode, sequence: dnaSequence };
    else if (file) input = { mode, bytes: file.bytes };
    else input = { mode, bytes: new TextEncoder().encode(fastaText) };
    try {
      preflight(input);
    } catch (error) {
      setFieldError((error as GenomeLabError).message);
      setAnnouncement("");
      // An earlier server error no longer describes this input.
      setStatus((current) =>
        current.phase === "error" ? { phase: "idle" } : current,
      );
      (file ? fileButtonRef.current : textareaRef.current)?.focus();
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    const submitted = signature;
    setStatus({ phase: "loading" });
    setAnnouncement("Analyzing with the Python engine…");
    try {
      const outcome = await analyze(input, controller.signal);
      if (controllerRef.current !== controller) return;
      leaveCancel();
      setStatus({ phase: "success", outcome, signature: submitted });
      setHealth("online");
      const { result } = outcome.envelope;
      setAnnouncement(
        `Analysis complete: ${integer(result.length)} nucleotides, GC ${percentText(result.gc_percentage)}.`,
      );
    } catch (caught) {
      if (controllerRef.current !== controller) return;
      leaveCancel();
      const error =
        caught instanceof GenomeLabError
          ? caught
          : new GenomeLabError("malformed", "Analysis failed unexpectedly.");
      if (error.kind === "cancelled") {
        setStatus({ phase: "idle" });
        setAnnouncement("Analysis cancelled.");
        return;
      }
      if (error.kind === "unreachable" || error.kind === "timeout" ||
          (!API_IS_LOCAL && (error.kind === "malformed" || [502, 503, 504].includes(error.status ?? 0))))
        setHealth("offline");
      setAnnouncement("");
      setStatus({
        phase: "error",
        error,
        inputRelated:
          error.code === "invalid_dna" ||
          error.code === "invalid_fasta" ||
          error.code === "body_too_large",
      });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }

  function cancel() {
    if (cancelRequest()) {
      focusSoon(analyzeRef);
      setStatus({ phase: "idle" });
      setAnnouncement("Analysis cancelled.");
    }
  }

  function clear() {
    cancelRequest();
    setDnaText("");
    setFastaText("");
    setFile(null);
    setFieldError(null);
    setStatus({ phase: "idle" });
    setAnnouncement("Input and results cleared.");
    focusSoon(textareaRef);
  }

  function changeMode(next: InputMode) {
    setMode(next);
    setFieldError(null);
    setStatus((current) =>
      current.phase === "error" ? { phase: "idle" } : current,
    );
  }

  async function chooseFile(selected: File | undefined) {
    if (!fileInputRef.current) return;
    fileInputRef.current.value = "";
    if (!selected) return;
    setFieldError(null);
    if (selected.size > MAX_BODY_BYTES) {
      setFieldError(
        `“${selected.name}” is ${exactBytes(selected.size)}. The ${API_IS_LOCAL ? "local API" : "API"} accepts at most ${exactBytes(MAX_BODY_BYTES)} (1 MiB) per request.`,
      );
      fileButtonRef.current?.focus();
      return;
    }
    try {
      const bytes = await selected.arrayBuffer();
      setFile({
        name: selected.name,
        size: selected.size,
        lastModified: selected.lastModified,
        bytes,
      });
      setAnnouncement(`File selected: ${selected.name}.`);
      focusSoon(removeFileRef);
    } catch {
      setFieldError(`“${selected.name}” could not be read by the browser.`);
    }
  }

  function removeFile() {
    setFile(null);
    setFieldError(null);
    setAnnouncement("File removed.");
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  const serverInputError =
    status.phase === "error" && status.inputRelated ? ids.alert : undefined;
  const invalid = Boolean(fieldError) || Boolean(serverInputError);
  const describedBy = [
    ids.help,
    ids.size,
    fieldError ? ids.error : undefined,
    serverInputError,
  ]
    .filter(Boolean)
    .join(" ");
  const text = mode === "dna" ? dnaText : fastaText;
  const hasInput = Boolean(text) || Boolean(file);
  const stale = status.phase === "success" && status.signature !== signature;

  return (
    <div className="genomelab">
      <section className="panel analysis-form" aria-labelledby="input-title">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">01 / Prepare your sequence</p>
            <h2 id="input-title">Sequence input</h2>
            <p>One sequence per analysis · nothing is sent until you select Analyze</p>
          </div>
          <div className={`connection connection-${health}`}>
            {health === "online" ? (
              <Server size={16} aria-hidden="true" />
            ) : health === "offline" ? (
              <ServerOff size={16} aria-hidden="true" />
            ) : (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            )}
            <span aria-live="polite">
              {health === "online"
                ? `${API_LABEL} connected · v1.0`
                : health === "offline"
                  ? `${API_LABEL} unavailable`
                  : `Checking ${API_LABEL}…`}
            </span>
            {health !== "checking" && (
              <button
                className="text-button"
                onClick={runHealthCheck}
                aria-label={`Check ${API_IS_LOCAL ? "local API" : "GenomeLab API"} connection again`}
              >
                Check Again
              </button>
            )}
          </div>
        </div>
        {health === "offline" && API_IS_LOCAL && (
          <p className="connection-help">
            Start the API with <code>python -m agrogenome_eval.api</code> and
            open the Studio via <code>npm run dev</code> at{" "}
            <code>http://127.0.0.1:5173</code>. Every other Studio page works
            without it.
          </p>
        )}
        {health === "offline" && !API_IS_LOCAL && <p className="connection-help">The hosted API may be starting or temporarily unavailable. Startup can take about a minute on Render Free. Wait, then select Check Again. Sequence analysis is never retried automatically; select Analyze yourself to resend input. Other Studio pages remain available.</p>}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          noValidate
        >
          <fieldset className="mode-switch" disabled={loading}>
            <legend>Input format</legend>
            {(
              [
                ["dna", "Raw DNA"],
                ["fasta", "FASTA (one record)"],
              ] as const
            ).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${uid}-mode`}
                  value={value}
                  checked={mode === value}
                  onChange={() => changeMode(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <div className="field-label-row">
            {mode === "fasta" && file ? (
              <span className="field-label">Selected FASTA file</span>
            ) : (
              <label htmlFor={ids.input} className="field-label">
                {mode === "dna" ? "DNA sequence" : "FASTA record"}
              </label>
            )}
            {!hasInput && !loading && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  mode === "dna"
                    ? setDnaText(EXAMPLES.dna)
                    : setFastaText(EXAMPLES.fasta)
                }
              >
                Insert Synthetic Example
              </button>
            )}
          </div>
          <p className="field-help" id={ids.help}>
            {mode === "dna"
              ? "A, C, G and T only, in one continuous line (case-insensitive). Leading and trailing whitespace is removed before sending; inner spaces or line breaks are rejected by the engine."
              : "Exactly one record: a “>” header with an identifier, then A/C/G/T sequence lines. Paste it, or choose a file whose bytes are sent unchanged."}
          </p>
          {mode === "fasta" && file ? (
            <div className="file-card">
              <Upload size={18} aria-hidden="true" />
              <div>
                <strong translate="no">{file.name}</strong>
                <span>{formatBytes(file.size)} · sent as raw file bytes</span>
              </div>
              <button
                type="button"
                className="secondary-button"
                ref={removeFileRef}
                onClick={removeFile}
                disabled={loading}
              >
                <X size={16} aria-hidden="true" />
                Remove File
              </button>
            </div>
          ) : (
            <textarea
              id={ids.input}
              ref={textareaRef}
              className="sequence-input"
              value={text}
              rows={mode === "dna" ? 4 : 6}
              readOnly={loading}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              translate="no"
              placeholder={
                mode === "dna" ? "ATGGCGTACGCT…" : ">record_id description\nATGGCGTACGCT…"
              }
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              onChange={(event) => {
                (mode === "dna" ? setDnaText : setFastaText)(
                  event.target.value,
                );
                setFieldError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />
          )}
          <div className="field-meta">
            <span id={ids.size} className="tabular">
              {formatBytes(requestBytes)} of 1&nbsp;MiB request limit
            </span>
            {!file && <span className="shortcut-hint">Ctrl+Enter to analyze</span>}
          </div>
          {fieldError && (
            <p className="field-error" id={ids.error} role="alert">
              <CircleX size={16} aria-hidden="true" />
              {fieldError}
            </p>
          )}
          <div className="form-actions">
            {/* aria-disabled (not disabled) keeps keyboard focus here during a
                request; submit() ignores activation while one is in flight. */}
            <button
              type="submit"
              ref={analyzeRef}
              className="primary-button"
              aria-disabled={loading || undefined}
            >
              {loading ? (
                <LoaderCircle size={17} className="spin" aria-hidden="true" />
              ) : (
                <Play size={17} aria-hidden="true" />
              )}
              {loading ? "Analyzing…" : "Analyze"}
            </button>
            {loading && (
              <button
                type="button"
                ref={cancelRef}
                className="secondary-button"
                onClick={cancel}
              >
                <X size={16} aria-hidden="true" />
                Cancel
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={clear}
              disabled={!hasInput && status.phase === "idle" && !fieldError}
            >
              <Eraser size={16} aria-hidden="true" />
              Clear
            </button>
            {mode === "fasta" && !file && (
              <>
                <button
                  type="button"
                  ref={fileButtonRef}
                  className="secondary-button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={16} aria-hidden="true" />
                  Choose FASTA File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  aria-label="FASTA file"
                  accept=".fa,.fasta,.fna,.ffn,.fas,.txt,text/plain"
                  onChange={(event) => void chooseFile(event.target.files?.[0])}
                />
              </>
            )}
          </div>
        </form>
      </section>

      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        data-testid="genomelab-announcer"
      >
        {announcement}
      </p>

      <div className="results-region" aria-busy={loading}>
        {status.phase === "idle" && (
          <section className="panel empty-panel" aria-labelledby="empty-title">
            <Dna size={26} aria-hidden="true" />
            <h2 id="empty-title">No analysis yet</h2>
            <p>
              Paste a DNA sequence or one FASTA record, then select Analyze.
              Length, nucleotide counts, GC percentage, complement and reverse
              complement come from the configured Python engine.
            </p>
          </section>
        )}
        {status.phase === "loading" && (
          <section className="panel empty-panel loading-panel" aria-labelledby="loading-title">
            <LoaderCircle size={26} className="spin" aria-hidden="true" />
            <h2 id="loading-title">Analyzing…</h2>
            <p>
              Waiting for the Python engine. Cancel or Clear stops waiting for the
              response; server work may continue. No partial result is shown.
            </p>
          </section>
        )}
        {status.phase === "error" && (
          <section
            className="panel error-panel"
            id={ids.alert}
            role="alert"
            aria-labelledby={`${ids.alert}-title`}
          >
            <div className="error-heading">
              <CircleX size={20} aria-hidden="true" />
              <h2 id={`${ids.alert}-title`}>
                {status.error.kind === "rejected"
                  ? "The engine rejected this input"
                  : status.error.kind === "malformed"
                    ? "Unexpected API response"
                    : status.error.kind === "timeout"
                      ? `The ${API_LABEL} timed out`
                      : `Could not reach the ${API_LABEL}`}
              </h2>
            </div>
            <p>{status.error.message}</p>
            {status.error.code && (
              <p className="footnote">
                Error code <code>{status.error.code}</code>
                {status.error.status ? ` · HTTP ${status.error.status}` : ""}
              </p>
            )}
            <p className="footnote">No result is shown for a failed analysis.</p>
          </section>
        )}
        {status.phase === "success" && (
          <Results outcome={status.outcome} stale={stale} />
        )}
      </div>
      <Scope />
    </div>
  );
}
