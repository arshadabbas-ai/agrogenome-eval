import { API_IS_LOCAL } from "./genomelab/api";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChartNoAxesCombined,
  Dna,
  Download,
  ExternalLink,
  FlaskConical,
  Info,
  Layers3,
  LayoutDashboard,
  Moon,
  Sun,
} from "lucide-react";
import {
  data,
  docs,
  formatPercent,
  limitations,
  percent,
  pilot,
  repository,
} from "./data";
import {
  CategoryChart,
  FailureChart,
  ScoreTable,
  SpeciesChart,
  ValidityChart,
} from "./components/Charts";
import BenchmarkExplorer from "./components/BenchmarkExplorer";
import CopyButton from "./components/CopyButton";

// Loaded only when the GenomeLab route opens; other pages never fetch it.
const GenomeLab = lazy(() => import("./components/GenomeLab"));

const pages = [
  {
    id: "overview",
    label: "Overview",
    title: "Evaluation overview",
    icon: LayoutDashboard,
  },
  {
    id: "results",
    label: "BioEval Results",
    title: "Results, with their denominators",
    icon: ChartNoAxesCombined,
  },
  {
    id: "benchmark",
    label: "Benchmark Explorer",
    title: "Explore the public benchmark",
    icon: Layers3,
  },
  {
    id: "methodology",
    label: "Methodology",
    title: "Trace the evidence",
    icon: BookOpen,
  },
  {
    id: "about",
    label: "About the Project",
    title: "About AgroGenome-Eval",
    icon: Info,
  },
  {
    id: "genomelab",
    label: "GenomeLab",
    title: "Interactive DNA Sequence Analysis",
    icon: Dna,
  },
];
function currentPage() {
  return pages.some((page) => page.id === location.hash.slice(1))
    ? location.hash.slice(1)
    : "overview";
}
function initialTheme() {
  try {
    const saved = localStorage.getItem("bioeval-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* Browser storage may be unavailable. */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}
function SourceLink({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  return (
    <a
      className="source-link"
      href={docs(path)}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ExternalLink size={14} aria-hidden="true" />
    </a>
  );
}
function Limitations() {
  return (
    <section className="limitations" aria-labelledby="limitations-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Interpretation boundaries</p>
          <h2 id="limitations-title">Keep the evidence in context</h2>
        </div>
        <SourceLink path="docs/bioeval_pilot_results_v01.md">
          Read the published summary
        </SourceLink>
      </div>
      <ul>
        {limitations.map(([label, text]) => (
          <li key={label}>
            <strong>{label}</strong>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Metrics() {
  const cards = [
    {
      label: "Completed attempts",
      value: String(pilot.attempted),
      detail: `${pilot.selected} selected tasks · one attempt each`,
      tone: "",
    },
    {
      label: "Strict exact-match accuracy",
      value: formatPercent(percent(pilot.exact, pilot.selected)),
      detail: `${pilot.exact} exact / ${pilot.selected} selected`,
      tone: "highlight",
    },
    {
      label: "Schema-valid responses",
      value: `${pilot.schemaValid} / ${pilot.selected}`,
      detail: "Both eligible answers matched gold exactly",
      tone: "",
    },
    {
      label: "Invalid responses",
      value: String(pilot.invalid),
      detail: "Zero before biological grading",
      tone: "",
    },
  ];
  return (
    <div className="metrics">
      {cards.map((card) => (
        <section className={`metric ${card.tone}`} key={card.label}>
          <h2>{card.label}</h2>
          <strong>{card.value}</strong>
          <p>{card.detail}</p>
        </section>
      ))}
    </div>
  );
}
function Overview() {
  return (
    <>
      <Metrics />
      <div className="chart-grid">
        <ValidityChart />
        <FailureChart />
      </div>
      <div className="chart-grid">
        <SpeciesChart />
        <section className="panel experiment-panel">
          <div className="panel-heading">
            <div>
              <h2>The experiment at a glance</h2>
              <p>Controlled development-set pilot</p>
            </div>
            <FlaskConical size={21} aria-hidden="true" />
          </div>
          <dl className="experiment-details">
            <div>
              <dt>Recorded model</dt>
              <dd>
                {pilot.model}
                <small>{pilot.identity}</small>
              </dd>
            </div>
            <div>
              <dt>Access method</dt>
              <dd>{pilot.interface}</dd>
            </div>
            <div>
              <dt>Selection</dt>
              <dd>7 categories × 2 species</dd>
            </div>
            <div>
              <dt>Refusals / abstentions / missing</dt>
              <dd>
                {pilot.refusals} / {pilot.abstentions} / {pilot.missing}
              </dd>
            </div>
          </dl>
          <a className="text-button inline-link" href="#methodology">
            Inspect the methodology
          </a>
        </section>
      </div>
      <CategoryChart />
    </>
  );
}
function Results() {
  return (
    <>
      <Metrics />
      <div className="chart-grid">
        <ValidityChart />
        <FailureChart />
      </div>
      <ScoreTable />
      <div className="chart-grid">
        <SpeciesChart />
        <CategoryChart />
      </div>
      <section className="panel prose">
        <h2>What was scientifically graded?</h2>
        <p>
          The two schema-valid answers were a maize stop-gained case and an
          excluded wheat start-codon case. Both exactly matched all thirteen
          reference fields. The scorer records no scientific field mismatch
          among those two eligible answers.
        </p>
        <p>
          The twelve rejected answers have no inferred field-level biological
          judgments. A zero caused by invalid formatting cannot quantify their
          biological correctness. The 100/100 valid-answer mean describes two
          answers.
        </p>
        <SourceLink path="docs/bioeval_scoring_v01.md">
          Scientific scoring policy
        </SourceLink>
      </section>
    </>
  );
}
const reproductionCommands =
  "npm ci\nnpm run data:check\nnpm test\nnpm run build";

function Methodology() {
  return (
    <>
      <section className="panel prose">
        <p className="eyebrow">Question to observation to score</p>
        <h2>A reproducible offline workflow</h2>
        <div className="method-steps">
          <div>
            <h3>Verified questions</h3>
            <p>
              Original prompts are exported from public, versioned transcript
              evidence. The fixed pilot selects one development task per
              species/category cell.
            </p>
          </div>
          <div>
            <h3>Preserved capture</h3>
            <p>
              The researcher records the first attempt, observed execution
              conditions and unchanged response bytes. SHA-256 records support
              consistency checks.
            </p>
          </div>
          <div>
            <h3>Strict evaluation</h3>
            <p>
              Exactly one thirteen-field JSON object is required. Parsing and
              schema validation precede scientific grading. Invalid, missing and
              abstained answers receive zero.
            </p>
          </div>
        </div>
        <p>
          Internal CDS substitutions support SYNONYMOUS, MISSENSE and
          STOP_GAINED. UTR protein effects are NOT_ASSESSED. The entire first
          coding codon and terminal stop codon are UNSUPPORTED. Coordinates are
          1-based transcript positions.
        </p>
        <p>
          Scientific component weights and score caps follow the published
          heuristic policy. A coordinate error can retain substantial partial
          credit, so exact accuracy and coverage-adjusted scores must accompany
          valid-answer means.
        </p>
        <SourceLink path="docs/bioeval_empirical_protocol_v01.md">
          Evaluation protocol
        </SourceLink>
        <SourceLink path="docs/bioeval_response_capture_v01.md">
          Capture specification
        </SourceLink>
        <SourceLink path="docs/bioeval_scoring_v01.md">
          Scoring policy
        </SourceLink>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Public data provenance</h2>
            <p>
              Checked-in data schema {data.schemaVersion} · source commit{" "}
              {data.provenance.sourceCommit.slice(0, 7)}
            </p>
          </div>
        </div>
        <p className="panel-copy">
          This dashboard uses a static public data snapshot. Its aggregate
          results derive from the published summary. Benchmark questions and
          reference categories derive from the public benchmark. These views
          connect to no live Python API or model service; only the GenomeLab
          page sends sequence input to the configured Python API, and only on request.
        </p>
        <div className="source-list">
          {data.provenance.sources.map((source) => (
            <div key={source.path}>
              <SourceLink path={source.path}>{source.path}</SourceLink>
              <code>SHA-256 {source.sha256}</code>
            </div>
          ))}
        </div>
        <p className="footnote">
          {data.provenance.hashConvention} Hashes establish file consistency;
          they do not authenticate provider origin.
        </p>
      </section>
      <section className="panel prose">
        <h2>Reproduce the public snapshot</h2>
        <p>
          Run these frontend commands from the <code>web/</code> directory.
        </p>
        <CopyButton
          text={reproductionCommands}
          label="Copy Commands"
          successMessage="Frontend commands copied."
        />
        <pre>
          <code>{reproductionCommands}</code>
        </pre>
        <p>
          The data check regenerates the snapshot in memory from the
          repository's public files and compares its complete content and source
          hashes. Full empirical replay requires authorized access to preserved
          private capture evidence.
        </p>
        <dl className="availability">
          <div>
            <dt>Exact checkpoint</dt>
            <dd>Unavailable</dd>
          </div>
          <div>
            <dt>Temperature and provider seed</dt>
            <dd>Unavailable</dd>
          </div>
          <div>
            <dt>Effective tool permissions</dt>
            <dd>Unavailable</dd>
          </div>
          <div>
            <dt>Memory and personalization</dt>
            <dd>Unknown</dd>
          </div>
        </dl>
      </section>
    </>
  );
}
function About() {
  return (
    <>
      <section className="panel prose">
        <p className="eyebrow">AgroGenome-Eval</p>
        <h2>A shared foundation for sequence analysis and AI evaluation</h2>
        <p>
          The project combines GenomeLab DNA analysis, provenance-verified maize
          and wheat reference transcripts, annotated CDS/protein validation,
          transcript-aware substitution analysis, and the BioEval benchmark and
          scientific scorer.
        </p>
        <p>
          Intended audiences include scientists, bioinformaticians, crop
          breeders and AI researchers.
        </p>
        <div className="about-grid">
          <div>
            <h3>GenomeLab</h3>
            <p>
              DNA validation, nucleotide composition, GC percentage, complements
              and single-record FASTA analysis.
            </p>
          </div>
          <div>
            <h3>Transcript analysis</h3>
            <p>
              Annotated CDS extraction, reference-protein translation checks and
              supported internal-codon substitution consequences.
            </p>
          </div>
          <div>
            <h3>BioEval Studio v0.1</h3>
            <p>
              A research prototype using public static data to explore benchmark
              materials and an audited development pilot, with transparent
              denominators and provenance.
            </p>
          </div>
        </div>
        <p>
          Sequence-derived consequences alone do not establish gene function,
          expression, drought tolerance or yield. The reference scope currently
          covers two versioned transcripts.
        </p>
        <p>
          Project author{" "}
          <a
            href="https://github.com/arshadabbas-ai"
            target="_blank"
            rel="noreferrer"
          >
            Arshad Abbas
          </a>
          , as identified in the public project README.
        </p>
        <p>
          No top-level software license is declared in the repository.{" "}
          <a
            href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.txt`}
            target="_blank"
            rel="noreferrer"
          >
            Bundled third-party notices
          </a>{" "}
          retain dependency and font license text.
        </p>
        <SourceLink path="README.md">Project documentation</SourceLink>
        <a
          className="source-link"
          href={repository}
          target="_blank"
          rel="noreferrer"
        >
          GitHub repository
          <ExternalLink size={14} />
        </a>
      </section>
      <section className="panel prose">
        <h2>Next research and engineering steps</h2>
        <p>
          Prospective work includes complete schema disclosure, capture-fidelity
          checks, independent transcript sources, private evaluation materials
          and a documented Python API. Future integrations can reuse the
          verified scientific modules and their established scoring definitions.
        </p>
      </section>
    </>
  );
}
export default function App() {
  const [active, setActive] = useState(currentPage);
  const [theme, setTheme] = useState(initialTheme);
  const mainRef = useRef<HTMLElement>(null);
  const page = pages.find((item) => item.id === active)!;
  const lab = active === "genomelab";
  const navigationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    let disposed = false;
    function keepSelectedVisible() {
      if (disposed) return;
      const navigation = navigationRef.current;
      const link = navigation?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!navigation || !link || navigation.scrollWidth <= navigation.clientWidth) return;
      const container = navigation.getBoundingClientRect();
      const selected = link.getBoundingClientRect();
      // Scroll only the mobile navigation, including after font loading or
      // resizing. Routine navigation needs no animation or document scrolling.
      if (selected.right > container.right)
        navigation.scrollLeft += selected.right - container.right + 12;
      else if (selected.left < container.left)
        navigation.scrollLeft -= container.left - selected.left + 12;
    }
    keepSelectedVisible();
    void document.fonts?.ready.then(keepSelectedVisible);
    window.addEventListener("resize", keepSelectedVisible);
    return () => {
      disposed = true;
      window.removeEventListener("resize", keepSelectedVisible);
    };
  }, [active]);
  useEffect(() => {
    const navigate = () => {
      setActive(currentPage());
      mainRef.current?.focus();
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  useEffect(() => {
    document.title = `BioEval Studio · ${page.title}`;
  }, [page.title]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("bioeval-theme", theme);
    } catch {
      /* Theme still works without storage. */
    }
  }, [theme]);
  function downloadData() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "bioeval-public-data-v01.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
          mainRef.current?.scrollIntoView();
        }}
      >
        Skip to content
      </a>
      <aside className="sidebar">
        <a href="#overview" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <FlaskConical size={24} />
          </span>
          <span>
            BioEval<span className="brand-studio">STUDIO</span>
          </span>
        </a>
        <span className="sidebar-label">AGROGENOME-EVAL / RESEARCH</span>
        <nav aria-label="Main navigation" ref={navigationRef}>
          {pages.map((item) => (
            <a
              href={`#${item.id}`}
              key={item.id}
              aria-current={active === item.id ? "page" : undefined}
            >
              <item.icon size={19} aria-hidden="true" />
              {item.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="sidebar-version">STUDIO v0.1</span>
          <p>
            Public benchmark.
            <br />
            Audited pilot results.
          </p>
          <a href={repository} target="_blank" rel="noreferrer">
            AgroGenome-Eval
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      </aside>
      <div className="app-shell">
        <header className="topbar">
          <span>
            AgroGenome-Eval <span className="breadcrumb-divider">/</span>{" "}
            <strong>{page.label}</strong>
          </span>
          <div className="topbar-actions">
            <span className="snapshot-label">
              {lab ? (API_IS_LOCAL ? "Local engine · loopback only" : "Hosted Python engine · HTTPS") : "Public snapshot · v0.1"}
            </span>
            <button
              className="icon-button"
              aria-label={
                theme === "light"
                  ? "Switch to dark theme"
                  : "Switch to light theme"
              }
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <Moon size={19} /> : <Sun size={19} />}
            </button>
          </div>
        </header>
        <main id="main" tabIndex={-1} ref={mainRef} data-page={active}>
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                {lab
                  ? (API_IS_LOCAL ? "GenomeLab · Local Python engine" : "GenomeLab · Hosted Python engine")
                  : active === "benchmark"
                    ? "120 tasks · 2 reference transcripts"
                    : active === "methodology"
                      ? "Research protocol · Sources & scoring"
                      : active === "about"
                        ? "AgroGenome-Eval · Research software"
                        : "GPT-6 High · 14-task development pilot"}
              </p>
              <h1>{page.title}</h1>
              <p>
                {lab
                  ? (API_IS_LOCAL ? "Analyze one unambiguous DNA sequence or single-record FASTA file with the AgroGenome-Eval Python engine running on this computer." : "Analyze one unambiguous DNA sequence or single-record FASTA file using the hosted Python API. Submitted input leaves your device; use public or synthetic sequences only.")
                  : active === "overview"
                  ? "Inspect response formats, scientific grades and coverage in the audited pilot."
                  : active === "benchmark"
                    ? "Browse the published questions, source context and category coverage."
                    : active === "methodology"
                      ? "Follow the source data, capture conditions and published scoring contract."
                      : active === "about"
                        ? "Verified scientific modules, connected through a transparent research interface."
                        : "Explore format compliance and scientific grades with explicit denominators."}
              </p>
            </div>
            {!lab && (
              <button
                className="secondary-button download-button"
                onClick={downloadData}
              >
                <Download size={17} aria-hidden="true" />
                Download public data
              </button>
            )}
          </div>
          <div className="interpretation-note">
            <Info size={18} aria-hidden="true" />
            {lab ? (
              <p>
                <strong>Descriptive facts only.</strong> Length, composition and
                complements do not identify species, gene function, expression,
                drought tolerance, yield or phenotype.
              </p>
            ) : (
              <p>
                <strong>Interpret with care.</strong> Strict accuracy includes
                schema compliance. Twelve invalid responses were not
                comprehensively graded for biological correctness.
              </p>
            )}
          </div>
          {active === "overview" && <Overview />}
          {active === "results" && <Results />}
          {active === "benchmark" && <BenchmarkExplorer />}
          {active === "methodology" && <Methodology />}
          {active === "about" && <About />}
          {lab ? (
            <Suspense
              fallback={
                <p className="panel" role="status">
                  Loading GenomeLab…
                </p>
              }
            >
              <GenomeLab />
            </Suspense>
          ) : (
            <Limitations />
          )}
          <footer>
            <span>
              {lab
                ? "GenomeLab · Analysis with the AgroGenome-Eval Python engine"
                : "BioEval Studio v0.1 · Public research snapshot"}
            </span>
            <a
              href={docs(
                lab
                  ? "src/agrogenome_eval/sequence_analysis.py"
                  : "docs/bioeval_pilot_results_v01.md",
              )}
              target="_blank"
              rel="noreferrer"
            >
              {lab ? "Scientific engine source" : "Source and limitations"}
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </footer>
        </main>
      </div>
    </>
  );
}
