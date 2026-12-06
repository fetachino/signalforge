import type { FailureSpec, SimulationEvent, SimulationSnapshot, TelemetryFrame } from "./types.js";

/** Socket.IO event contracts shared by the server and the browser client. */
export interface ServerToClientEvents {
  "simulation:state": (payload: { runId: string; status: string; simTimeMs: number; speed: number }) => void;
  "simulation:telemetry": (payload: {
    runId: string;
    frame: TelemetryFrame;
    activeFailures?: FailureSpec[];
  }) => void;
  "simulation:event": (payload: { runId: string; event: SimulationEvent }) => void;
  "simulation:snapshot": (payload: SimulationSnapshot) => void;
  "simulation:error": (payload: { runId?: string; code: string; message: string }) => void;
  "server:notice": (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  "simulation:start": (
    payload: { scenarioId?: string; scenario?: unknown; speed?: number },
    ack?: (result: { ok: boolean; runId?: string; error?: string }) => void,
  ) => void;
  "simulation:attach": (
    payload: { runId: string },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  "simulation:pause": (
    payload: { runId: string },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  "simulation:resume": (
    payload: { runId: string },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  "simulation:stop": (
    payload: { runId: string },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  "simulation:failure": (
    payload: {
      runId: string;
      failure: { nodeId: string; type: string; magnitude: number; durationMs?: number | null };
    },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  "simulation:clear-failure": (
    payload: { runId: string; failureId: string },
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
}
