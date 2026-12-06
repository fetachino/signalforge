import { useEffect, useMemo, useState } from "react";
import { validateScenario } from "@signalforge/simulation";
import { useScenarioStore } from "../store/scenario-store.js";
import { simulationIsActive, useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";
import { api } from "../lib/api.js";
import { runLocalComparison } from "../lib/local-compare.js";
import { formatDuration, formatMs, formatPercent, formatRps } from "../lib/format.js";
import { Icon } from "../lib/icons.jsx";
import { Button, Dialog, EmptyState, Spinner } from "./ui.jsx";

function signed(value, formatter) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${formatter(value)}`;
}

function toneFor(delta, direction = "lower") {
  if (Math.abs(delta) < 1e-9) return "neutral";
  const improved = direction === "lower" ? delta < 0 : delta > 0;
  return improved ? "improved" : "regressed";
}

function DeltaCard({ label, value, detail, tone, icon }) {
  return (
    <div className={`delta-card tone-${tone}`}>
      <span className="delta-icon">
        <Icon name={icon} size={15} />
      </span>
      <div>
        <span className="delta-label">{label}</span>
        <strong className="delta-value">{value}</strong>
        <span className="delta-detail">{detail}</span>
      </div>
    </div>
  );
}

function SideSummary({ side, tone }) {
  const summary = side.summary;
  return (
    <div className={`compare-side side-${tone}`}>
      <div className="compare-side-head">
        <span className="side-swatch" />
        <div>
          <h3>{side.label}</h3>
          <p>
            {summary.totalRequests.toLocaleString()} requests over {formatDuration(summary.simTimeMs)}
          </p>
        </div>
      </div>
      <div className="side-kpis">
        <div>
          <span>Error rate</span>
          <strong>{formatPercent(summary.errorRate, 2)}</strong>
        </div>
        <div>
          <span>P95</span>
          <strong>{formatMs(summary.p95LatencyMs)}</strong>
        </div>
        <div>
          <span>Availability</span>
          <strong>{formatPercent(summary.availability, 2)}</strong>
        </div>
      </div>
    </div>
  );
}

function CompareBar({ label, baseline, resilient, baselineLabel, resilientLabel, max = 100, formatter }) {
  const ceiling = Math.max(max, baseline, resilient, 0.0001);
  return (
    <div className="compare-bar">
      <div className="compare-bar-head">
        <span>{label}</span>
        <span>{formatter(Math.max(baseline, resilient))}</span>
      </div>
      <div className="compare-bar-row">
        <span className="bar-name">{baselineLabel}</span>
        <span className="bar-track">
          <span
            className="bar-fill bar-baseline"
            style={{ width: `${Math.min(100, (baseline / ceiling) * 100)}%` }}
          />
        </span>
        <span className="bar-value">{formatter(baseline)}</span>
      </div>
      <div className="compare-bar-row">
        <span className="bar-name">{resilientLabel}</span>
        <span className="bar-track">
          <span
            className="bar-fill bar-resilient"
            style={{ width: `${Math.min(100, (resilient / ceiling) * 100)}%` }}
          />
        </span>
        <span className="bar-value">{formatter(resilient)}</span>
      </div>
    </div>
  );
}

const METRIC_ROWS = [
  {
    label: "Requests",
    baseline: (s) => s.totalRequests.toLocaleString(),
    resilient: (s) => s.totalRequests.toLocaleString(),
  },
  {
    label: "Failures",
    baseline: (s) => s.totalFailures.toLocaleString(),
    resilient: (s) => s.totalFailures.toLocaleString(),
  },
  {
    label: "Error rate",
    baseline: (s) => formatPercent(s.errorRate, 2),
    resilient: (s) => formatPercent(s.errorRate, 2),
  },
  {
    label: "Availability",
    baseline: (s) => formatPercent(s.availability, 2),
    resilient: (s) => formatPercent(s.availability, 2),
  },
  {
    label: "Average latency",
    baseline: (s) => formatMs(s.avgLatencyMs),
    resilient: (s) => formatMs(s.avgLatencyMs),
  },
  {
    label: "P95 latency",
    baseline: (s) => formatMs(s.p95LatencyMs),
    resilient: (s) => formatMs(s.p95LatencyMs),
  },
  {
    label: "Peak queue",
    baseline: (s) => s.peakQueueDepth.toLocaleString(),
    resilient: (s) => s.peakQueueDepth.toLocaleString(),
  },
  {
    label: "Peak error rate",
    baseline: (s) => formatPercent(s.peakErrorRate, 2),
    resilient: (s) => formatPercent(s.peakErrorRate, 2),
  },
  {
    label: "Retry attempts",
    baseline: (s) => s.retryAttempts.toLocaleString(),
    resilient: (s) => s.retryAttempts.toLocaleString(),
  },
  {
    label: "Peak open breakers",
    baseline: (s) => s.peakOpenBreakers.toLocaleString(),
    resilient: (s) => s.peakOpenBreakers.toLocaleString(),
  },
];

function ComparisonResult({ result }) {
  const baseline = result.baseline.summary;
  const resilient = result.resilient.summary;
  const errorDeltaPts = (resilient.errorRate - baseline.errorRate) * 100;
  const availabilityDeltaPts = (resilient.availability - baseline.availability) * 100;
  const latencyTone = toneFor(resilient.p95LatencyMs - baseline.p95LatencyMs, "lower");
  const errorTone = toneFor(errorDeltaPts, "lower");
  const availabilityTone = toneFor(availabilityDeltaPts, "higher");
  const successTone = toneFor(result.deltas.successRps, "higher");
  return (
    <div className="compare-result stack">
      <div className="compare-sides">
        <SideSummary side={result.baseline} tone="baseline" />
        <SideSummary side={result.resilient} tone="resilient" />
      </div>

      <div className="delta-grid">
        <DeltaCard
          label="Error rate"
          value={`${errorDeltaPts > 0 ? "+" : ""}${errorDeltaPts.toFixed(2)} pts`}
          detail={`${formatPercent(baseline.errorRate, 1)} → ${formatPercent(resilient.errorRate, 1)}`}
          tone={errorTone}
          icon="warning"
        />
        <DeltaCard
          label="P95 latency"
          value={signed(resilient.p95LatencyMs - baseline.p95LatencyMs, (value) => formatMs(value))}
          detail={`${formatMs(baseline.p95LatencyMs)} → ${formatMs(resilient.p95LatencyMs)}`}
          tone={latencyTone}
          icon="clock"
        />
        <DeltaCard
          label="Availability"
          value={`${availabilityDeltaPts > 0 ? "+" : ""}${availabilityDeltaPts.toFixed(2)} pts`}
          detail={`${formatPercent(baseline.availability, 1)} → ${formatPercent(resilient.availability, 1)}`}
          tone={availabilityTone}
          icon="shield"
        />
        <DeltaCard
          label="Successful throughput"
          value={
            result.deltas.successRps < 0
              ? `${formatRps(Math.abs(result.deltas.successRps))} lower`
              : result.deltas.successRps > 0
                ? `+${formatRps(result.deltas.successRps)}`
                : "No change"
          }
          detail="Successful requests per simulated second"
          tone={successTone}
          icon="activity"
        />
      </div>

      <div className="compare-bars-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Shape of the trade-off</p>
            <h3>Where the preset helped and where it did not</h3>
          </div>
        </div>
        <CompareBar
          label="Error rate"
          baseline={baseline.errorRate * 100}
          resilient={resilient.errorRate * 100}
          baselineLabel="Baseline"
          resilientLabel="Resilient"
          max={100}
          formatter={(value) => `${value.toFixed(1)}%`}
        />
        <CompareBar
          label="P95 latency"
          baseline={baseline.p95LatencyMs}
          resilient={resilient.p95LatencyMs}
          baselineLabel="Baseline"
          resilientLabel="Resilient"
          max={Math.max(baseline.p95LatencyMs, resilient.p95LatencyMs)}
          formatter={(value) => formatMs(value)}
        />
        <p className="chart-caption">Bars are scaled independently per metric. Shorter is better for both.</p>
      </div>

      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Baseline</th>
              <th scope="col">Resilient preset</th>
            </tr>
          </thead>
          <tbody>
            {METRIC_ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.baseline(baseline)}</td>
                <td>{row.resilient(resilient)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="compare-notes">
        <h3>How to read this</h3>
        <ul>
          {result.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function CompareDialog({ apiOnline }) {
  const open = useUiStore((state) => state.compareOpen);
  const closeCompare = useUiStore((state) => state.closeCompare);
  const showToast = useUiStore((state) => state.showToast);
  const scenario = useScenarioStore((state) => state.scenario);
  const applyResiliencePreset = useScenarioStore((state) => state.applyResiliencePreset);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [source, setSource] = useState(null);
  const [confirmPreset, setConfirmPreset] = useState(false);
  const simulationActive = useSimulationStore((state) => simulationIsActive(state.status));

  const issues = useMemo(() => validateScenario(scenario), [scenario]);
  const errors = issues.filter((issue) => issue.severity === "error");

  useEffect(() => {
    if (!open) {
      setLoading(false);
      setConfirmPreset(false);
      return;
    }
    setResult(null);
    setError(null);
    setSource(null);
    setConfirmPreset(false);
  }, [open]);

  async function run() {
    if (errors.length > 0) return;
    setLoading(true);
    setError(null);
    try {
      let comparison;
      if (apiOnline) {
        comparison = await api.compare({ scenario });
        setSource("API server");
      } else {
        comparison = await runLocalComparison(scenario);
        setSource("browser worker");
      }
      setResult(comparison);
    } catch (err) {
      setError(err.message ?? "Comparison failed");
    } finally {
      setLoading(false);
    }
  }

  function applyPreset() {
    if (simulationActive) return;
    applyResiliencePreset("resilient");
    setConfirmPreset(false);
    closeCompare();
    showToast("Resilient preset applied to every component", "info");
  }

  return (
    <Dialog
      open={open}
      onClose={closeCompare}
      title="Resilience comparison"
      eyebrow="Baseline versus protected topology"
      wide
      footer={
        <>
          <span className="dialog-foot-note">
            {result && source
              ? `Computed in the ${source} · same seed and failure schedule.`
              : "Baseline turns every strategy off; the preset enables conservative defaults."}
          </span>
          <Button variant="ghost" onClick={closeCompare}>
            Close
          </Button>
          {result ? (
            confirmPreset ? (
              <div className="confirm-row">
                <span>Replace all resilience settings?</span>
                <Button variant="danger" size="sm" onClick={applyPreset} disabled={simulationActive}>
                  Apply preset
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmPreset(false)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                variant="secondary"
                icon="shield"
                onClick={() => setConfirmPreset(true)}
                disabled={simulationActive}
                title={simulationActive ? "Stop the active run before changing the topology" : undefined}
              >
                Apply resilient preset
              </Button>
            )
          ) : null}
          <Button variant="primary" icon="compare" onClick={run} disabled={loading || errors.length > 0}>
            {loading ? "Comparing…" : result ? "Run again" : "Run comparison"}
          </Button>
        </>
      }
    >
      <div className="compare-intro">
        <div className="compare-intro-icon">
          <Icon name="compare" size={20} />
        </div>
        <div>
          <p>
            Compare this topology with the same topology stripped of retries, circuit breakers, timeouts,
            bulkheads, caches and rate limits. Both runs keep identical traffic, failures and seed.
          </p>
          <p className="compare-intro-note">
            The resilient side uses the generic preset, not your custom policies. Results are descriptive, not
            a guarantee.
          </p>
        </div>
      </div>

      {errors.length > 0 ? (
        <div className="readiness is-error">
          <Icon name="warning" size={15} />
          <div>
            <strong>Fix validation errors before comparing</strong>
            <ul>
              {errors.slice(0, 5).map((issue) => (
                <li key={`${issue.code}-${issue.path}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="compare-loading">
          <Spinner label="Running comparison" />
          <div>
            <h3>Running both sides</h3>
            <p>Executing the full simulated duration twice with the same deterministic seed.</p>
          </div>
        </div>
      ) : error ? (
        <div className="readiness is-error" role="alert">
          <Icon name="warning" size={15} />
          <div>
            <strong>Comparison failed</strong>
            <p>{error}</p>
            <Button variant="secondary" size="sm" onClick={run}>
              Retry
            </Button>
          </div>
        </div>
      ) : result ? (
        <ComparisonResult result={result} />
      ) : (
        <EmptyState
          icon="compare"
          title="See what resilience actually buys you"
          description="The full scenario runs twice: once with all strategies disabled, once with timeouts, retries, breakers, bulkheads and cache defaults enabled."
          action={
            <Button variant="primary" icon="compare" onClick={run} disabled={errors.length > 0}>
              Run comparison
            </Button>
          }
        />
      )}
    </Dialog>
  );
}
