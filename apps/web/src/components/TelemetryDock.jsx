import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useScenarioStore } from "../store/scenario-store.js";
import { useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";
import { Icon } from "../lib/icons.jsx";
import { formatDuration, formatMs, formatPercent, formatRps, formatSimTime } from "../lib/format.js";
import { Badge, Button, EmptyState, IconButton } from "./ui.jsx";

const CHART_METRICS = [
  {
    id: "rps",
    label: "Throughput",
    color: "#4cc2ff",
    unit: "req/s",
    accessor: (frame) => frame.system.requestsPerSec,
  },
  {
    id: "p95",
    label: "P95 latency",
    color: "#b899ff",
    unit: "ms",
    accessor: (frame) => frame.system.latencyP95Ms,
  },
  {
    id: "error",
    label: "Error rate",
    color: "#ff6b81",
    unit: "%",
    accessor: (frame) => frame.system.errorRate * 100,
  },
];

const EVENT_ICONS = {
  "simulation-started": "play",
  "simulation-completed": "check",
  "failure-injected": "warning",
  "failure-cleared": "check",
  "node-saturated": "warning",
  "node-recovered": "check",
  "circuit-open": "breaker",
  "circuit-closed": "check",
  "queue-overflow": "queue",
  "timeout-spike": "clock",
  "rate-limited": "shield",
  "traffic-spike": "activity",
};

const SEVERITY_TONE = { info: "info", warning: "warning", critical: "danger" };

function Kpi({ label, value, hint, tone = "" }) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <strong className={["kpi-value", tone].filter(Boolean).join(" ")}>{value}</strong>
      {hint ? <span className="kpi-hint">{hint}</span> : null}
    </div>
  );
}

function Overview({ onRun, locked }) {
  const frames = useSimulationStore((state) => state.frames);
  const frame = useSimulationStore((state) => state.frame);
  const summary = useSimulationStore((state) => state.summary);
  const status = useSimulationStore((state) => state.status);
  const scenario = useScenarioStore((state) => state.scenario);
  const [metricId, setMetricId] = useState("rps");
  const metric = CHART_METRICS.find((item) => item.id === metricId) ?? CHART_METRICS[0];

  const data = useMemo(() => {
    const recent = frames.slice(-160);
    return recent.map((item) => ({
      t: item.simTimeMs / 1000,
      value: metric.accessor(item),
      rps: item.system.requestsPerSec,
      p95: item.system.latencyP95Ms,
      error: item.system.errorRate * 100,
    }));
  }, [frames, metric]);

  if (!frame) {
    return (
      <EmptyState
        icon="activity"
        title="No telemetry yet"
        description="Start a simulation to watch throughput, latency, queues and failures unfold from the actual engine."
        action={
          <Button variant="primary" icon="play" onClick={onRun} disabled={locked}>
            Run simulation
          </Button>
        }
      />
    );
  }

  const system = frame.system;
  const progress = Math.min(100, (frame.simTimeMs / Math.max(1, scenario.traffic.durationMs)) * 100);
  return (
    <div className="dock-overview">
      <div className="kpi-grid">
        <Kpi
          label="Throughput"
          value={formatRps(system.requestsPerSec)}
          hint={`${formatPercent(system.successPerSec / Math.max(1, system.requestsPerSec), 0)} success`}
        />
        <Kpi
          label="Error rate"
          value={formatPercent(system.errorRate, 2)}
          tone={system.errorRate > 0.05 ? "is-bad" : ""}
          hint={`${formatRps(system.failurePerSec)} failing`}
        />
        <Kpi
          label="P95 latency"
          value={formatMs(system.latencyP95Ms)}
          tone={system.latencyP95Ms > 1000 ? "is-warning" : ""}
          hint={`avg ${formatMs(system.latencyAvgMs)}`}
        />
        <Kpi
          label="Availability"
          value={formatPercent(system.availability, 2)}
          hint={`${system.activeFailures} active failure${system.activeFailures === 1 ? "" : "s"}`}
        />
        <Kpi
          label="Queue depth"
          value={Math.round(system.queueDepth).toLocaleString()}
          hint={`${system.openBreakers} open breaker${system.openBreakers === 1 ? "" : "s"}`}
        />
      </div>
      <div className="dock-chart-card">
        <div className="chart-head">
          <div>
            <p className="eyebrow">Run behavior</p>
            <h3>{metric.label} over simulated time</h3>
          </div>
          <div className="chart-switch" role="group" aria-label="Chart metric">
            {CHART_METRICS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={metricId === item.id}
                className={metricId === item.id ? "is-active" : ""}
                onClick={() => setMetricId(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="chart-progress">
          <span style={{ width: `${progress}%` }} />
        </div>
        <div
          className="chart-body"
          role="img"
          aria-label={`${metric.label} chart from ${formatSimTime(frames[0]?.simTimeMs ?? 0)} to ${formatSimTime(frame.simTimeMs)}`}
        >
          <ResponsiveContainer width="100%" height={158}>
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id={`fill-${metric.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={metric.color} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={metric.color} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1a2639" strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="t"
                tickFormatter={(value) => (value < 10 ? `${value.toFixed(1)}s` : `${Math.round(value)}s`)}
                stroke="#43536b"
                tick={{ fill: "#7d8da5", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                minTickGap={32}
              />
              <YAxis
                stroke="#43536b"
                tick={{ fill: "#7d8da5", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(value) =>
                  metric.id === "error" ? `${Math.round(value)}%` : Math.round(value).toString()
                }
              />
              <Tooltip
                contentStyle={{
                  background: "#0c1320",
                  border: "1px solid #263650",
                  borderRadius: 8,
                  fontSize: 12,
                  color: "#eaf1fb",
                }}
                labelFormatter={(value) => `t = ${formatSimTime(Number(value) * 1000)}`}
                formatter={(value) => [
                  metric.id === "error"
                    ? formatPercent(Number(value) / 100, 2)
                    : `${Math.round(Number(value)).toLocaleString()} ${metric.unit}`,
                  metric.label,
                ]}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={metric.color}
                strokeWidth={2}
                fill={`url(#fill-${metric.id})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
      {summary && (status === "completed" || status === "stopped") ? (
        <div className="run-summary">
          <div className="run-summary-head">
            <div>
              <p className="eyebrow">{status === "stopped" ? "Stopped run" : "Completed run"}</p>
              <h3>Deterministic summary</h3>
            </div>
            <Badge tone="info">{summary.steps.toLocaleString()} steps</Badge>
          </div>
          <div className="summary-grid">
            <div>
              <span>Requests</span>
              <strong>{summary.totalRequests.toLocaleString()}</strong>
            </div>
            <div>
              <span>Failures</span>
              <strong>{summary.totalFailures.toLocaleString()}</strong>
            </div>
            <div>
              <span>Error rate</span>
              <strong>{formatPercent(summary.errorRate, 2)}</strong>
            </div>
            <div>
              <span>P95</span>
              <strong>{formatMs(summary.p95LatencyMs)}</strong>
            </div>
            <div>
              <span>Peak queue</span>
              <strong>{summary.peakQueueDepth.toLocaleString()}</strong>
            </div>
            <div>
              <span>Retries</span>
              <strong>{summary.retryAttempts.toLocaleString()}</strong>
            </div>
          </div>
        </div>
      ) : status === "running" ? (
        <div className="dock-side-note">
          <span className="pulse-dot" />
          <span>
            Live engine · step {Math.ceil(frame.simTimeMs / scenario.simulation.stepMs).toLocaleString()} of{" "}
            {Math.ceil(scenario.traffic.durationMs / scenario.simulation.stepMs).toLocaleString()}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Events({ scenario }) {
  const events = useSimulationStore((state) => state.events);
  const [filter, setFilter] = useState("all");
  const nodeNames = useMemo(() => {
    const map = new Map();
    for (const node of scenario.topology.nodes) map.set(node.id, node.name);
    return map;
  }, [scenario]);
  const filtered = useMemo(() => {
    const ordered = [...events].reverse();
    return filter === "all" ? ordered : ordered.filter((event) => event.severity === filter);
  }, [events, filter]);

  return (
    <div className="events-wrap">
      <div className="events-toolbar">
        <div className="filter-pills" role="group" aria-label="Filter events by severity">
          {["all", "info", "warning", "critical"].map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={filter === option}
              className={filter === option ? "is-active" : ""}
              onClick={() => setFilter(option)}
            >
              {option === "all" ? "All events" : option}
            </button>
          ))}
        </div>
        <span className="events-count">{filtered.length} shown</span>
      </div>
      {filtered.length === 0 ? (
        <EmptyState
          icon="clock"
          title={events.length === 0 ? "No events yet" : "No events match this filter"}
          description="Saturation, circuit breaker transitions, injected failures and recovery all appear here."
        />
      ) : (
        <ol className="event-list">
          {filtered.slice(0, 250).map((event) => (
            <li key={event.id} className={`event-row event-${event.severity}`}>
              <span className="event-time">{formatSimTime(event.simTimeMs)}</span>
              <span className="event-icon">
                <Icon name={EVENT_ICONS[event.type] ?? "activity"} size={14} />
              </span>
              <div className="event-copy">
                <span>{event.message}</span>
                <span className="event-meta">
                  {event.nodeId
                    ? (nodeNames.get(event.nodeId) ?? event.nodeId)
                    : event.edgeId
                      ? `edge ${event.edgeId}`
                      : "system"}
                  <span className="event-sep">·</span>
                  {event.type.replaceAll("-", " ")}
                </span>
              </div>
              <Badge tone={SEVERITY_TONE[event.severity]}>{event.severity}</Badge>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Components({ scenario }) {
  const frame = useSimulationStore((state) => state.frame);
  const selection = useScenarioStore((state) => state.selection);
  const setSelection = useScenarioStore((state) => state.setSelection);
  const setInspectorTab = useScenarioStore((state) => state.setInspectorTab);
  const openInspector = useUiStore((state) => state.openInspector);
  const rows = useMemo(
    () =>
      scenario.topology.nodes.map((node) => ({
        node,
        metrics: frame?.nodes[node.id],
      })),
    [scenario, frame],
  );

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="topology"
        title="No components"
        description="Add a component to see per-node telemetry."
      />
    );
  }

  function selectNode(nodeId) {
    setSelection("node", nodeId);
    setInspectorTab("properties");
    openInspector();
  }

  return (
    <div className="components-table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Component</th>
            <th scope="col">Status</th>
            <th scope="col">Calls</th>
            <th scope="col">Errors</th>
            <th scope="col">P95</th>
            <th scope="col">Queue</th>
            <th scope="col">Utilization</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ node, metrics }) => (
            <tr
              key={node.id}
              className={selection.kind === "node" && selection.id === node.id ? "is-selected" : ""}
            >
              <th scope="row">
                <button type="button" className="table-node" onClick={() => selectNode(node.id)}>
                  <span className={`table-dot led-${metrics?.status ?? "healthy"}`} />
                  <span>{node.name}</span>
                </button>
              </th>
              <td>
                <Badge
                  tone={
                    metrics?.status === "failed"
                      ? "danger"
                      : metrics?.status === "degraded"
                        ? "warning"
                        : "success"
                  }
                >
                  {metrics?.status ?? "idle"}
                </Badge>
              </td>
              <td>{formatRps(metrics?.callsPerSec ?? 0)}</td>
              <td className={metrics?.errorRate > 0 ? "is-bad" : ""}>
                {formatPercent(metrics?.errorRate ?? 0, 2)}
              </td>
              <td>{formatMs(metrics?.latencyP95Ms ?? 0)}</td>
              <td>{Math.round(metrics?.queueDepth ?? 0).toLocaleString()}</td>
              <td>
                <span className="inline-util">
                  <span className="inline-util-track">
                    <span
                      style={{ width: `${Math.min(100, (metrics?.utilization ?? 0) * 100)}%` }}
                      className={(metrics?.utilization ?? 0) > 0.9 ? "is-hot" : ""}
                    />
                  </span>
                  {formatPercent(metrics?.utilization ?? 0, 0)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TelemetryDock({ onRun }) {
  const frame = useSimulationStore((state) => state.frame);
  const status = useSimulationStore((state) => state.status);
  const scenario = useScenarioStore((state) => state.scenario);
  const collapsed = useUiStore((state) => state.dockCollapsed);
  const toggleDock = useUiStore((state) => state.toggleDock);
  const [tab, setTab] = useState("overview");
  const locked = status === "starting" || status === "running" || status === "paused";
  const progress = frame
    ? Math.min(100, (frame.simTimeMs / Math.max(1, scenario.traffic.durationMs)) * 100)
    : 0;

  return (
    <section
      className={["telemetry-dock", collapsed ? "is-collapsed" : "", !frame ? "is-empty" : ""]
        .filter(Boolean)
        .join(" ")}
      aria-label="Telemetry"
    >
      <header className="dock-head">
        <div className="dock-title">
          <span className={["dock-live", status === "running" ? "is-live" : ""].filter(Boolean).join(" ")} />
          <div>
            <div className="dock-title-line">
              <h2>Telemetry</h2>
              <span className="dock-clock">
                {frame ? formatSimTime(frame.simTimeMs) : "0.0s"}
                <span> / {formatDuration(scenario.traffic.durationMs)}</span>
              </span>
            </div>
            <div className="dock-mini">
              {frame ? (
                <>
                  <span>{formatRps(frame.system.requestsPerSec)}</span>
                  <span className="dock-mini-sep" />
                  <span className={frame.system.errorRate > 0.05 ? "is-bad" : ""}>
                    {formatPercent(frame.system.errorRate, 1)} err
                  </span>
                  <span className="dock-mini-sep" />
                  <span>{formatMs(frame.system.latencyP95Ms)} p95</span>
                </>
              ) : (
                <span>Awaiting first run</span>
              )}
            </div>
          </div>
        </div>
        <nav className="dock-tabs" aria-label="Telemetry views">
          {[
            { id: "overview", label: "Overview", icon: "activity" },
            { id: "events", label: "Events", icon: "clock" },
            { id: "components", label: "Components", icon: "service" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? "is-active" : ""}
              onClick={() => {
                setTab(item.id);
                if (collapsed) toggleDock();
              }}
              aria-label={item.label}
            >
              <Icon name={item.icon} size={14} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="dock-actions">
          <div className="dock-progress" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
          <IconButton
            icon={collapsed ? "chevronUp" : "chevronDown"}
            label={collapsed ? "Expand telemetry" : "Collapse telemetry"}
            onClick={toggleDock}
          />
        </div>
      </header>
      {!collapsed ? (
        <div className="dock-body">
          {tab === "overview" ? <Overview onRun={onRun} locked={locked} /> : null}
          {tab === "events" ? <Events scenario={scenario} /> : null}
          {tab === "components" ? <Components scenario={scenario} /> : null}
        </div>
      ) : null}
    </section>
  );
}
