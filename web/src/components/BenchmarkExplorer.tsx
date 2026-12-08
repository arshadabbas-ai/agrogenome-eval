import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import CopyButton from "./CopyButton";
import { categories, data, labels, type BenchmarkTask } from "../data";

function TaskDialog({
  task,
  onClose,
}: {
  task: BenchmarkTask;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  function containFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const controls = ref.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [tabindex="0"]',
    );
    if (!controls?.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDown={containFocus}
      aria-labelledby="task-title"
    >
      <div className="dialog-heading">
        <div>
          <p className="eyebrow">Original public benchmark prompt</p>
          <h2 id="task-title">{task.id}</h2>
        </div>
        <button
          autoFocus
          className="icon-button"
          aria-label="Close task"
          onClick={() => ref.current?.close()}
        >
          <X size={20} />
        </button>
      </div>
      <p className="dialog-meta">
        {task.species} · {task.partition}
      </p>
      <div className="gold-metadata">
        <strong>Public benchmark gold metadata</strong>
        <p>Task category · {labels[task.category]}</p>
        <p>The category label is excluded from the copied question.</p>
      </div>
      <CopyButton
        text={task.question}
        label="Copy Original Question"
        successMessage="Original question copied."
      />
      <p
        className="original-question"
        tabIndex={0}
        role="region"
        aria-label="Original question text"
      >
        {task.question}
      </p>
      <p className="chart-note">
        This public benchmark question has no linked empirical response.
      </p>
    </dialog>
  );
}

export default function BenchmarkExplorer() {
  const [search, setSearch] = useState("");
  const [species, setSpecies] = useState("all");
  const [category, setCategory] = useState("all");
  const [partition, setPartition] = useState("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<BenchmarkTask | null>(null);
  const rows = data.benchmark.tasks.filter(
    (task) =>
      (species === "all" || task.species === species) &&
      (category === "all" || task.category === category) &&
      (partition === "all" || task.partition === partition) &&
      `${task.id} ${task.accession} ${task.question}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  function reset() {
    setSearch("");
    setSpecies("all");
    setCategory("all");
    setPartition("all");
    setPage(0);
  }
  return (
    <>
      <div className="benchmark-facts">
        <div>
          <strong>{data.benchmark.total}</strong>
          <span>public tasks</span>
        </div>
        <div>
          <strong>{data.benchmark.development}</strong>
          <span>development</span>
        </div>
        <div>
          <strong>{data.benchmark.evaluation}</strong>
          <span>evaluation</span>
        </div>
        <div>
          <strong>{data.benchmark.transcripts.length}</strong>
          <span>source transcripts</span>
        </div>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Explore the benchmark</h2>
            <p>
              Original hypothetical substitutions · 1-based transcript
              coordinates
            </p>
          </div>
        </div>
        <div className="explorer-filters">
          <label className="search-field">
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">Search benchmark</span>
            <input
              type="search"
              placeholder="Search task ID, accession or question"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="select-field">
            Species
            <select
              value={species}
              onChange={(e) => {
                setSpecies(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All species</option>
              <option>Zea mays</option>
              <option>Triticum aestivum</option>
            </select>
          </label>
          <label className="select-field">
            Category
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All categories</option>
              {categories.map((value) => (
                <option value={value} key={value}>
                  {labels[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="select-field">
            Partition
            <select
              value={partition}
              onChange={(e) => {
                setPartition(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All partitions</option>
              <option value="development">Development</option>
              <option value="evaluation">Evaluation</option>
            </select>
          </label>
        </div>
        <div className="results-caption">
          <span role="status">
            {rows.length} of {data.benchmark.total} public tasks
          </span>
          <button className="text-button" onClick={reset}>
            Reset filters
          </button>
        </div>
        <p className="mobile-scroll-hint">
          Scroll horizontally to explore all six columns.
        </p>
        <div
          className="table-scroll"
          role="region"
          aria-label="Public benchmark table"
          tabIndex={0}
        >
          <table className="benchmark-table">
            <caption className="sr-only">
              Filtered public benchmark tasks
            </caption>
            <thead>
              <tr>
                <th>Task ID</th>
                <th>Species</th>
                <th>Category</th>
                <th>Position</th>
                <th>Variant</th>
                <th>Partition</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(page * pageSize, (page + 1) * pageSize)
                .map((task) => (
                  <tr key={task.id}>
                    <td>
                      <button
                        className="task-button"
                        onClick={() => setSelected(task)}
                        aria-label={`Inspect ${task.id}`}
                      >
                        {task.id}
                      </button>
                    </td>
                    <td>
                      <em>{task.species}</em>
                    </td>
                    <td>{labels[task.category]}</td>
                    <td>{task.position}</td>
                    <td>
                      <code>{task.substitution}</code>
                    </td>
                    <td>
                      <span className="partition-label">{task.partition}</span>
                    </td>
                  </tr>
                ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty-state">
                    No matching tasks. Adjust your search or reset the filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="pagination">
          <span>
            Page {page + 1} of {pages}
          </span>
          <div>
            <button
              className="secondary-button"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <button
              className="secondary-button"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
      <section className="panel reference-panel">
        <h2>Two reference transcripts</h2>
        <div className="reference-grid">
          {data.benchmark.transcripts.map((t) => (
            <div key={t.accession}>
              <h3>{t.species}</h3>
              <code>{t.accession}</code>
              <p>
                {t.length.toLocaleString()} nt · CDS {t.cdsStart}–{t.cdsEnd}
              </p>
              <span>
                {t.refseqStatus} RefSeq · {t.protein}
              </span>
            </div>
          ))}
        </div>
      </section>
      {selected && (
        <TaskDialog task={selected} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
