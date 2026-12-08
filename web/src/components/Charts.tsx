import { useState } from "react";
import { formatPercent, labels, percent, pilot } from "../data";

export function ValidityChart() {
  const [mode, setMode] = useState("schema");
  const rows =
    mode === "schema"
      ? [
          { label: "Schema-valid", count: pilot.schemaValid, tone: "green" },
          { label: "Invalid", count: pilot.invalid, tone: "purple" },
        ]
      : [
          { label: "Valid JSON syntax", count: pilot.jsonValid, tone: "green" },
          {
            label: "Invalid JSON syntax",
            count: pilot.syntaxFailures,
            tone: "purple",
          },
        ];
  return (
    <section
      className="panel validity-panel"
      aria-labelledby="validity-heading"
    >
      <div className="panel-heading">
        <div>
          <h2 id="validity-heading">Response validity</h2>
          <p>Every captured response, accounted for</p>
        </div>
        <div
          className="segmented"
          role="group"
          aria-label="Response validity measure"
        >
          <button
            aria-pressed={mode === "schema"}
            onClick={() => setMode("schema")}
          >
            Schema
          </button>
          <button
            aria-pressed={mode === "syntax"}
            onClick={() => setMode("syntax")}
          >
            JSON syntax
          </button>
        </div>
      </div>
      <div className="validity-body" aria-live="polite">
        <div
          className="donut"
          role="img"
          aria-label={`${rows[0].label}: ${rows[0].count} of ${pilot.selected}. ${rows[1].label}: ${rows[1].count} of ${pilot.selected}.`}
          style={{
            background: `conic-gradient(var(--green) 0 ${(rows[0].count / pilot.selected) * 100}%, var(--purple) 0 100%)`,
          }}
        >
          <div className="donut-hole">
            <strong>
              {rows[0].count}
              <span> / {pilot.selected}</span>
            </strong>
            <small>{mode === "schema" ? "schema-valid" : "syntax-valid"}</small>
          </div>
        </div>
        <div className="chart-legend">
          {rows.map((row) => (
            <div className="legend-row" key={row.label}>
              <span className={`swatch ${row.tone}`} />
              <span>{row.label}</span>
              <strong>{row.count}</strong>
            </div>
          ))}
          <p className="chart-note">
            {mode === "schema"
              ? "A valid schema is required before scientific grading."
              : "Three syntax-valid objects fail the response schema."}
          </p>
        </div>
      </div>
      <div className="task-strip" aria-hidden="true">
        {Array.from({ length: pilot.selected }, (_, i) => (
          <span key={i} className={i < rows[0].count ? "green" : "purple"} />
        ))}
      </div>
      <p className="footnote">
        Each segment represents one selected task. Order is illustrative.
      </p>
    </section>
  );
}

export function FailureChart() {
  const [selected, setSelected] = useState<string | null>(null);
  const rows = [
    {
      label: "JSON syntax",
      count: pilot.syntaxFailures,
      tone: "purple",
      detail:
        "Seven fenced responses and two responses with backslash/HTML artifacts failed parsing.",
    },
    {
      label: "Enumeration",
      count: pilot.enumFailures,
      tone: "amber",
      detail:
        "Three valid JSON objects used UTR labels outside the accepted schema enums.",
    },
  ];
  return (
    <section className="panel" aria-labelledby="failure-heading">
      <div className="panel-heading">
        <div>
          <h2 id="failure-heading">Where formatting failed</h2>
          <p>12 invalid responses · zero before biological grading</p>
        </div>
      </div>
      <div className="bar-chart">
        {rows.map((row) => (
          <button
            className="bar-row"
            key={row.label}
            aria-pressed={selected === row.label}
            onClick={() =>
              setSelected(selected === row.label ? null : row.label)
            }
          >
            <span className="bar-label">
              {row.label}
              <strong>
                {row.count}
                <small> / {pilot.invalid}</small>
              </strong>
            </span>
            <span className="track">
              <span
                className={row.tone}
                style={{ width: `${(row.count / pilot.invalid) * 100}%` }}
              />
            </span>
          </button>
        ))}
      </div>
      <p className="chart-note" aria-live="polite">
        {rows.find((row) => row.label === selected)?.detail ??
          "Select a bar to inspect its recorded formatting diagnostic."}
      </p>
    </section>
  );
}

export function SpeciesChart() {
  return (
    <section className="panel" aria-labelledby="species-heading">
      <div className="panel-heading">
        <div>
          <h2 id="species-heading">Across the two species</h2>
          <p>Strict exact matches within each seven-task sample</p>
        </div>
        <span className="panel-unit">Exact / selected</span>
      </div>
      <div className="species-list">
        {pilot.species.map((species) => (
          <div className="species-row" key={species.name}>
            <div className="species-label">
              <span className="plant-symbol" aria-hidden="true">
                {species.name.startsWith("Maize") ? "M" : "W"}
              </span>
              <div>
                <strong>{species.name.split(",")[0]}</strong>
                <em>{species.name.split(",")[1]?.trim()}</em>
              </div>
              <b>
                {species.exact}
                <small> / {species.selected}</small>
              </b>
            </div>
            <div
              className="seven-units"
              role="img"
              aria-label={`${species.name}: ${species.exact} exact match out of ${species.selected}`}
            >
              {Array.from({ length: species.selected }, (_, i) => (
                <span
                  className={i < species.exact ? "green" : "neutral"}
                  key={i}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="footnote">
        Equal totals describe this sample; each species has one observation per
        category.
      </p>
    </section>
  );
}

export function CategoryChart() {
  const [metric, setMetric] = useState("exact");
  return (
    <section
      className="panel category-panel"
      aria-labelledby="category-heading"
    >
      <div className="panel-heading">
        <div>
          <h2 id="category-heading">Task-category outcomes</h2>
          <p>Two selected tasks per gold category</p>
        </div>
        <label className="select-field compact">
          Measure
          <select value={metric} onChange={(e) => setMetric(e.target.value)}>
            <option value="exact">Exact matches</option>
            <option value="invalid">Invalid responses</option>
          </select>
        </label>
      </div>
      <div className="category-bars">
        {pilot.categories.map((row) => {
          const count = metric === "exact" ? row.exact : row.invalid;
          return (
            <div className="category-row" key={row.category}>
              <span>{labels[row.category]}</span>
              <div
                className="track"
                role="img"
                aria-label={`${labels[row.category]}: ${count} ${metric} out of ${row.selected}`}
              >
                <span
                  className={metric === "exact" ? "green" : "purple"}
                  style={{ width: `${(count / row.selected) * 100}%` }}
                />
              </div>
              <strong>
                {count}
                <small> / {row.selected}</small>
              </strong>
            </div>
          );
        })}
      </div>
      <p className="footnote">
        Changing this measure preserves the denominator of two per category.
      </p>
    </section>
  );
}

export function ScoreTable() {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Read the denominators</h2>
          <p>Two eligible answers, fourteen selected tasks</p>
        </div>
      </div>
      <p className="mobile-scroll-hint">
        Scroll horizontally to read the calculations and values.
      </p>
      <div
        className="table-scroll"
        role="region"
        aria-label="Scoring denominators table"
        tabIndex={0}
      >
        <table className="score-table">
          <caption className="sr-only">
            Published scoring measures and denominators
          </caption>
          <thead>
            <tr>
              <th>Measure</th>
              <th>Calculation</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Strict exact-match accuracy</th>
              <td>
                {pilot.exact} / {pilot.selected} selected
              </td>
              <td>{formatPercent(percent(pilot.exact, pilot.selected))}</td>
            </tr>
            <tr>
              <th>Valid-answer mean score</th>
              <td>
                {pilot.scoreSum} / {pilot.schemaValid} valid
              </td>
              <td>{pilot.scoreSum / pilot.schemaValid} / 100</td>
            </tr>
            <tr>
              <th>Coverage-adjusted mean</th>
              <td>
                {pilot.scoreSum} / {pilot.selected} selected
              </td>
              <td>{(pilot.scoreSum / pilot.selected).toFixed(4)} / 100</td>
            </tr>
            <tr>
              <th>Response coverage</th>
              <td>
                {pilot.attempted} / {pilot.selected} selected
              </td>
              <td>{formatPercent(percent(pilot.attempted, pilot.selected))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
