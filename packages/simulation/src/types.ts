import type {
  BreakerState,
  ComponentStatus,
  EngineStatus,
  FailureSpec,
  NodeKind,
  ScenarioConfig,
  SimulationEvent,
  TelemetryFrame,
} from "@signalforge/shared";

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

export interface SimulationResult {
  frames: TelemetryFrame[];
  events: SimulationEvent[];
  summary: SimulationSummary;
  finalFrame: TelemetryFrame;
}

export interface RunSimulationOptions {
  /** Store one frame every N simulation steps. Set to 0 to store none. Default 10. */
  frameEveryNSteps?: number;
  /** Hard cap on steps, useful for tools. The scenario duration still wins. */
  maxSteps?: number;
  onFrame?: (frame: TelemetryFrame) => void;
  onEvent?: (event: SimulationEvent) => void;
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

export type CallError =
  | "unavailable"
  | "timeout"
  | "intrinsic"
  | "link"
  | "partition"
  | "circuit-open"
  | "bulkhead"
  | "overloaded"
  | "rate-limited"
  | "depth-limit";

export type { BreakerState, ScenarioConfig };
