import { create } from "zustand";
import { validateScenario } from "@signalforge/simulation";
import { LocalSimulationClient } from "../lib/local-client.js";
import { ServerSimulationClient } from "../lib/server-client.js";

const MAX_FRAMES = 240;
const MAX_EVENTS = 500;

function readSetting(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeSetting(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Local storage can be unavailable in private or embedded contexts.
  }
}

function appendFrame(frames, frame) {
  if (!frame) return frames;
  const withoutDuplicate = frames.filter((item) => item.seq !== frame.seq);
  return [...withoutDuplicate, frame].slice(-MAX_FRAMES);
}

function mergeEvents(existing, incoming) {
  if (!incoming?.length) return existing;
  const seen = new Set(existing.map((event) => event.id));
  const merged = [...existing];
  for (const event of incoming) {
    if (!seen.has(event.id)) {
      merged.push(event);
      seen.add(event.id);
    }
  }
  return merged.slice(-MAX_EVENTS);
}

const defaultMode = readSetting("signalforge.mode", "local") === "server" ? "server" : "local";
const defaultSpeed = Number(readSetting("signalforge.speed", "1")) || 1;

let client = null;

function disposeClient() {
  if (client) {
    try {
      client.dispose();
    } catch {
      // Disposal is best-effort; the transport may already be closed.
    }
    client = null;
  }
}

const idleState = {
  status: "idle",
  frame: null,
  frames: [],
  events: [],
  activeFailures: [],
  summary: null,
  runId: null,
  simTimeMs: 0,
  error: null,
  connection: "idle",
  hasRun: false,
};

export const useSimulationStore = create((set, get) => {
  function handlers() {
    return {
      onSnapshot(snapshot) {
        set((state) => ({
          ...state,
          status: snapshot.info?.status ?? state.status,
          frame: snapshot.frame ?? state.frame,
          frames: appendFrame(state.frames, snapshot.frame),
          events: mergeEvents(state.events, snapshot.events),
          activeFailures: snapshot.activeFailures ?? state.activeFailures,
          summary: snapshot.summary ?? state.summary,
          runId: snapshot.runId ?? state.runId,
          simTimeMs: snapshot.info?.simTimeMs ?? snapshot.frame?.simTimeMs ?? state.simTimeMs,
          speed: snapshot.info?.speed ?? state.speed,
          hasRun: true,
          error: null,
          connection: state.mode === "local" ? "worker" : "connected",
        }));
      },
      onTelemetry(frame, activeFailures) {
        set((state) => ({
          ...state,
          frame,
          frames: appendFrame(state.frames, frame),
          simTimeMs: frame.simTimeMs,
          activeFailures: activeFailures ?? state.activeFailures,
          status: state.status === "starting" || state.status === "failed" ? "running" : state.status,
          hasRun: true,
        }));
      },
      onEvents(events) {
        set((state) => ({ ...state, events: mergeEvents(state.events, events) }));
      },
      onState(state) {
        if (!state?.status) return;
        set((current) => ({
          ...current,
          status: state.status,
          simTimeMs: state.simTimeMs ?? current.simTimeMs,
          speed: state.speed ?? current.speed,
          summary: state.summary ?? current.summary,
        }));
      },
      onCompleted(summary) {
        set((state) => ({ ...state, status: "completed", summary: summary ?? state.summary }));
      },
      onFailure(_failure, activeFailures) {
        set((state) => ({ ...state, activeFailures }));
      },
      onFailureCleared(_failureId, activeFailures) {
        set((state) => ({ ...state, activeFailures }));
      },
      onConnection(connection) {
        set({ connection });
      },
      onError(message) {
        set((state) => ({
          ...state,
          error: message,
          status: state.status === "starting" ? "failed" : state.status,
        }));
      },
    };
  }

  return {
    ...idleState,
    mode: defaultMode,
    speed: Math.min(8, Math.max(0.25, defaultSpeed)),

    setMode: (mode) => {
      if (!["local", "server"].includes(mode)) return false;
      if (["starting", "running", "paused"].includes(get().status)) return false;
      writeSetting("signalforge.mode", mode);
      set({ mode, connection: mode === "local" ? "worker" : "idle", error: null });
      return true;
    },

    setSpeed: (speed) => {
      const next = Math.min(8, Math.max(0.25, Number(speed) || 1));
      writeSetting("signalforge.speed", String(next));
      set({ speed: next });
      if (get().mode === "local" && typeof client?.setSpeed === "function") client.setSpeed(next);
    },

    async start(scenario, options = {}) {
      const mode = options.mode ?? get().mode;
      const speed = options.speed ?? get().speed;
      const errors = validateScenario(scenario).filter((issue) => issue.severity === "error");
      if (errors.length > 0) {
        set({ ...idleState, status: "failed", error: errors[0].message, mode, speed });
        return false;
      }
      disposeClient();
      set({
        ...idleState,
        status: "starting",
        mode,
        speed,
        connection: mode === "local" ? "worker" : "connecting",
      });
      try {
        if (mode === "server") {
          client = new ServerSimulationClient(handlers());
          await client.start(scenario, { speed });
        } else {
          client = new LocalSimulationClient(handlers());
          client.start(scenario, { speed });
        }
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not start the simulation";
        set((state) => ({ ...state, status: "failed", error: message }));
        disposeClient();
        return false;
      }
    },

    async pause() {
      if (!client) return false;
      try {
        await client.pause();
        set({ status: "paused" });
        return true;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not pause the run" });
        return false;
      }
    },

    async resume() {
      if (!client) return false;
      try {
        await client.resume();
        set({ status: "running" });
        return true;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not resume the run" });
        return false;
      }
    },

    async stop() {
      if (!client) return false;
      try {
        await client.stop();
        set({ status: "stopped" });
        return true;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not stop the run" });
        return false;
      }
    },

    step() {
      if (!client || get().mode !== "local") return false;
      try {
        client.step();
        return true;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not step the run" });
        return false;
      }
    },

    async injectFailure(input) {
      if (!client || !["running", "paused"].includes(get().status)) {
        set({ error: "Start a simulation before injecting a failure." });
        return null;
      }
      try {
        if (get().mode === "server") return await client.injectFailure(input);
        client.injectFailure(input);
        return { ...input, id: null };
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not inject the failure" });
        return null;
      }
    },

    async clearFailure(failureId) {
      if (!client) return false;
      try {
        if (get().mode === "server") {
          await client.clearFailure(failureId);
        } else {
          client.clearFailure(failureId);
        }
        return true;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : "Could not clear the failure" });
        return false;
      }
    },

    clearError() {
      set({ error: null });
    },

    reset() {
      disposeClient();
      set({ ...idleState, connection: get().mode === "local" ? "worker" : "idle" });
    },
  };
});

export { MAX_FRAMES };

export function simulationIsActive(status) {
  return status === "starting" || status === "running" || status === "paused";
}
