import {
  FAILURE_TYPES,
  type BreakerState,
  type ComponentStatus,
  type EdgeMetrics,
  type EngineStatus,
  type FailureSpec,
  type FailureType,
  type NodeMetrics,
  type ScenarioConfig,
  type SimulationEvent,
  type SimulationEventType,
  type TelemetryFrame,
  type TopologyEdge,
  type TopologyNode,
} from "@signalforge/shared";
import { buildGraph, type GraphIndex } from "./graph.js";
import { createRandom, type RandomSource } from "./prng.js";
import { hasErrors, SimulationValidationError, validateScenario } from "./validation.js";
import type { CallError, NodeSummary, SimulationSummary } from "./types.js";

const MAX_CALL_DEPTH = 64;
const MAX_WAIT_MS = 120_000;
const MAX_EVENTS = 2000;
const PARTITION_LATENCY_MS = 2000;
const LATENCY_RESERVOIR_LIMIT = 200_000;

interface CallOutcome {
  ok: boolean;
  latencyMs: number;
  error?: CallError;
}

interface NodeWindow {
  calls: number;
  successes: number;
  errors: number;
  latencies: number[];
}

interface EdgeWindow {
  calls: number;
  errors: number;
  rejected: number;
  retries: number;
}

interface StepContext {
  weight: number;
  successWeight: number;
  failureWeight: number;
  retryCount: number;
  clientLatencies: number[];
  nodeWindows: Map<string, NodeWindow>;
  edgeWindows: Map<string, EdgeWindow>;
}

interface NodeRuntime {
  node: TopologyNode;
  queue: number;
  utilization: number;
  processedRps: number;
  demandRps: number;
  effectiveDemandRps: number;
  serviceRate: number;
  queueWaitMs: number;
  overloadRatio: number;
  rejectRatio: number;
  capacityLoss: number;
  addedLatencyMs: number;
  down: boolean;
  partitioned: boolean;
  status: ComponentStatus;
  directlyFailed: boolean;
  droppedTotal: number;
  saturated: boolean;
  rateLimitSignal: boolean;
}

interface BreakerRuntime {
  state: BreakerState;
  failures: number[];
  openedAtMs: number;
  halfOpenRemaining: number;
}

interface NodeTotals {
  calls: number;
  errors: number;
  latencySum: number;
  latencyCount: number;
  peakQueue: number;
  peakUtilization: number;
}

interface StepRecord {
  simTimeMs: number;
  requests: number;
  successes: number;
  failures: number;
  retryAttempts: number;
  clientLatencies: number[];
  nodes: Map<string, NodeWindow>;
  edges: Map<string, EdgeWindow>;
  queues: Map<string, number>;
  utilization: Map<string, number>;
  statuses: Map<string, ComponentStatus>;
  demands: Map<string, number>;
  processed: Map<string, number>;
}

interface EngineTotals {
  requests: number;
  successes: number;
  failures: number;
  retryAttempts: number;
  latencySum: number;
  latencyCount: number;
  peakQueueDepth: number;
  peakErrorRate: number;
  peakOpenBreakers: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function emptyNodeWindow(): NodeWindow {
  return { calls: 0, successes: 0, errors: 0, latencies: [] };
}

function emptyEdgeWindow(): EdgeWindow {
  return { calls: 0, errors: 0, rejected: 0, retries: 0 };
}

function isRetryable(error: CallError): boolean {
  return error !== "circuit-open" && error !== "bulkhead" && error !== "rate-limited";
}

/**
 * Deterministic, fixed-step simulation engine.
 *
 * Sources emit requests at the configured rate. Requests traverse the dependency
 * DAG in topological order for the fluid queue model, then a bounded set of
 * sampled requests is routed through the graph for outcome and latency statistics.
 * Nothing here depends on React, timers or wall-clock time.
 */
export class SimulationEngine {
  readonly scenario: ScenarioConfig;
  readonly graph: GraphIndex;
  private readonly rng: RandomSource;
  private readonly nodes = new Map<string, NodeRuntime>();
  private readonly breakers = new Map<string, BreakerRuntime>();
  private readonly arrivalCarry = new Map<string, number>();
  private readonly runtimeFailures: FailureSpec[] = [];
  private readonly clearedFailures = new Set<string>();
  private readonly failureApplied = new Set<string>();
  private activeFailures = new Map<string, FailureSpec>();
  private readonly events: SimulationEvent[] = [];
  private readonly window: StepRecord[] = [];
  private readonly lastEdgeError = new Map<string, number>();
  private readonly nodeTotals = new Map<string, NodeTotals>();
  private summaryLatencies: number[] = [];
  private readonly totals: EngineTotals = {
    requests: 0,
    successes: 0,
    failures: 0,
    retryAttempts: 0,
    latencySum: 0,
    latencyCount: 0,
    peakQueueDepth: 0,
    peakErrorRate: 0,
    peakOpenBreakers: 0,
  };

  private status: EngineStatus = "idle";
  private simTimeMs = 0;
  private steps = 0;
  private seq = 0;
  private eventSeq = 0;
  private lastFrame: TelemetryFrame | null = null;
  private spikeActive = false;

  constructor(scenario: ScenarioConfig) {
    const issues = validateScenario(scenario);
    if (hasErrors(issues)) throw new SimulationValidationError(issues);

    this.scenario = structuredClone(scenario);
    this.graph = buildGraph(this.scenario.topology);
    if (this.graph.cycle) throw new SimulationValidationError(issues);
    this.rng = createRandom(this.scenario.simulation.seed);

    for (const node of this.scenario.topology.nodes) {
      this.nodes.set(node.id, {
        node,
        queue: 0,
        utilization: 0,
        processedRps: 0,
        demandRps: 0,
        effectiveDemandRps: 0,
        serviceRate: 0,
        queueWaitMs: 0,
        overloadRatio: 0,
        rejectRatio: 0,
        capacityLoss: 0,
        addedLatencyMs: 0,
        down: false,
        partitioned: false,
        status: "healthy",
        directlyFailed: false,
        droppedTotal: 0,
        saturated: false,
        rateLimitSignal: false,
      });
      this.nodeTotals.set(node.id, {
        calls: 0,
        errors: 0,
        latencySum: 0,
        latencyCount: 0,
        peakQueue: 0,
        peakUtilization: 0,
      });
    }
  }

  getStatus(): EngineStatus {
    return this.status;
  }

  getSimTimeMs(): number {
    return this.simTimeMs;
  }

  getDurationMs(): number {
    return this.scenario.traffic.durationMs;
  }

  getEvents(): SimulationEvent[] {
    return [...this.events];
  }

  getActiveFailures(): FailureSpec[] {
    return [...this.activeFailures.values()];
  }

  getFrame(): TelemetryFrame | null {
    return this.lastFrame;
  }

  start(): void {
    if (this.status !== "idle") return;
    this.status = "running";
    this.pushEvent(
      "simulation-started",
      "info",
      `Simulation started: seed ${this.scenario.simulation.seed}, ${this.scenario.simulation.stepMs}ms steps, ${(this.scenario.traffic.durationMs / 1000).toFixed(0)}s duration`,
    );
    this.applyFailures(0);
  }

  pause(): void {
    if (this.status === "running") this.status = "paused";
  }

  resume(): void {
    if (this.status === "paused") this.status = "running";
  }

  stop(): void {
    if (this.status === "running" || this.status === "paused") this.status = "stopped";
  }

  /** Add a failure at the current simulated time. Returns the created spec. */
  injectFailure(input: {
    nodeId: string;
    type: FailureType;
    magnitude: number;
    durationMs?: number | null;
  }): FailureSpec {
    const target = this.nodes.get(input.nodeId);
    if (!target) throw new Error(`Unknown component: ${input.nodeId}`);
    if (!FAILURE_TYPES.includes(input.type)) throw new Error(`Unknown failure type: ${input.type}`);
    if (!Number.isFinite(input.magnitude) || input.magnitude < 0) {
      throw new Error("Failure magnitude must be a non-negative number");
    }
    const failure: FailureSpec = {
      id: `runtime-${this.simTimeMs}-${this.runtimeFailures.length}-${this.eventSeq}`,
      nodeId: input.nodeId,
      type: input.type,
      magnitude: input.magnitude,
      startAtMs: this.simTimeMs,
      durationMs: input.durationMs ?? null,
    };
    this.runtimeFailures.push(failure);
    this.applyFailures(this.simTimeMs);
    return failure;
  }

  clearFailure(failureId: string): boolean {
    const planned = this.scenario.failures.some((failure) => failure.id === failureId);
    const runtime = this.runtimeFailures.some((failure) => failure.id === failureId);
    if (!planned && !runtime) return false;
    this.clearedFailures.add(failureId);
    const index = this.runtimeFailures.findIndex((failure) => failure.id === failureId);
    if (index >= 0) this.runtimeFailures.splice(index, 1);
    this.applyFailures(this.simTimeMs);
    return true;
  }

  /** Advance exactly one fixed step. */
  step(): TelemetryFrame {
    if (this.status === "idle") this.start();
    if (this.status !== "running") return this.lastFrame ?? this.emptyFrame();

    const startedAt = this.simTimeMs;
    const dtMs = clamp(this.scenario.simulation.stepMs, 10, 2000);
    const dtS = dtMs / 1000;

    this.applyFailures(startedAt);
    const factor = this.trafficFactor(startedAt);
    this.updateSpikeSignal(startedAt);
    this.updateInfrastructure(dtS, factor);
    const context = this.createContext();
    this.routeRequests(factor, dtS, context);

    this.simTimeMs = startedAt + dtMs;
    this.steps += 1;
    this.seq += 1;
    // Apply boundary changes so the frame at this timestamp reflects failures that
    // start or end exactly now, before the next step processes traffic.
    this.applyFailures(this.simTimeMs);
    this.refreshStatuses();
    this.commitTotals(context);
    this.window.push(this.buildStepRecord(context));
    const windowSteps = Math.max(1, Math.ceil((this.scenario.simulation.metricsWindowMs ?? 1000) / dtMs));
    while (this.window.length > windowSteps) this.window.shift();

    this.lastFrame = this.buildFrame();
    for (const [edgeId, metrics] of Object.entries(this.lastFrame.edges)) {
      this.lastEdgeError.set(edgeId, metrics.errorRate);
    }

    if (this.simTimeMs >= this.scenario.traffic.durationMs) {
      this.status = "completed";
      this.pushEvent(
        "simulation-completed",
        "info",
        `Simulation finished at ${(this.simTimeMs / 1000).toFixed(1)}s simulated time after ${this.steps} steps`,
      );
    }

    return this.lastFrame;
  }

  /** Advance until the scenario completes or a step limit is reached. */
  runToEnd(maxSteps = 1_000_000): void {
    this.start();
    let guard = 0;
    while (this.status === "running" && guard < maxSteps) {
      this.step();
      guard += 1;
    }
  }

  getSummary(): SimulationSummary {
    const avgLatency = this.totals.latencyCount > 0 ? this.totals.latencySum / this.totals.latencyCount : 0;
    const nodes: NodeSummary[] = this.scenario.topology.nodes.map((node) => {
      const totals = this.nodeTotals.get(node.id);
      const runtime = this.nodes.get(node.id);
      if (!totals || !runtime) {
        return {
          nodeId: node.id,
          name: node.name,
          kind: node.kind,
          calls: 0,
          errors: 0,
          errorRate: 0,
          avgLatencyMs: 0,
          availability: 1,
          peakQueueDepth: 0,
          peakUtilization: 0,
          status: "healthy",
        };
      }
      return {
        nodeId: node.id,
        name: node.name,
        kind: node.kind,
        calls: totals.calls,
        errors: totals.errors,
        errorRate: totals.calls > 0 ? totals.errors / totals.calls : 0,
        avgLatencyMs: totals.latencyCount > 0 ? totals.latencySum / totals.latencyCount : 0,
        availability: totals.calls > 0 ? 1 - totals.errors / totals.calls : 1,
        peakQueueDepth: totals.peakQueue,
        peakUtilization: totals.peakUtilization,
        status: runtime.status,
      };
    });

    return {
      status: this.status,
      seed: this.scenario.simulation.seed,
      stepMs: this.scenario.simulation.stepMs,
      durationMs: this.scenario.traffic.durationMs,
      simTimeMs: this.simTimeMs,
      steps: this.steps,
      totalRequests: this.totals.requests,
      totalSuccesses: this.totals.successes,
      totalFailures: this.totals.failures,
      errorRate: this.totals.requests > 0 ? this.totals.failures / this.totals.requests : 0,
      availability: this.totals.requests > 0 ? this.totals.successes / this.totals.requests : 1,
      avgLatencyMs: avgLatency,
      p95LatencyMs: percentile(this.summaryLatencies, 95),
      peakQueueDepth: this.totals.peakQueueDepth,
      peakErrorRate: this.totals.peakErrorRate,
      peakOpenBreakers: this.totals.peakOpenBreakers,
      retryAttempts: this.totals.retryAttempts,
      activeFailures: [...this.activeFailures.values()],
      nodes,
      eventCount: this.events.length,
    };
  }

  private createContext(): StepContext {
    return {
      weight: 1,
      successWeight: 0,
      failureWeight: 0,
      retryCount: 0,
      clientLatencies: [],
      nodeWindows: new Map(),
      edgeWindows: new Map(),
    };
  }

  private getNodeWindow(context: StepContext, nodeId: string): NodeWindow {
    let win = context.nodeWindows.get(nodeId);
    if (!win) {
      win = emptyNodeWindow();
      context.nodeWindows.set(nodeId, win);
    }
    return win;
  }

  private getEdgeWindow(context: StepContext, edgeId: string): EdgeWindow {
    let win = context.edgeWindows.get(edgeId);
    if (!win) {
      win = emptyEdgeWindow();
      context.edgeWindows.set(edgeId, win);
    }
    return win;
  }

  private trafficFactor(t: number): number {
    const traffic = this.scenario.traffic;
    if (traffic.profile === "ramp") {
      const rampUp = Math.max(100, traffic.rampUpMs ?? Math.min(10_000, traffic.durationMs));
      return clamp(t / rampUp, 0, 1);
    }
    if (traffic.profile === "spike") {
      const start = traffic.spikeStartMs ?? Math.max(1000, Math.floor(traffic.durationMs / 2));
      const duration = traffic.spikeDurationMs ?? Math.min(10_000, traffic.durationMs / 3);
      const multiplier = traffic.spikeMultiplier ?? 3;
      if (t >= start && t < start + duration) return multiplier;
    }
    return 1;
  }

  private updateSpikeSignal(t: number): void {
    if (this.scenario.traffic.profile !== "spike") return;
    const start =
      this.scenario.traffic.spikeStartMs ?? Math.max(1000, Math.floor(this.scenario.traffic.durationMs / 2));
    const duration =
      this.scenario.traffic.spikeDurationMs ?? Math.min(10_000, this.scenario.traffic.durationMs / 3);
    const active = t >= start && t < start + duration;
    if (active && !this.spikeActive) {
      this.pushEvent(
        "traffic-spike",
        "warning",
        `Traffic spike active: ${(this.scenario.traffic.spikeMultiplier ?? 3).toFixed(1)}x baseline load`,
      );
    }
    this.spikeActive = active;
  }

  private applyFailures(t: number): void {
    const previous = this.activeFailures;
    const current = new Map<string, FailureSpec>();
    const all = [...this.scenario.failures, ...this.runtimeFailures];
    for (const failure of all) {
      if (this.clearedFailures.has(failure.id)) continue;
      const endsAt = failure.startAtMs + (failure.durationMs ?? Number.POSITIVE_INFINITY);
      if (t >= failure.startAtMs && t < endsAt) current.set(failure.id, failure);
    }

    for (const runtime of this.nodes.values()) {
      runtime.down = false;
      runtime.partitioned = false;
      runtime.capacityLoss = 0;
      runtime.addedLatencyMs = 0;
      runtime.directlyFailed = false;
    }

    for (const failure of current.values()) {
      const runtime = this.nodes.get(failure.nodeId);
      if (!runtime) continue;
      runtime.directlyFailed = true;
      switch (failure.type) {
        case "unavailable":
        case "external-failure":
          runtime.down = true;
          break;
        case "latency":
        case "database-slowdown":
          runtime.addedLatencyMs += failure.magnitude;
          break;
        case "capacity":
          runtime.capacityLoss = Math.max(runtime.capacityLoss, clamp(failure.magnitude, 0, 1));
          break;
        case "partition":
          runtime.partitioned = true;
          break;
        case "queue-saturation":
          if (!this.failureApplied.has(failure.id)) {
            this.failureApplied.add(failure.id);
            runtime.queue = Math.max(runtime.queue, clamp(failure.magnitude, 0, 1) * runtime.node.maxQueue);
          }
          break;
      }
    }

    for (const runtime of this.nodes.values()) {
      if (runtime.down) runtime.queue = 0;
    }

    for (const [id, failure] of current) {
      if (!previous.has(id)) {
        const component = this.nodes.get(failure.nodeId)?.node.name ?? failure.nodeId;
        const detail = this.describeFailure(failure);
        this.pushEvent(
          "failure-injected",
          failure.type === "unavailable" || failure.type === "external-failure" ? "critical" : "warning",
          `${component}: ${detail}`,
          failure.nodeId,
        );
      }
    }
    for (const [id, failure] of previous) {
      if (!current.has(id)) {
        const component = this.nodes.get(failure.nodeId)?.node.name ?? failure.nodeId;
        this.pushEvent(
          "failure-cleared",
          "info",
          `${component} recovered from ${failure.type.replace(/-/g, " ")}`,
          failure.nodeId,
        );
      }
    }

    this.activeFailures = current;
  }

  private describeFailure(failure: FailureSpec): string {
    switch (failure.type) {
      case "unavailable":
        return "unavailable";
      case "external-failure":
        return "external dependency failed";
      case "latency":
        return `+${failure.magnitude.toFixed(0)}ms injected latency`;
      case "database-slowdown":
        return `database slowdown (+${failure.magnitude.toFixed(0)}ms)`;
      case "capacity":
        return `${(failure.magnitude * 100).toFixed(0)}% capacity removed`;
      case "partition":
        return "network partition";
      case "queue-saturation":
        return `queue filled to ${(failure.magnitude * 100).toFixed(0)}%`;
      default:
        return "failure injected";
    }
  }

  private updateInfrastructure(dtS: number, factor: number): void {
    for (const runtime of this.nodes.values()) {
      runtime.demandRps = 0;
      runtime.effectiveDemandRps = 0;
    }
    for (const source of this.scenario.traffic.sources) {
      const runtime = this.nodes.get(source.nodeId);
      if (runtime) runtime.demandRps += source.rps * factor;
    }

    for (const nodeId of this.graph.order) {
      const runtime = this.nodes.get(nodeId);
      if (!runtime) continue;
      const node = runtime.node;
      const incoming = runtime.demandRps;
      const rateLimit = node.resilience.rateLimit;
      let effective = incoming;
      if (rateLimit.enabled) effective = Math.min(incoming, rateLimit.maxRps);
      runtime.effectiveDemandRps = effective;
      runtime.rejectRatio = incoming > 0 ? clamp(1 - effective / incoming, 0, 1) : 0;

      const baseCapacity = node.capacity * node.instances;
      const serviceRate = runtime.down ? 0 : Math.max(0, baseCapacity * (1 - runtime.capacityLoss));
      runtime.serviceRate = serviceRate;

      if (runtime.down) {
        runtime.queue = 0;
        runtime.processedRps = 0;
        runtime.utilization = 0;
        runtime.queueWaitMs = 0;
        runtime.overloadRatio = 0;
        runtime.status = "failed";
        continue;
      }

      const inFlow = effective * dtS;
      const available = runtime.queue + inFlow;
      let overflow = 0;
      let served = 0;
      if (serviceRate > 0) {
        overflow = Math.max(0, available - node.maxQueue);
        served = Math.min(available - overflow, serviceRate * dtS);
        runtime.queue = Math.max(0, available - overflow - served);
      } else {
        overflow = Math.max(0, available - node.maxQueue);
        runtime.queue = available - overflow;
      }
      runtime.droppedTotal += overflow;
      runtime.processedRps = dtS > 0 ? served / dtS : 0;
      runtime.overloadRatio = inFlow > 0 ? clamp(overflow / inFlow, 0, 1) : 0;
      runtime.utilization = serviceRate > 0 ? clamp(effective / serviceRate, 0, 1) : effective > 0 ? 1 : 0;
      runtime.queueWaitMs = serviceRate > 0 ? Math.min(MAX_WAIT_MS, (runtime.queue / serviceRate) * 1000) : 0;
      runtime.status = this.componentStatus(runtime);
      this.updateSaturationSignals(runtime);

      if (runtime.down || runtime.partitioned || serviceRate <= 0) continue;
      const cache = node.resilience.cache;
      const missFactor = cache.enabled ? 1 - clamp(cache.hitRate, 0, 1) : 1;
      const outgoing = effective * missFactor;
      const edges = this.graph.outgoing.get(nodeId) ?? [];
      const share = node.kind === "loadbalancer" && edges.length > 0 ? 1 / edges.length : 1;
      for (const edge of edges) {
        const target = this.nodes.get(edge.target);
        if (!target) continue;
        target.demandRps += outgoing * edge.callsPerRequest * share * this.retryMultiplier(edge);
      }
    }
  }

  private refreshStatuses(): void {
    for (const runtime of this.nodes.values()) {
      if (!runtime.down) {
        runtime.serviceRate = Math.max(
          0,
          runtime.node.capacity * runtime.node.instances * (1 - runtime.capacityLoss),
        );
      }
      runtime.status = this.componentStatus(runtime);
    }
  }

  private componentStatus(runtime: NodeRuntime): ComponentStatus {
    if (runtime.down || runtime.partitioned) return "failed";
    if (runtime.serviceRate <= 0) return "failed";
    if (runtime.overloadRatio > 0.01) return "failed";
    if (runtime.queue >= runtime.node.maxQueue * 0.95) return "failed";
    if (
      runtime.utilization >= 0.75 ||
      runtime.queue >= runtime.node.maxQueue * 0.5 ||
      runtime.addedLatencyMs > 0 ||
      runtime.capacityLoss > 0
    ) {
      return "degraded";
    }
    return "healthy";
  }

  private updateSaturationSignals(runtime: NodeRuntime): void {
    const queueRatio = runtime.node.maxQueue > 0 ? runtime.queue / runtime.node.maxQueue : 0;
    const congested = !runtime.down && (queueRatio >= 0.85 || runtime.overloadRatio > 0.01);
    if (congested && !runtime.saturated) {
      runtime.saturated = true;
      this.pushEvent(
        "node-saturated",
        runtime.overloadRatio > 0 ? "critical" : "warning",
        runtime.overloadRatio > 0
          ? `${runtime.node.name}: queue full, ${(runtime.overloadRatio * 100).toFixed(0)}% of arrivals dropped`
          : `${runtime.node.name}: queue at ${(queueRatio * 100).toFixed(0)}% (${runtime.queue.toFixed(0)} requests)`,
        runtime.node.id,
      );
    } else if (!congested && runtime.saturated && queueRatio < 0.4) {
      runtime.saturated = false;
      this.pushEvent(
        "node-recovered",
        "info",
        `${runtime.node.name}: queue drained to ${(queueRatio * 100).toFixed(0)}%`,
        runtime.node.id,
      );
    }

    const limited = runtime.rejectRatio > 0.1;
    if (limited && !runtime.rateLimitSignal) {
      runtime.rateLimitSignal = true;
      this.pushEvent(
        "rate-limited",
        "warning",
        `${runtime.node.name}: rate limiter rejecting ${(runtime.rejectRatio * 100).toFixed(0)}% of arrivals`,
        runtime.node.id,
      );
    } else if (!limited) {
      runtime.rateLimitSignal = false;
    }
  }

  private retryMultiplier(edge: TopologyEdge): number {
    const caller = this.nodes.get(edge.source)?.node;
    if (!caller) return 1;
    const retry = caller.resilience.retries;
    if (!retry.enabled || retry.maxAttempts <= 1) return 1;
    const observed = clamp(this.lastEdgeError.get(edge.id) ?? 0, 0, 0.95);
    if (observed <= 0) return 1;
    const attempts = (1 - Math.pow(observed, retry.maxAttempts)) / (1 - observed);
    return Math.min(retry.maxAttempts, attempts);
  }

  private routeRequests(factor: number, dtS: number, context: StepContext): void {
    const arrivals: Array<{ nodeId: string; count: number }> = [];
    let total = 0;
    for (const source of this.scenario.traffic.sources) {
      if (!this.nodes.has(source.nodeId)) continue;
      const raw = source.rps * factor * dtS + (this.arrivalCarry.get(source.nodeId) ?? 0);
      const count = Math.floor(raw);
      this.arrivalCarry.set(source.nodeId, raw - count);
      if (count > 0) {
        arrivals.push({ nodeId: source.nodeId, count });
        total += count;
      }
    }
    if (total === 0) return;

    const budget = Math.min(this.scenario.simulation.sampleBudgetPerStep ?? 1500, total);
    context.weight = total / budget;
    const allocations = arrivals.map((arrival) => {
      const exact = (arrival.count / total) * budget;
      return { nodeId: arrival.nodeId, count: Math.floor(exact), fraction: exact - Math.floor(exact) };
    });
    let allocated = allocations.reduce((sum, entry) => sum + entry.count, 0);
    const byFraction = [...allocations].sort((a, b) => b.fraction - a.fraction);
    for (const entry of byFraction) {
      if (allocated >= budget) break;
      entry.count += 1;
      allocated += 1;
    }

    for (const entry of allocations) {
      for (let i = 0; i < entry.count; i++) {
        const outcome = this.invokeNode(entry.nodeId, 0, null, context);
        const latency = clamp(outcome.latencyMs, 0, MAX_WAIT_MS);
        context.clientLatencies.push(latency);
        if (outcome.ok) context.successWeight += context.weight;
        else context.failureWeight += context.weight;
      }
    }
  }

  private invokeNode(
    nodeId: string,
    depth: number,
    _viaEdge: TopologyEdge | null,
    context: StepContext,
  ): CallOutcome {
    const runtime = this.nodes.get(nodeId);
    if (!runtime) return { ok: false, latencyMs: 1, error: "unavailable" };
    const window = this.getNodeWindow(context, nodeId);
    const node = runtime.node;

    if (depth > MAX_CALL_DEPTH) {
      window.calls += context.weight;
      window.errors += context.weight;
      window.latencies.push(1);
      return { ok: false, latencyMs: 1, error: "depth-limit" };
    }

    window.calls += context.weight;

    if (runtime.down) {
      window.errors += context.weight;
      window.latencies.push(1);
      return { ok: false, latencyMs: 1, error: "unavailable" };
    }

    if (runtime.serviceRate <= 0) {
      window.errors += context.weight;
      window.latencies.push(1);
      return { ok: false, latencyMs: 1, error: "overloaded" };
    }

    if (runtime.overloadRatio > 0 && this.rng.chance(runtime.overloadRatio)) {
      window.errors += context.weight;
      window.latencies.push(1);
      return { ok: false, latencyMs: 1, error: "overloaded" };
    }

    if (
      node.resilience.rateLimit.enabled &&
      runtime.rejectRatio > 0 &&
      this.rng.chance(runtime.rejectRatio)
    ) {
      window.errors += context.weight;
      window.latencies.push(1);
      return { ok: false, latencyMs: 1, error: "rate-limited" };
    }

    const jitter = this.rng.range(0.85, 1.15);
    const localLatency = (node.latencyMs + runtime.addedLatencyMs) * jitter + runtime.queueWaitMs;

    if (node.failureProbability > 0 && this.rng.chance(node.failureProbability)) {
      window.errors += context.weight;
      window.latencies.push(localLatency);
      return { ok: false, latencyMs: localLatency, error: "intrinsic" };
    }

    const cache = node.resilience.cache;
    if (cache.enabled && this.rng.chance(clamp(cache.hitRate, 0, 1))) {
      window.successes += context.weight;
      window.latencies.push(localLatency);
      return { ok: true, latencyMs: localLatency };
    }

    let latency = localLatency;
    const edges = this.graph.outgoing.get(nodeId) ?? [];
    if (edges.length > 0) {
      if (node.kind === "loadbalancer") {
        const edge = edges[this.rng.int(edges.length)];
        if (edge) {
          const outcome = this.callDependency(edge, depth + 1, context);
          latency += outcome.latencyMs;
          if (!outcome.ok) {
            window.errors += context.weight;
            window.latencies.push(latency);
            return { ok: false, latencyMs: latency, error: outcome.error };
          }
        }
      } else {
        for (const edge of edges) {
          const calls = this.sampleCallCount(edge.callsPerRequest);
          for (let call = 0; call < calls; call++) {
            const outcome = this.callDependency(edge, depth + 1, context);
            latency += outcome.latencyMs;
            if (!outcome.ok) {
              window.errors += context.weight;
              window.latencies.push(latency);
              return { ok: false, latencyMs: latency, error: outcome.error };
            }
          }
        }
      }
    }

    window.successes += context.weight;
    window.latencies.push(latency);
    return { ok: true, latencyMs: latency };
  }

  private sampleCallCount(callsPerRequest: number): number {
    const base = Math.floor(callsPerRequest);
    const fraction = callsPerRequest - base;
    if (fraction > 0 && this.rng.chance(fraction)) return base + 1;
    return Math.max(1, base);
  }

  private callDependency(edge: TopologyEdge, depth: number, context: StepContext): CallOutcome {
    const callerRuntime = this.nodes.get(edge.source);
    const targetRuntime = this.nodes.get(edge.target);
    if (!callerRuntime || !targetRuntime) return { ok: false, latencyMs: 1, error: "unavailable" };

    const callerNode = callerRuntime.node;
    const edgeWindow = this.getEdgeWindow(context, edge.id);
    const retry = callerNode.resilience.retries;
    const maxAttempts = retry.enabled ? clamp(Math.round(retry.maxAttempts), 1, 10) : 1;
    const breakerConfig = callerNode.resilience.circuitBreaker;
    const bulkhead = callerNode.resilience.bulkhead;
    const timeout = callerNode.resilience.timeout;
    let latency = 0;
    let lastError: CallError = "unavailable";

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        latency += retry.backoffMs;
        context.retryCount += 1;
        edgeWindow.retries += 1;
      }

      if (breakerConfig.enabled && this.breakerGate(edge, breakerConfig) === "reject") {
        edgeWindow.rejected += context.weight;
        return { ok: false, latencyMs: latency + 1, error: "circuit-open" };
      }

      if (bulkhead.enabled && targetRuntime.queue > bulkhead.maxConcurrent) {
        edgeWindow.rejected += context.weight;
        return { ok: false, latencyMs: latency + 1, error: "bulkhead" };
      }

      if (callerRuntime.partitioned || targetRuntime.partitioned) {
        const partitionLatency = edge.latencyMs + PARTITION_LATENCY_MS;
        latency += partitionLatency;
        edgeWindow.calls += context.weight;
        edgeWindow.errors += context.weight;
        this.recordBreakerFailure(edge, breakerConfig);
        lastError = "partition";
        if (!isRetryable(lastError) || attempt === maxAttempts) break;
        continue;
      }

      if (edge.errorRate > 0 && this.rng.chance(edge.errorRate)) {
        latency += edge.latencyMs;
        edgeWindow.calls += context.weight;
        edgeWindow.errors += context.weight;
        this.recordBreakerFailure(edge, breakerConfig);
        lastError = "link";
        if (!isRetryable(lastError) || attempt === maxAttempts) break;
        continue;
      }

      edgeWindow.calls += context.weight;
      const outcome = this.invokeNode(edge.target, depth, edge, context);
      let measured = edge.latencyMs + outcome.latencyMs;
      let result = outcome;
      if (timeout.enabled && measured > timeout.timeoutMs) {
        result = { ok: false, latencyMs: timeout.timeoutMs, error: "timeout" };
        measured = timeout.timeoutMs;
      }
      latency += measured;

      if (!result.ok) {
        edgeWindow.errors += context.weight;
        this.recordBreakerFailure(edge, breakerConfig);
        lastError = result.error ?? "unavailable";
        if (!isRetryable(lastError) || attempt === maxAttempts) break;
        continue;
      }

      this.recordBreakerSuccess(edge, breakerConfig);
      return { ok: true, latencyMs: latency };
    }

    return { ok: false, latencyMs: latency, error: lastError };
  }

  private breaker(edgeId: string): BreakerRuntime {
    let breaker = this.breakers.get(edgeId);
    if (!breaker) {
      breaker = { state: "closed", failures: [], openedAtMs: 0, halfOpenRemaining: 0 };
      this.breakers.set(edgeId, breaker);
    }
    return breaker;
  }

  private breakerGate(
    edge: TopologyEdge,
    config: { openMs: number; halfOpenMaxCalls: number },
  ): "allow" | "reject" {
    const breaker = this.breaker(edge.id);
    if (breaker.state === "open") {
      if (this.simTimeMs - breaker.openedAtMs >= config.openMs) {
        breaker.state = "half-open";
        breaker.halfOpenRemaining = Math.max(1, Math.round(config.halfOpenMaxCalls));
      } else {
        return "reject";
      }
    }
    if (breaker.state === "half-open") {
      if (breaker.halfOpenRemaining <= 0) return "reject";
      breaker.halfOpenRemaining -= 1;
    }
    return "allow";
  }

  private recordBreakerFailure(
    edge: TopologyEdge,
    config: {
      enabled: boolean;
      failureThreshold: number;
      windowMs: number;
      openMs: number;
      halfOpenMaxCalls: number;
    },
  ): void {
    if (!config.enabled) return;
    const breaker = this.breaker(edge.id);
    if (breaker.state === "half-open") {
      this.openBreaker(edge, breaker);
      return;
    }
    breaker.failures = breaker.failures.filter((time) => this.simTimeMs - time <= config.windowMs);
    breaker.failures.push(this.simTimeMs);
    if (breaker.state === "closed" && breaker.failures.length >= config.failureThreshold) {
      this.openBreaker(edge, breaker);
    }
  }

  private openBreaker(edge: TopologyEdge, breaker: BreakerRuntime): void {
    if (breaker.state === "open") return;
    breaker.state = "open";
    breaker.openedAtMs = this.simTimeMs;
    breaker.halfOpenRemaining = 0;
    const caller = this.nodes.get(edge.source)?.node.name ?? edge.source;
    const target = this.nodes.get(edge.target)?.node.name ?? edge.target;
    this.pushEvent(
      "circuit-open",
      "critical",
      `Circuit breaker opened on ${caller} → ${target} after ${breaker.failures.length} failures`,
      edge.source,
      edge.id,
    );
  }

  private recordBreakerSuccess(edge: TopologyEdge, config: { enabled: boolean }): void {
    if (!config.enabled) return;
    const breaker = this.breaker(edge.id);
    if (breaker.state === "half-open") {
      breaker.state = "closed";
      breaker.failures = [];
      const caller = this.nodes.get(edge.source)?.node.name ?? edge.source;
      const target = this.nodes.get(edge.target)?.node.name ?? edge.target;
      this.pushEvent(
        "circuit-closed",
        "info",
        `Circuit breaker closed on ${caller} → ${target} after a successful probe`,
        edge.source,
        edge.id,
      );
    } else if (breaker.state === "closed") {
      breaker.failures = [];
    }
  }

  private commitTotals(context: StepContext): void {
    const failures = context.failureWeight;
    const successes = context.successWeight;
    const requests = failures + successes;
    this.totals.requests += requests;
    this.totals.successes += successes;
    this.totals.failures += failures;
    this.totals.retryAttempts += context.retryCount * context.weight;

    for (const latency of context.clientLatencies) {
      this.totals.latencySum += latency;
      this.totals.latencyCount += 1;
      this.summaryLatencies.push(latency);
    }
    if (this.summaryLatencies.length > LATENCY_RESERVOIR_LIMIT) {
      this.summaryLatencies = this.summaryLatencies.filter((_, index) => index % 2 === 0);
    }

    for (const [nodeId, window] of context.nodeWindows) {
      const nodeTotals = this.nodeTotals.get(nodeId);
      if (!nodeTotals) continue;
      nodeTotals.calls += window.calls;
      nodeTotals.errors += window.errors;
      for (const latency of window.latencies) {
        nodeTotals.latencySum += latency;
        nodeTotals.latencyCount += 1;
      }
      const runtime = this.nodes.get(nodeId);
      if (runtime) {
        nodeTotals.peakQueue = Math.max(nodeTotals.peakQueue, runtime.queue);
        nodeTotals.peakUtilization = Math.max(nodeTotals.peakUtilization, runtime.utilization);
      }
    }

    let queueDepth = 0;
    for (const runtime of this.nodes.values()) queueDepth += runtime.queue;
    this.totals.peakQueueDepth = Math.max(this.totals.peakQueueDepth, queueDepth);
    const errorRate = requests > 0 ? failures / requests : 0;
    this.totals.peakErrorRate = Math.max(this.totals.peakErrorRate, errorRate);
  }

  private buildStepRecord(context: StepContext): StepRecord {
    const queues = new Map<string, number>();
    const utilization = new Map<string, number>();
    const statuses = new Map<string, ComponentStatus>();
    const demands = new Map<string, number>();
    const processed = new Map<string, number>();
    for (const [nodeId, runtime] of this.nodes) {
      queues.set(nodeId, runtime.queue);
      utilization.set(nodeId, runtime.utilization);
      statuses.set(nodeId, runtime.status);
      demands.set(nodeId, runtime.effectiveDemandRps);
      processed.set(nodeId, runtime.processedRps);
    }
    return {
      simTimeMs: this.simTimeMs,
      requests: context.successWeight + context.failureWeight,
      successes: context.successWeight,
      failures: context.failureWeight,
      retryAttempts: context.retryCount * context.weight,
      clientLatencies: context.clientLatencies,
      nodes: context.nodeWindows,
      edges: context.edgeWindows,
      queues,
      utilization,
      statuses,
      demands,
      processed,
    };
  }

  private buildFrame(): TelemetryFrame {
    const records = this.window;
    const windowMs = Math.max(1, records.length * this.scenario.simulation.stepMs);
    const windowSeconds = windowMs / 1000;

    let requests = 0;
    let successes = 0;
    let failures = 0;
    let retryAttempts = 0;
    const latencies: number[] = [];
    const nodeAggregates = new Map<string, NodeWindow>();
    const edgeAggregates = new Map<string, EdgeWindow>();

    for (const record of records) {
      requests += record.requests;
      successes += record.successes;
      failures += record.failures;
      retryAttempts += record.retryAttempts;
      for (const latency of record.clientLatencies) latencies.push(latency);
      for (const [nodeId, window] of record.nodes) {
        const aggregate = nodeAggregates.get(nodeId) ?? emptyNodeWindow();
        aggregate.calls += window.calls;
        aggregate.successes += window.successes;
        aggregate.errors += window.errors;
        for (const latency of window.latencies) aggregate.latencies.push(latency);
        nodeAggregates.set(nodeId, aggregate);
      }
      for (const [edgeId, window] of record.edges) {
        const aggregate = edgeAggregates.get(edgeId) ?? emptyEdgeWindow();
        aggregate.calls += window.calls;
        aggregate.errors += window.errors;
        aggregate.rejected += window.rejected;
        aggregate.retries += window.retries;
        edgeAggregates.set(edgeId, aggregate);
      }
    }

    const nodes: Record<string, NodeMetrics> = {};
    let queueDepth = 0;
    let utilizationSum = 0;
    let utilizationCount = 0;
    let openBreakers = 0;

    for (const node of this.scenario.topology.nodes) {
      const runtime = this.nodes.get(node.id);
      const aggregate = nodeAggregates.get(node.id) ?? emptyNodeWindow();
      const callsPerSec = aggregate.calls / windowSeconds;
      const errorRate = aggregate.calls > 0 ? aggregate.errors / aggregate.calls : 0;
      let nodeOpenBreakers = 0;
      for (const edge of this.graph.outgoing.get(node.id) ?? []) {
        const breaker = this.breakers.get(edge.id);
        if (breaker && breaker.state !== "closed") nodeOpenBreakers += 1;
      }
      openBreakers += nodeOpenBreakers;
      if (runtime) {
        queueDepth += runtime.queue;
        if (runtime.effectiveDemandRps > 0) {
          utilizationSum += runtime.utilization;
          utilizationCount += 1;
        }
      }
      nodes[node.id] = {
        nodeId: node.id,
        callsPerSec,
        successPerSec: aggregate.successes / windowSeconds,
        errorPerSec: aggregate.errors / windowSeconds,
        errorRate,
        utilization: runtime?.utilization ?? 0,
        queueDepth: runtime?.queue ?? 0,
        latencyAvgMs: aggregate.latencies.length > 0 ? average(aggregate.latencies) : 0,
        latencyP95Ms: percentile(aggregate.latencies, 95),
        availability: 1 - errorRate,
        status: runtime?.status ?? "healthy",
        openBreakers: nodeOpenBreakers,
        directlyFailed: runtime?.directlyFailed ?? false,
        processedRps: runtime?.processedRps ?? 0,
        droppedTotal: runtime?.droppedTotal ?? 0,
      };
    }

    const edges: Record<string, EdgeMetrics> = {};
    for (const edge of this.scenario.topology.edges) {
      const aggregate = edgeAggregates.get(edge.id) ?? emptyEdgeWindow();
      const breaker = this.breakers.get(edge.id);
      edges[edge.id] = {
        edgeId: edge.id,
        callsPerSec: aggregate.calls / windowSeconds,
        errorRate: aggregate.calls > 0 ? aggregate.errors / aggregate.calls : 0,
        breakerState: breaker?.state ?? "closed",
        rejectedPerSec: aggregate.rejected / windowSeconds,
      };
    }

    const errorRate = requests > 0 ? failures / requests : 0;
    const activeFailures = this.activeFailures.size;
    const retryAttemptsPerSec = retryAttempts / windowSeconds;

    return {
      seq: this.seq,
      simTimeMs: this.simTimeMs,
      system: {
        requestsPerSec: requests / windowSeconds,
        successPerSec: successes / windowSeconds,
        failurePerSec: failures / windowSeconds,
        errorRate,
        latencyAvgMs: latencies.length > 0 ? average(latencies) : 0,
        latencyP95Ms: percentile(latencies, 95),
        queueDepth,
        utilizationAvg: utilizationCount > 0 ? utilizationSum / utilizationCount : 0,
        availability: 1 - errorRate,
        activeFailures,
        openBreakers,
        retryAttemptsPerSec,
        totalRequests: this.totals.requests,
        totalFailures: this.totals.failures,
      },
      nodes,
      edges,
    };
  }

  private emptyFrame(): TelemetryFrame {
    const nodes: Record<string, NodeMetrics> = {};
    for (const node of this.scenario.topology.nodes) {
      nodes[node.id] = {
        nodeId: node.id,
        callsPerSec: 0,
        successPerSec: 0,
        errorPerSec: 0,
        errorRate: 0,
        utilization: 0,
        queueDepth: 0,
        latencyAvgMs: 0,
        latencyP95Ms: 0,
        availability: 1,
        status: "healthy",
        openBreakers: 0,
        directlyFailed: false,
        processedRps: 0,
        droppedTotal: 0,
      };
    }
    const edges: Record<string, EdgeMetrics> = {};
    for (const edge of this.scenario.topology.edges) {
      edges[edge.id] = {
        edgeId: edge.id,
        callsPerSec: 0,
        errorRate: 0,
        breakerState: "closed",
        rejectedPerSec: 0,
      };
    }
    return {
      seq: this.seq,
      simTimeMs: this.simTimeMs,
      system: {
        requestsPerSec: 0,
        successPerSec: 0,
        failurePerSec: 0,
        errorRate: 0,
        latencyAvgMs: 0,
        latencyP95Ms: 0,
        queueDepth: 0,
        utilizationAvg: 0,
        availability: 1,
        activeFailures: 0,
        openBreakers: 0,
        retryAttemptsPerSec: 0,
        totalRequests: 0,
        totalFailures: 0,
      },
      nodes,
      edges,
    };
  }

  private pushEvent(
    type: SimulationEventType,
    severity: SimulationEvent["severity"],
    message: string,
    nodeId?: string,
    edgeId?: string,
  ): void {
    this.eventSeq += 1;
    this.events.push({
      id: `event-${this.eventSeq}`,
      simTimeMs: this.simTimeMs,
      type,
      severity,
      message,
      ...(nodeId ? { nodeId } : {}),
      ...(edgeId ? { edgeId } : {}),
    });
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    let open = 0;
    for (const breaker of this.breakers.values()) {
      if (breaker.state !== "closed") open += 1;
    }
    this.totals.peakOpenBreakers = Math.max(this.totals.peakOpenBreakers, open);
  }
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}
