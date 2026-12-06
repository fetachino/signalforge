/** Shared contracts used by the simulation engine, API, WebSocket layer and web app. */

export const NODE_KINDS = [
  "gateway",
  "service",
  "database",
  "cache",
  "queue",
  "external",
  "loadbalancer",
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const FAILURE_TYPES = [
  "unavailable",
  "latency",
  "capacity",
  "partition",
  "database-slowdown",
  "queue-saturation",
  "external-failure",
] as const;
export type FailureType = (typeof FAILURE_TYPES)[number];

export const TRAFFIC_PROFILES = ["steady", "ramp", "spike"] as const;
export type TrafficProfile = (typeof TRAFFIC_PROFILES)[number];

export const BREAKER_STATES = ["closed", "open", "half-open"] as const;
export type BreakerState = (typeof BREAKER_STATES)[number];

export type ComponentStatus = "healthy" | "degraded" | "failed";
export type EngineStatus = "idle" | "running" | "paused" | "stopped" | "completed";
export type RunStatus = "running" | "paused" | "stopped" | "completed" | "failed";

export interface RetryPolicy {
  enabled: boolean;
  /** Total attempts per dependency call, including the first one. */
  maxAttempts: number;
  /** Wait between attempts. Adds to the caller latency. */
  backoffMs: number;
}

export interface CircuitBreakerPolicy {
  enabled: boolean;
  /** Failures within windowMs that open the breaker. */
  failureThreshold: number;
  windowMs: number;
  openMs: number;
  halfOpenMaxCalls: number;
}

export interface TimeoutPolicy {
  enabled: boolean;
  timeoutMs: number;
}

export interface BulkheadPolicy {
  enabled: boolean;
  maxConcurrent: number;
}

export interface CachePolicy {
  enabled: boolean;
  /** Fraction of requests served without calling dependencies. */
  hitRate: number;
  ttlMs: number;
}

export interface RateLimitPolicy {
  enabled: boolean;
  maxRps: number;
}

export interface ResilienceConfig {
  retries: RetryPolicy;
  circuitBreaker: CircuitBreakerPolicy;
  timeout: TimeoutPolicy;
  bulkhead: BulkheadPolicy;
  cache: CachePolicy;
  rateLimit: RateLimitPolicy;
}

export interface NodePosition {
  x: number;
  y: number;
}

export interface TopologyNode {
  id: string;
  name: string;
  kind: NodeKind;
  /** Requests per simulated second served by one instance, before failure injection. */
  capacity: number;
  /** Replica count. Effective capacity = capacity * instances. */
  instances: number;
  /** Base processing time per request in milliseconds. */
  latencyMs: number;
  /** Intrinsic per-request failure probability in [0, 1]. */
  failureProbability: number;
  /** Queue capacity in requests. Overflow produces failures. */
  maxQueue: number;
  resilience: ResilienceConfig;
  position: NodePosition;
  notes?: string;
}

export interface TopologyEdge {
  id: string;
  /** Caller. */
  source: string;
  /** Dependency. */
  target: string;
  /** Network latency per call in milliseconds. */
  latencyMs: number;
  /** Per-call link failure probability in [0, 1]. */
  errorRate: number;
  /** Dependency calls issued per inbound request (fan-out). */
  callsPerRequest: number;
}

export interface Topology {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

export interface TrafficSource {
  nodeId: string;
  /** Requests per simulated second at the entry point. */
  rps: number;
}

export interface TrafficConfig {
  profile: TrafficProfile;
  sources: TrafficSource[];
  durationMs: number;
  /** Linear ramp time used by the ramp profile. */
  rampUpMs?: number;
  spikeStartMs?: number;
  spikeDurationMs?: number;
  spikeMultiplier?: number;
}

export interface FailureSpec {
  id: string;
  nodeId: string;
  type: FailureType;
  /** Type-dependent: added latency (ms), capacity loss fraction, or queue fill fraction. */
  magnitude: number;
  /** Simulated time at which the failure becomes active. */
  startAtMs: number;
  /** null keeps the failure active until it is cleared or the run ends. */
  durationMs: number | null;
}

export interface SimulationConfig {
  seed: number;
  /** Fixed simulation step in milliseconds. Results never depend on render frequency. */
  stepMs: number;
  /** Rolling telemetry window in milliseconds. */
  metricsWindowMs?: number;
  /** Maximum sampled requests per step; protects large topologies. */
  sampleBudgetPerStep?: number;
}

export interface ScenarioConfig {
  version: 1;
  topology: Topology;
  traffic: TrafficConfig;
  failures: FailureSpec[];
  simulation: SimulationConfig;
}

export interface NodeMetrics {
  nodeId: string;
  callsPerSec: number;
  successPerSec: number;
  errorPerSec: number;
  errorRate: number;
  utilization: number;
  queueDepth: number;
  latencyAvgMs: number;
  latencyP95Ms: number;
  availability: number;
  status: ComponentStatus;
  openBreakers: number;
  /** True when a failure scenario is directly targeting this component. */
  directlyFailed: boolean;
  processedRps: number;
  droppedTotal: number;
}

export interface EdgeMetrics {
  edgeId: string;
  callsPerSec: number;
  errorRate: number;
  breakerState: BreakerState;
  rejectedPerSec: number;
}

export interface SystemMetrics {
  requestsPerSec: number;
  successPerSec: number;
  failurePerSec: number;
  errorRate: number;
  latencyAvgMs: number;
  latencyP95Ms: number;
  queueDepth: number;
  utilizationAvg: number;
  availability: number;
  activeFailures: number;
  openBreakers: number;
  retryAttemptsPerSec: number;
  totalRequests: number;
  totalFailures: number;
}

export interface TelemetryFrame {
  seq: number;
  simTimeMs: number;
  system: SystemMetrics;
  nodes: Record<string, NodeMetrics>;
  edges: Record<string, EdgeMetrics>;
}

export const SIMULATION_EVENT_TYPES = [
  "simulation-started",
  "simulation-completed",
  "failure-injected",
  "failure-cleared",
  "node-saturated",
  "node-recovered",
  "circuit-open",
  "circuit-closed",
  "queue-overflow",
  "timeout-spike",
  "rate-limited",
  "traffic-spike",
] as const;
export type SimulationEventType = (typeof SIMULATION_EVENT_TYPES)[number];

export type EventSeverity = "info" | "warning" | "critical";

export interface SimulationEvent {
  id: string;
  simTimeMs: number;
  type: SimulationEventType;
  severity: EventSeverity;
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  code: string;
  severity: ValidationSeverity;
  message: string;
  path: string;
  nodeId?: string;
  edgeId?: string;
}

export interface ScenarioSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  builtin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScenarioRecord extends ScenarioSummary {
  scenario: ScenarioConfig;
}

export interface ScenarioSeed {
  id: string;
  name: string;
  description: string;
  tags: string[];
  scenario: ScenarioConfig;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface SimulationRunInfo {
  runId: string;
  scenarioId: string | null;
  scenarioName: string;
  status: RunStatus;
  speed: number;
  simTimeMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface StartSimulationRequest {
  scenarioId?: string;
  scenario?: ScenarioConfig;
  speed?: number;
}

export interface StartSimulationResponse {
  runId: string;
  info: SimulationRunInfo;
  frame: TelemetryFrame;
  events: SimulationEvent[];
}

export interface FailureRequest {
  nodeId: string;
  type: FailureType;
  magnitude: number;
  durationMs?: number | null;
}
export interface NodeSummary {
  nodeId: string;
  name: string;
  kind: NodeKind;
  calls: number;
  errors: number;
  errorRate: number;
  avgLatencyMs: number;
  availability: number;
  peakQueueDepth: number;
  peakUtilization: number;
  status: ComponentStatus;
}

export interface SimulationSummary {
  status: EngineStatus;
  seed: number;
  stepMs: number;
  durationMs: number;
  simTimeMs: number;
  steps: number;
  totalRequests: number;
  totalSuccesses: number;
  totalFailures: number;
  errorRate: number;
  availability: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  peakQueueDepth: number;
  peakErrorRate: number;
  peakOpenBreakers: number;
  retryAttempts: number;
  activeFailures: FailureSpec[];
  nodes: NodeSummary[];
  eventCount: number;
}

export interface SimulationSnapshot {
  runId: string;
  info: SimulationRunInfo;
  frame: TelemetryFrame | null;
  events: SimulationEvent[];
  summary: SimulationSummary;
}

export interface ComparisonSide {
  label: string;
  summary: SimulationSummary;
}

export interface ResilienceComparison {
  baseline: ComparisonSide;
  resilient: ComparisonSide;
  deltas: {
    errorRate: number;
    errorRateRelative: number | null;
    avgLatencyMs: number;
    p95LatencyMs: number;
    availability: number;
    successRps: number;
  };
  notes: string[];
}
