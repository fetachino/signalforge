import { useEffect, useMemo, useState } from "react";
import { FAILURE_TYPES, NODE_KIND_META, TRAFFIC_PROFILES } from "@signalforge/shared";
import { validateScenario } from "@signalforge/simulation";
import { useScenarioStore } from "../store/scenario-store.js";
import { simulationIsActive, useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";
import { Icon } from "../lib/icons.jsx";
import {
  formatDuration,
  formatMs,
  formatPercent,
  formatRps,
  formatSimTime,
  parseTags,
  titleCase,
} from "../lib/format.js";
import {
  Badge,
  Button,
  Field,
  IconButton,
  NumberInput,
  Section,
  Select,
  TextArea,
  TextInput,
  Toggle,
} from "./ui.jsx";

const TABS = [
  { id: "properties", label: "Properties" },
  { id: "scenario", label: "Scenario" },
  { id: "failures", label: "Failures" },
];

const FAILURE_LABELS = {
  unavailable: "Unavailable",
  latency: "Added latency",
  capacity: "Capacity loss",
  partition: "Network partition",
  "database-slowdown": "Database slowdown",
  "queue-saturation": "Queue saturation",
  "external-failure": "External failure",
};

const MAGNITUDE = {
  latency: { unit: "ms", min: 0, max: 60000, step: 50, scale: 1 },
  "database-slowdown": { unit: "ms", min: 0, max: 60000, step: 50, scale: 1 },
  capacity: { unit: "%", min: 0, max: 100, step: 5, scale: 100 },
  "queue-saturation": { unit: "%", min: 0, max: 100, step: 5, scale: 100 },
};

const POLICIES = [
  {
    id: "retries",
    title: "Retries",
    description: "Retry failed dependency calls with linear backoff.",
    fields: [
      { key: "maxAttempts", label: "Max attempts", min: 1, max: 10, step: 1 },
      { key: "backoffMs", label: "Backoff", min: 0, max: 10000, step: 10, suffix: "ms" },
    ],
  },
  {
    id: "circuitBreaker",
    title: "Circuit breaker",
    description: "Trip an edge after repeated failures, then probe to recover.",
    fields: [
      { key: "failureThreshold", label: "Failure threshold", min: 1, max: 100, step: 1 },
      { key: "windowMs", label: "Window", min: 100, max: 60000, step: 100, suffix: "ms" },
      { key: "openMs", label: "Open duration", min: 100, max: 600000, step: 100, suffix: "ms" },
      { key: "halfOpenMaxCalls", label: "Probe calls", min: 1, max: 100, step: 1 },
    ],
  },
  {
    id: "timeout",
    title: "Timeout",
    description: "Stop waiting on a slow dependency and free the caller.",
    fields: [{ key: "timeoutMs", label: "Timeout", min: 100, max: 600000, step: 100, suffix: "ms" }],
  },
  {
    id: "bulkhead",
    title: "Bulkhead",
    description: "Cap concurrent work so one dependency cannot swallow the pool.",
    fields: [{ key: "maxConcurrent", label: "Max concurrent", min: 1, max: 100000, step: 5 }],
  },
  {
    id: "cache",
    title: "Cache",
    description: "Serve a share of reads locally and skip downstream demand.",
    fields: [
      { key: "hitRate", label: "Hit rate", min: 0, max: 100, step: 5, percent: true },
      { key: "ttlMs", label: "TTL", min: 0, max: 3600000, step: 1000, suffix: "ms" },
    ],
  },
  {
    id: "rateLimit",
    title: "Rate limit",
    description: "Reject excess traffic before it reaches the dependency.",
    fields: [{ key: "maxRps", label: "Max throughput", min: 1, max: 1000000, step: 10, suffix: "req/s" }],
  },
];

function SimulationLockNotice({ locked }) {
  if (!locked) return null;
  return (
    <div className="inline-notice">
      <Icon name="info" size={15} />
      <span>Editing is locked while a run is active. Stop or reset the simulation to change the model.</span>
    </div>
  );
}

function DeleteButton({ label, onConfirm }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="danger-ghost" icon="trash" onClick={() => setConfirming(true)}>
        {label}
      </Button>
    );
  }
  return (
    <div className="confirm-row">
      <span>This cannot be undone.</span>
      <Button variant="danger" size="sm" onClick={onConfirm}>
        Confirm delete
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </div>
  );
}

function LiveNodeMetrics({ node, metrics }) {
  if (!metrics) return null;
  return (
    <div className="live-card">
      <div className="live-card-head">
        <span className="live-label">Live component</span>
        <Badge
          tone={
            metrics.status === "failed" ? "danger" : metrics.status === "degraded" ? "warning" : "success"
          }
          dot
        >
          {metrics.status}
        </Badge>
      </div>
      <div className="live-grid">
        <div>
          <span className="live-k">Throughput</span>
          <strong>{formatRps(metrics.callsPerSec)}</strong>
        </div>
        <div>
          <span className="live-k">Error rate</span>
          <strong className={metrics.errorRate > 0 ? "is-bad" : ""}>
            {formatPercent(metrics.errorRate)}
          </strong>
        </div>
        <div>
          <span className="live-k">P95 latency</span>
          <strong>{formatMs(metrics.latencyP95Ms)}</strong>
        </div>
        <div>
          <span className="live-k">Queue</span>
          <strong>
            {Math.round(metrics.queueDepth)} <small>/ {node.maxQueue}</small>
          </strong>
        </div>
      </div>
      <div className="util-row">
        <span>Utilization</span>
        <strong>{formatPercent(metrics.utilization, 0)}</strong>
      </div>
      <div className="util-track">
        <span
          style={{ width: `${Math.min(100, metrics.utilization * 100)}%` }}
          className={metrics.utilization > 0.9 ? "is-hot" : ""}
        />
      </div>
    </div>
  );
}

function ResilienceEditor({ node, locked }) {
  const updateResilience = useScenarioStore((state) => state.updateResilience);
  return (
    <Section title="Resilience" className="resilience-section">
      <p className="section-copy">Policies apply to calls leaving this component toward its dependencies.</p>
      {POLICIES.map((policy) => {
        const config = node.resilience[policy.id];
        return (
          <div
            key={policy.id}
            className={["policy", config.enabled ? "is-enabled" : ""].filter(Boolean).join(" ")}
          >
            <div className="policy-head">
              <div>
                <h4>{policy.title}</h4>
                <p>{policy.description}</p>
              </div>
              <Toggle
                checked={config.enabled}
                onChange={(enabled) => updateResilience(node.id, policy.id, { enabled })}
                label={`Enable ${policy.title}`}
                disabled={locked}
              />
            </div>
            {config.enabled ? (
              <div className="policy-fields">
                {policy.fields.map((field) => {
                  const raw = config[field.key];
                  const value = field.percent ? Math.round(raw * 100) : raw;
                  return (
                    <Field key={field.key} label={field.label}>
                      <NumberInput
                        value={value}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        suffix={field.percent ? "%" : field.suffix}
                        disabled={locked}
                        onChange={(next) =>
                          updateResilience(node.id, policy.id, {
                            [field.key]: field.percent ? next / 100 : next,
                          })
                        }
                      />
                    </Field>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </Section>
  );
}

function NodeInspector({ node, locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const updateNode = useScenarioStore((state) => state.updateNode);
  const removeNode = useScenarioStore((state) => state.removeNode);
  const addTrafficSource = useScenarioStore((state) => state.addTrafficSource);
  const removeTrafficSource = useScenarioStore((state) => state.removeTrafficSource);
  const updateTrafficSource = useScenarioStore((state) => state.updateTrafficSource);
  const frame = useSimulationStore((state) => state.frame);
  const showToast = useUiStore((state) => state.showToast);
  const source = scenario.traffic.sources.find((item) => item.nodeId === node.id);

  function toggleEntry(next) {
    if (next) {
      const result = addTrafficSource(node.id);
      if (!result.ok) showToast(result.message, "warning");
    } else {
      removeTrafficSource(node.id);
    }
  }

  return (
    <div className="stack">
      <LiveNodeMetrics node={node} metrics={frame?.nodes[node.id]} />
      <SimulationLockNotice locked={locked} />
      <Section title="Component">
        <Field label="Name">
          <TextInput
            value={node.name}
            maxLength={80}
            disabled={locked}
            onChange={(event) => updateNode(node.id, { name: event.target.value })}
          />
        </Field>
        <div className="field-grid">
          <Field label="Kind">
            <Select value={node.kind} disabled={locked} onChange={(kind) => updateNode(node.id, { kind })}>
              {Object.entries(NODE_KIND_META).map(([kind, meta]) => (
                <option key={kind} value={kind}>
                  {meta.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Capacity" hint="Per instance">
            <NumberInput
              value={node.capacity}
              min={1}
              max={1000000}
              step={5}
              suffix="req/s"
              disabled={locked}
              onChange={(capacity) => updateNode(node.id, { capacity })}
            />
          </Field>
          <Field label="Instances">
            <NumberInput
              value={node.instances}
              min={1}
              max={100}
              disabled={locked}
              onChange={(instances) => updateNode(node.id, { instances: Math.round(instances) })}
            />
          </Field>
          <Field label="Base latency">
            <NumberInput
              value={node.latencyMs}
              min={0}
              max={60000}
              step={1}
              suffix="ms"
              disabled={locked}
              onChange={(latencyMs) => updateNode(node.id, { latencyMs })}
            />
          </Field>
          <Field label="Queue capacity">
            <NumberInput
              value={node.maxQueue}
              min={1}
              max={1000000}
              step={10}
              disabled={locked}
              onChange={(maxQueue) => updateNode(node.id, { maxQueue })}
            />
          </Field>
          <Field label="Intrinsic failure" hint="Per request">
            <NumberInput
              value={Math.round(node.failureProbability * 1000) / 10}
              min={0}
              max={100}
              step={0.1}
              suffix="%"
              disabled={locked}
              onChange={(value) => updateNode(node.id, { failureProbability: Math.min(1, value / 100) })}
            />
          </Field>
        </div>
      </Section>

      <Section title="Entry point">
        <Toggle
          checked={Boolean(source)}
          onChange={toggleEntry}
          label="Receive external traffic"
          description="Traffic sources generate client requests at this component."
          disabled={locked}
        />
        {source ? (
          <Field
            label="Incoming load"
            hint={`${formatRps(node.capacity * node.instances)} configured capacity`}
          >
            <NumberInput
              value={source.rps}
              min={0}
              max={1000000}
              step={5}
              suffix="req/s"
              disabled={locked}
              onChange={(rps) => updateTrafficSource(node.id, rps)}
            />
          </Field>
        ) : null}
      </Section>

      <ResilienceEditor node={node} locked={locked} />

      <div className="danger-zone">
        <DeleteButton
          label="Delete component"
          onConfirm={() => {
            removeNode(node.id);
            showToast(`${node.name} removed from the topology`, "info");
          }}
        />
      </div>
    </div>
  );
}

function EdgeInspector({ edge, locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const updateEdge = useScenarioStore((state) => state.updateEdge);
  const removeEdge = useScenarioStore((state) => state.removeEdge);
  const setSelection = useScenarioStore((state) => state.setSelection);
  const frame = useSimulationStore((state) => state.frame);
  const showToast = useUiStore((state) => state.showToast);
  const source = scenario.topology.nodes.find((node) => node.id === edge.source);
  const target = scenario.topology.nodes.find((node) => node.id === edge.target);
  const metrics = frame?.edges[edge.id];
  return (
    <div className="stack">
      {metrics ? (
        <div className="live-card">
          <div className="live-card-head">
            <span className="live-label">Live dependency</span>
            <Badge
              tone={
                metrics.breakerState === "open"
                  ? "danger"
                  : metrics.breakerState === "half-open"
                    ? "warning"
                    : "success"
              }
              dot
            >
              breaker {metrics.breakerState}
            </Badge>
          </div>
          <div className="live-grid">
            <div>
              <span className="live-k">Calls</span>
              <strong>{formatRps(metrics.callsPerSec)}</strong>
            </div>
            <div>
              <span className="live-k">Error rate</span>
              <strong className={metrics.errorRate > 0 ? "is-bad" : ""}>
                {formatPercent(metrics.errorRate)}
              </strong>
            </div>
            <div>
              <span className="live-k">Rejected</span>
              <strong>{formatRps(metrics.rejectedPerSec)}</strong>
            </div>
          </div>
        </div>
      ) : null}
      <SimulationLockNotice locked={locked} />
      <Section title="Dependency">
        <div className="dependency-route">
          <span>{source?.name ?? "Unknown"}</span>
          <Icon name="arrowRight" size={15} />
          <span>{target?.name ?? "Unknown"}</span>
        </div>
        <p className="section-copy">
          Calls from {source?.name} to {target?.name}. The caller owns retries, timeouts and circuit breakers
          for this edge.
        </p>
        <div className="field-grid">
          <Field label="Edge latency">
            <NumberInput
              value={edge.latencyMs}
              min={0}
              max={60000}
              suffix="ms"
              disabled={locked}
              onChange={(latencyMs) => updateEdge(edge.id, { latencyMs })}
            />
          </Field>
          <Field label="Calls per request">
            <NumberInput
              value={edge.callsPerRequest}
              min={0.1}
              max={100}
              step={0.1}
              suffix="×"
              disabled={locked}
              onChange={(callsPerRequest) => updateEdge(edge.id, { callsPerRequest })}
            />
          </Field>
          <Field label="Edge error rate">
            <NumberInput
              value={Math.round(edge.errorRate * 1000) / 10}
              min={0}
              max={100}
              step={0.1}
              suffix="%"
              disabled={locked}
              onChange={(value) => updateEdge(edge.id, { errorRate: Math.min(1, value / 100) })}
            />
          </Field>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon="arrowRight"
          onClick={() => source && setSelection("node", source.id)}
        >
          Open caller policies
        </Button>
      </Section>
      <div className="danger-zone">
        <DeleteButton
          label="Delete dependency"
          onConfirm={() => {
            removeEdge(edge.id);
            showToast("Dependency removed", "info");
          }}
        />
      </div>
    </div>
  );
}

function ScenarioOverview({ onRun, locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const tags = useScenarioStore((state) => state.tags);
  const setInspectorTab = useScenarioStore((state) => state.setInspectorTab);
  const frame = useSimulationStore((state) => state.frame);
  const issues = useMemo(() => validateScenario(scenario), [scenario]);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const totalRps = scenario.traffic.sources.reduce((sum, source) => sum + source.rps, 0);

  return (
    <div className="stack">
      <div className="overview-hero">
        <span className="overview-icon">
          <Icon name="target" size={20} />
        </span>
        <div>
          <p className="eyebrow">Scenario</p>
          <h3>Ready to explore</h3>
          <p>Select a component or dependency to tune its behavior, or adjust the traffic model.</p>
        </div>
      </div>

      <Section title="Readiness">
        {errors.length === 0 ? (
          <div className="readiness is-ok">
            <Icon name="check" size={15} />
            <span>Structural checks pass. The model is ready to run.</span>
          </div>
        ) : (
          <div className="readiness is-error">
            <Icon name="warning" size={15} />
            <div>
              <strong>
                {errors.length} blocking issue{errors.length === 1 ? "" : "s"}
              </strong>
              <ul>
                {errors.slice(0, 4).map((issue) => (
                  <li key={`${issue.code}-${issue.path}`}>{issue.message}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {warnings.length > 0 ? (
          <div className="readiness is-warn">
            <Icon name="info" size={15} />
            <span>
              {warnings.length} warning{warnings.length === 1 ? "" : "s"} — the run will still start.
            </span>
          </div>
        ) : null}
        <Button variant="primary" icon="play" disabled={errors.length > 0 || locked} onClick={() => onRun()}>
          {locked ? "Simulation active" : "Run this scenario"}
        </Button>
      </Section>

      <Section title="Model at a glance">
        <div className="overview-grid">
          <div>
            <span>Components</span>
            <strong>{scenario.topology.nodes.length}</strong>
          </div>
          <div>
            <span>Dependencies</span>
            <strong>{scenario.topology.edges.length}</strong>
          </div>
          <div>
            <span>Entry load</span>
            <strong>{formatRps(totalRps)}</strong>
          </div>
          <div>
            <span>Duration</span>
            <strong>{formatDuration(scenario.traffic.durationMs)}</strong>
          </div>
        </div>
        <div className="tag-row">
          {tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
        {frame ? (
          <p className="section-copy">
            Showing results from the latest run. Start a new run to apply model changes.
          </p>
        ) : null}
        <Button variant="secondary" size="sm" icon="settings" onClick={() => setInspectorTab("scenario")}>
          Edit traffic and time
        </Button>
      </Section>
    </div>
  );
}

function ScenarioSettings({ locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const scenarioId = useScenarioStore((state) => state.scenarioId);
  const scenarioName = useScenarioStore((state) => state.scenarioName);
  const description = useScenarioStore((state) => state.description);
  const tags = useScenarioStore((state) => state.tags);
  const setMetadata = useScenarioStore((state) => state.setMetadata);
  const updateTraffic = useScenarioStore((state) => state.updateTraffic);
  const updateTrafficSource = useScenarioStore((state) => state.updateTrafficSource);
  const addTrafficSource = useScenarioStore((state) => state.addTrafficSource);
  const removeTrafficSource = useScenarioStore((state) => state.removeTrafficSource);
  const updateSimulation = useScenarioStore((state) => state.updateSimulation);
  const showToast = useUiStore((state) => state.showToast);
  const totalRps = scenario.traffic.sources.reduce((sum, source) => sum + source.rps, 0);

  function addEntryPoint() {
    const used = new Set(scenario.traffic.sources.map((source) => source.nodeId));
    const candidate = scenario.topology.nodes.find((node) => !used.has(node.id));
    if (!candidate) {
      showToast("Every component is already an entry point.", "warning");
      return;
    }
    addTrafficSource(candidate.id);
  }

  return (
    <div className="stack">
      <SimulationLockNotice locked={locked} />
      <Section title="Identity">
        <Field label="Scenario name">
          <TextInput
            value={scenarioName}
            maxLength={80}
            onChange={(event) => setMetadata({ scenarioName: event.target.value })}
          />
        </Field>
        <Field label="Description">
          <TextArea
            value={description}
            maxLength={2000}
            rows={3}
            onChange={(event) => setMetadata({ description: event.target.value })}
          />
        </Field>
        <Field label="Tags" hint="Comma separated, up to 12">
          <TextInput
            key={`tags-${scenarioId}-${tags.join(",")}`}
            defaultValue={tags.join(", ")}
            onBlur={(event) => setMetadata({ tags: parseTags(event.target.value) })}
          />
        </Field>
      </Section>

      <Section title="Traffic" action={<span className="section-meta">{formatRps(totalRps)} total</span>}>
        <div className="source-list">
          {scenario.traffic.sources.map((source) => {
            const node = scenario.topology.nodes.find((item) => item.id === source.nodeId);
            return (
              <div className="source-row" key={source.nodeId}>
                <div className="source-name">
                  <span className="source-dot" />
                  <span>{node?.name ?? "Removed component"}</span>
                </div>
                <NumberInput
                  value={source.rps}
                  min={0}
                  max={1000000}
                  step={5}
                  suffix="req/s"
                  disabled={locked}
                  aria-label={`Traffic to ${node?.name ?? source.nodeId}`}
                  onChange={(rps) => updateTrafficSource(source.nodeId, rps)}
                />
                <IconButton
                  icon="close"
                  label={`Remove entry point ${node?.name ?? source.nodeId}`}
                  onClick={() => removeTrafficSource(source.nodeId)}
                  disabled={locked}
                />
              </div>
            );
          })}
        </div>
        {scenario.traffic.sources.length === 0 ? (
          <p className="section-copy">No entry points yet. Add one to generate client traffic.</p>
        ) : null}
        <Button variant="secondary" size="sm" icon="plus" onClick={addEntryPoint} disabled={locked}>
          Add entry point
        </Button>
        <div className="field-grid">
          <Field label="Profile">
            <Select
              value={scenario.traffic.profile}
              disabled={locked}
              onChange={(profile) => updateTraffic({ profile })}
            >
              {TRAFFIC_PROFILES.map((profile) => (
                <option key={profile} value={profile}>
                  {titleCase(profile)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Duration">
            <NumberInput
              value={scenario.traffic.durationMs / 1000}
              min={1}
              max={3600}
              step={5}
              suffix="s"
              disabled={locked}
              onChange={(seconds) => updateTraffic({ durationMs: Math.max(1000, seconds * 1000) })}
            />
          </Field>
          {scenario.traffic.profile === "ramp" ? (
            <Field label="Ramp up" hint="From zero to full load">
              <NumberInput
                value={scenario.traffic.rampUpMs / 1000}
                min={0}
                max={3600}
                step={1}
                suffix="s"
                disabled={locked}
                onChange={(seconds) => updateTraffic({ rampUpMs: seconds * 1000 })}
              />
            </Field>
          ) : null}
          {scenario.traffic.profile === "spike" ? (
            <>
              <Field label="Spike starts">
                <NumberInput
                  value={scenario.traffic.spikeStartMs / 1000}
                  min={0}
                  max={3600}
                  step={1}
                  suffix="s"
                  disabled={locked}
                  onChange={(seconds) => updateTraffic({ spikeStartMs: seconds * 1000 })}
                />
              </Field>
              <Field label="Spike lasts">
                <NumberInput
                  value={scenario.traffic.spikeDurationMs / 1000}
                  min={1}
                  max={3600}
                  step={1}
                  suffix="s"
                  disabled={locked}
                  onChange={(seconds) => updateTraffic({ spikeDurationMs: seconds * 1000 })}
                />
              </Field>
              <Field label="Spike multiplier">
                <NumberInput
                  value={scenario.traffic.spikeMultiplier}
                  min={1}
                  max={20}
                  step={0.5}
                  suffix="×"
                  disabled={locked}
                  onChange={(spikeMultiplier) => updateTraffic({ spikeMultiplier })}
                />
              </Field>
            </>
          ) : null}
        </div>
      </Section>

      <Section title="Simulation engine">
        <p className="section-copy">
          Fixed steps are independent of rendering. Same seed and model produce the same run.
        </p>
        <div className="field-grid">
          <Field label="Seed">
            <NumberInput
              value={scenario.simulation.seed}
              min={0}
              max={2147483647}
              step={1}
              disabled={locked}
              onChange={(seed) => updateSimulation({ seed: Math.max(0, Math.round(seed)) })}
            />
          </Field>
          <Field label="Step">
            <NumberInput
              value={scenario.simulation.stepMs}
              min={10}
              max={2000}
              step={10}
              suffix="ms"
              disabled={locked}
              onChange={(stepMs) => updateSimulation({ stepMs: Math.min(2000, Math.max(10, stepMs)) })}
            />
          </Field>
          <Field label="Metrics window">
            <NumberInput
              value={scenario.simulation.metricsWindowMs}
              min={100}
              max={60000}
              step={100}
              suffix="ms"
              disabled={locked}
              onChange={(metricsWindowMs) => updateSimulation({ metricsWindowMs })}
            />
          </Field>
          <Field label="Sample budget" hint="Per step">
            <NumberInput
              value={scenario.simulation.sampleBudgetPerStep}
              min={50}
              max={20000}
              step={50}
              disabled={locked}
              onChange={(sampleBudgetPerStep) => updateSimulation({ sampleBudgetPerStep })}
            />
          </Field>
        </div>
        <p className="engine-note">
          {formatDuration(scenario.traffic.durationMs)} run · {scenario.simulation.stepMs} ms step ·{" "}
          {Math.ceil(scenario.traffic.durationMs / scenario.simulation.stepMs).toLocaleString()} steps
        </p>
      </Section>
    </div>
  );
}

function FailureMagnitudeField({ failure, onUpdate, disabled }) {
  const config = MAGNITUDE[failure.type];
  if (!config) return null;
  const value = failure.magnitude * config.scale;
  return (
    <Field label="Magnitude">
      <NumberInput
        value={value}
        min={config.min}
        max={config.max}
        step={config.step}
        suffix={config.unit}
        disabled={disabled}
        onChange={(next) => onUpdate({ magnitude: next / config.scale })}
      />
    </Field>
  );
}

function RuntimeFailureForm({ nodeId, locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const injectFailure = useSimulationStore((state) => state.injectFailure);
  const status = useSimulationStore((state) => state.status);
  const showToast = useUiStore((state) => state.showToast);
  const [target, setTarget] = useState(nodeId ?? scenario.topology.nodes[0]?.id ?? "");
  const [type, setType] = useState("unavailable");
  const [magnitude, setMagnitude] = useState(1);
  const [durationSeconds, setDurationSeconds] = useState(15);
  const active = status === "running" || status === "paused";
  const config = MAGNITUDE[type];

  useEffect(() => {
    if (nodeId) setTarget(nodeId);
  }, [nodeId]);

  async function inject() {
    const failure = await injectFailure({
      nodeId: target,
      type,
      magnitude,
      durationMs: durationSeconds > 0 ? durationSeconds * 1000 : null,
    });
    if (failure) {
      const node = scenario.topology.nodes.find((item) => item.id === target);
      showToast(`Injected ${FAILURE_LABELS[type].toLowerCase()} into ${node?.name ?? target}`, "warning");
    }
  }

  return (
    <Section title="Inject live failure">
      <p className="section-copy">
        Add a failure at the current simulated time. It is not saved to the scenario.
      </p>
      <div className="field-grid">
        <Field label="Component">
          <Select value={target} disabled={!active || locked} onChange={setTarget}>
            {scenario.topology.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Failure">
          <Select value={type} disabled={!active || locked} onChange={(next) => setType(next)}>
            {FAILURE_TYPES.map((failureType) => (
              <option key={failureType} value={failureType}>
                {FAILURE_LABELS[failureType]}
              </option>
            ))}
          </Select>
        </Field>
        {config ? (
          <Field label="Magnitude">
            <NumberInput
              value={magnitude * config.scale}
              min={config.min}
              max={config.max}
              step={config.step}
              suffix={config.unit}
              disabled={!active || locked}
              onChange={(next) => setMagnitude(next / config.scale)}
            />
          </Field>
        ) : null}
        <Field label="Duration" hint="0 keeps it until cleared">
          <NumberInput
            value={durationSeconds}
            min={0}
            max={3600}
            step={5}
            suffix="s"
            disabled={!active || locked}
            onChange={setDurationSeconds}
          />
        </Field>
      </div>
      <Button variant="danger" icon="warning" onClick={inject} disabled={!active || locked || !target}>
        Inject failure
      </Button>
      {!active ? <p className="field-hint">Start a run to enable live failure injection.</p> : null}
    </Section>
  );
}

function ActiveFailures() {
  const activeFailures = useSimulationStore((state) => state.activeFailures);
  const nodes = useScenarioStore((state) => state.scenario.topology.nodes);
  const status = useSimulationStore((state) => state.status);
  const clearFailure = useSimulationStore((state) => state.clearFailure);
  const showToast = useUiStore((state) => state.showToast);
  const active = status === "running" || status === "paused";
  if (activeFailures.length === 0) {
    return (
      <Section title="Active failures">
        <p className="section-copy">No failure is currently active.</p>
      </Section>
    );
  }
  return (
    <Section title={`Active failures (${activeFailures.length})`}>
      <div className="active-failure-list">
        {activeFailures.map((failure) => (
          <div className="active-failure" key={failure.id}>
            <span className="active-failure-icon">
              <Icon name="warning" size={14} />
            </span>
            <div>
              <strong>{FAILURE_LABELS[failure.type] ?? failure.type}</strong>
              <span>
                {nodes.find((node) => node.id === failure.nodeId)?.name ?? failure.nodeId} · started{" "}
                {formatSimTime(failure.startAtMs)}
                {failure.durationMs ? ` · ${formatDuration(failure.durationMs)}` : " · until cleared"}
              </span>
            </div>
            <IconButton
              icon="close"
              label="Clear failure"
              disabled={!active}
              onClick={async () => {
                const cleared = await clearFailure(failure.id);
                if (cleared) showToast("Failure cleared", "info");
              }}
            />
          </div>
        ))}
      </div>
    </Section>
  );
}

function ScheduledFailures({ locked }) {
  const scenario = useScenarioStore((state) => state.scenario);
  const addFailure = useScenarioStore((state) => state.addFailure);
  const updateFailure = useScenarioStore((state) => state.updateFailure);
  const removeFailure = useScenarioStore((state) => state.removeFailure);
  const showToast = useUiStore((state) => state.showToast);

  function add() {
    const result = addFailure();
    if (!result.ok) showToast(result.message, "warning");
  }

  return (
    <Section
      title="Scheduled failures"
      action={
        <Button size="sm" variant="ghost" icon="plus" onClick={add} disabled={locked}>
          Add
        </Button>
      }
    >
      <p className="section-copy">Failures start at a fixed simulated time and repeat on every run.</p>
      {scenario.failures.length === 0 ? (
        <p className="empty-inline">No scheduled failures. Add one to reproduce an incident.</p>
      ) : (
        <div className="scheduled-list">
          {scenario.failures.map((failure) => (
            <div className="scheduled-failure" key={failure.id}>
              <div className="scheduled-head">
                <span className="scheduled-badge">
                  <Icon name="clock" size={13} />
                  {formatSimTime(failure.startAtMs)}
                </span>
                <IconButton
                  icon="trash"
                  label="Remove scheduled failure"
                  onClick={() => removeFailure(failure.id)}
                  disabled={locked}
                />
              </div>
              <div className="field-grid">
                <Field label="Component">
                  <Select
                    value={failure.nodeId}
                    disabled={locked}
                    onChange={(nodeId) => updateFailure(failure.id, { nodeId })}
                  >
                    {scenario.topology.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Failure">
                  <Select
                    value={failure.type}
                    disabled={locked}
                    onChange={(type) => {
                      const nextMagnitude =
                        type === "capacity" || type === "queue-saturation"
                          ? 1
                          : type === "latency" || type === "database-slowdown"
                            ? 500
                            : 1;
                      updateFailure(failure.id, { type, magnitude: nextMagnitude });
                    }}
                  >
                    {FAILURE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {FAILURE_LABELS[type]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <FailureMagnitudeField
                  failure={failure}
                  disabled={locked}
                  onUpdate={(patch) => updateFailure(failure.id, patch)}
                />
                <Field label="Start at">
                  <NumberInput
                    value={failure.startAtMs / 1000}
                    min={0}
                    max={3600}
                    step={1}
                    suffix="s"
                    disabled={locked}
                    onChange={(seconds) =>
                      updateFailure(failure.id, { startAtMs: Math.max(0, seconds * 1000) })
                    }
                  />
                </Field>
                <Field label="Duration" hint="0 = until cleared">
                  <NumberInput
                    value={failure.durationMs === null ? 0 : failure.durationMs / 1000}
                    min={0}
                    max={3600}
                    step={1}
                    suffix="s"
                    disabled={locked}
                    onChange={(seconds) =>
                      updateFailure(failure.id, { durationMs: seconds > 0 ? seconds * 1000 : null })
                    }
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function FailuresPanel({ nodeId, locked }) {
  return (
    <div className="stack">
      <RuntimeFailureForm nodeId={nodeId} locked={locked} />
      <ActiveFailures />
      <ScheduledFailures locked={locked} />
    </div>
  );
}

export default function Inspector({ onRun }) {
  const selection = useScenarioStore((state) => state.selection);
  const inspectorTab = useScenarioStore((state) => state.inspectorTab);
  const setInspectorTab = useScenarioStore((state) => state.setInspectorTab);
  const clearSelection = useScenarioStore((state) => state.clearSelection);
  const scenario = useScenarioStore((state) => state.scenario);
  const status = useSimulationStore((state) => state.status);
  const closeInspector = useUiStore((state) => state.closeInspector);
  const locked = simulationIsActive(status);
  const node =
    selection.kind === "node" ? scenario.topology.nodes.find((item) => item.id === selection.id) : null;
  const edge =
    selection.kind === "edge" ? scenario.topology.edges.find((item) => item.id === selection.id) : null;
  const targetNode = node ?? (edge ? scenario.topology.nodes.find((item) => item.id === edge.target) : null);

  const heading = node?.name ?? (edge ? "Dependency" : "Scenario");
  const eyebrow = node ? NODE_KIND_META[node.kind].label : edge ? "Connection" : scenario.scenarioName;

  return (
    <aside className="inspector" aria-label="Inspector">
      <header className="inspector-head">
        <div className="inspector-title">
          <p className="eyebrow">{eyebrow}</p>
          <h2>{heading}</h2>
        </div>
        <div className="inspector-head-actions">
          {selection.kind ? (
            <IconButton icon="close" label="Clear selection" onClick={clearSelection} />
          ) : null}
          <IconButton
            icon="chevronRight"
            label="Close inspector"
            className="inspector-mobile-close"
            onClick={closeInspector}
          />
        </div>
      </header>
      <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={inspectorTab === tab.id}
            className={inspectorTab === tab.id ? "is-active" : ""}
            onClick={() => setInspectorTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="inspector-scroll">
        {inspectorTab === "properties" ? (
          node ? (
            <NodeInspector node={node} locked={locked} />
          ) : edge ? (
            <EdgeInspector edge={edge} locked={locked} />
          ) : (
            <ScenarioOverview onRun={onRun} locked={locked} />
          )
        ) : inspectorTab === "scenario" ? (
          <ScenarioSettings locked={locked} />
        ) : (
          <FailuresPanel nodeId={targetNode?.id} locked={locked} />
        )}
      </div>
      <footer className="inspector-foot">
        <span className={`foot-status ${status}`} />
        <span>{locked ? "Run active — topology locked" : "Model changes apply on the next run"}</span>
      </footer>
    </aside>
  );
}
