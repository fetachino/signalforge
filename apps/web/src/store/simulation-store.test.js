import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyScenario, createExampleScenario } from "@signalforge/shared";

const mockState = vi.hoisted(() => ({ last: null, starts: 0 }));

vi.mock("../lib/local-client.js", () => {
  class LocalSimulationClient {
    constructor(handlers) {
      this.handlers = handlers;
      this.disposed = false;
      mockState.last = this;
    }
    start() {
      mockState.starts += 1;
    }
    pause() {
      return Promise.resolve();
    }
    resume() {
      return Promise.resolve();
    }
    stop() {
      return Promise.resolve();
    }
    step() {}
    injectFailure() {}
    clearFailure() {}
    setSpeed() {}
    dispose() {
      this.disposed = true;
    }
  }
  return { LocalSimulationClient };
});

vi.mock("../lib/server-client.js", () => ({
  ServerSimulationClient: class {
    constructor(handlers) {
      this.handlers = handlers;
      mockState.last = this;
    }
    start() {
      return Promise.resolve();
    }
    pause() {
      return Promise.resolve();
    }
    resume() {
      return Promise.resolve();
    }
    stop() {
      return Promise.resolve();
    }
    dispose() {}
  },
}));

import { useSimulationStore } from "./simulation-store.js";

const frame = (seq, simTimeMs) => ({ seq, simTimeMs, metrics: { requestsPerSec: 80 }, nodes: [] });

describe("simulation store", () => {
  beforeEach(() => {
    useSimulationStore.getState().reset();
    useSimulationStore.setState({ mode: "local", status: "idle", speed: 1 });
    mockState.last = null;
    mockState.starts = 0;
  });

  it("rejects an invalid scenario before constructing a client", async () => {
    const started = await useSimulationStore.getState().start(createEmptyScenario());
    const state = useSimulationStore.getState();
    expect(started).toBe(false);
    expect(state.status).toBe("failed");
    expect(state.error).toMatch(/at least one component/i);
    expect(mockState.starts).toBe(0);
  });

  it("starts a valid local run and promotes telemetry to running", async () => {
    const started = await useSimulationStore.getState().start(createExampleScenario("example-three-service"));
    expect(started).toBe(true);
    expect(useSimulationStore.getState().status).toBe("starting");
    expect(mockState.starts).toBe(1);
    mockState.last.handlers.onTelemetry(frame(1, 100), []);
    const state = useSimulationStore.getState();
    expect(state.status).toBe("running");
    expect(state.frame.seq).toBe(1);
    expect(state.hasRun).toBe(true);
  });

  it("deduplicates frames and events and keeps a bounded history", () => {
    useSimulationStore.getState().reset();
    // The store only creates handlers with a client; start a run to obtain them.
    return useSimulationStore
      .getState()
      .start(createExampleScenario("example-three-service"))
      .then(() => {
        const client = mockState.last;
        client.handlers.onEvents([
          { id: "evt-1", simTimeMs: 100, type: "failure.start", severity: "warning", message: "one" },
        ]);
        client.handlers.onEvents([
          { id: "evt-1", simTimeMs: 100, type: "failure.start", severity: "warning", message: "one" },
        ]);
        client.handlers.onTelemetry(frame(1, 100), []);
        client.handlers.onTelemetry(frame(1, 100), []);
        client.handlers.onTelemetry(frame(2, 200), []);
        const state = useSimulationStore.getState();
        expect(state.events).toHaveLength(1);
        expect(state.frames.map((item) => item.seq)).toEqual([1, 2]);
      });
  });

  it("stores a summary delivered by onState and stops the transport", async () => {
    await useSimulationStore.getState().start(createExampleScenario("example-three-service"));
    const client = mockState.last;
    const summary = { totalRequests: 240, errorRate: 0, p95LatencyMs: 49 };
    client.handlers.onTelemetry(frame(3, 300), []);
    client.handlers.onState({ status: "completed", simTimeMs: 300, summary });
    let state = useSimulationStore.getState();
    expect(state.status).toBe("completed");
    expect(state.summary).toBe(summary);
    await useSimulationStore.getState().stop();
    state = useSimulationStore.getState();
    expect(state.status).toBe("stopped");
    expect(client.disposed).toBe(false);
  });

  it("refuses to change transport while a run is active", async () => {
    await useSimulationStore.getState().start(createExampleScenario("example-three-service"));
    useSimulationStore.setState({ status: "running" });
    expect(useSimulationStore.getState().setMode("server")).toBe(false);
    expect(useSimulationStore.getState().mode).toBe("local");
  });
});
