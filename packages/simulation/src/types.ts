import type { ScenarioConfig, SimulationEvent, SimulationSummary, TelemetryFrame } from "@signalforge/shared";

export type {
  ComparisonSide,
  NodeSummary,
  ResilienceComparison,
  SimulationSummary,
} from "@signalforge/shared";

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

export type { ScenarioConfig };
