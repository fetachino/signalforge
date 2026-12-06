import { describe, expect, it } from "vitest";
import { createExampleScenario, SCENARIO_EXAMPLES } from "@signalforge/shared";
import {
  compareResilience,
  runSimulation,
  SimulationEngine,
  SimulationValidationError,
  validateScenario,
} from "../src/index.js";
import { makeScenario } from "./helpers.js";

describe("determinism", () => {
  it("replays the same seed to identical telemetry and events", () => {
    const scenario = makeScenario();
    const a = runSimulation(scenario);
    const b = runSimulation(scenario);
    expect(b.finalFrame).toEqual(a.finalFrame);
    expect(b.summary).toEqual(a.summary);
    expect(b.events).toEqual(a.events);
    expect(a.summary.totalRequests).toBeGreaterThan(400);
  });

  it("produces different sampled telemetry for a different seed", () => {
    const a = runSimulation(makeScenario({ seed: 1 }));
    const b = runSimulation(makeScenario({ seed: 2 }));
    expect(a.summary.totalRequests).toBe(b.summary.totalRequests);
    expect(a.summary.avgLatencyMs).not.toBe(b.summary.avgLatencyMs);
  });

  it("does not mutate the caller's scenario", () => {
    const scenario = makeScenario();
    const snapshot = JSON.stringify(scenario);
    runSimulation(scenario);
    expect(JSON.stringify(scenario)).toBe(snapshot);
  });
});

describe("fixed-step lifecycle", () => {
  it("advances exactly one step per call and completes on duration", () => {
    const engine = new SimulationEngine(makeScenario({ durationMs: 5000 }));
    engine.start();
    const frame = engine.step();
    expect(frame.simTimeMs).toBe(100);
    expect(frame.seq).toBe(1);
    engine.runToEnd();
    expect(engine.getStatus()).toBe("completed");
    expect(engine.getSimTimeMs()).toBe(5000);
    expect(engine.getSummary().steps).toBe(50);
  });

  it("stops and resumes without advancing time while paused", () => {
    const engine = new SimulationEngine(makeScenario());
    engine.start();
    engine.step();
    engine.pause();
    const before = engine.getSimTimeMs();
    engine.step();
    expect(engine.getSimTimeMs()).toBe(before);
    engine.resume();
    engine.step();
    expect(engine.getSimTimeMs()).toBe(before + 100);
  });
});

describe("failure semantics", () => {
  it("activates and clears a scheduled failure at step boundaries", () => {
    const scenario = makeScenario({
      durationMs: 8000,
      failures: [
        { id: "db-out", nodeId: "db", type: "unavailable", magnitude: 0, startAtMs: 2000, durationMs: 2000 },
      ],
    });
    const result = runSimulation(scenario, { frameEveryNSteps: 1 });
    const at = (t: number) => result.frames.find((frame) => frame.simTimeMs === t);
    expect(at(1900)?.system.activeFailures).toBe(0);
    expect(at(2000)?.system.activeFailures).toBe(1);
    expect(at(2000)?.nodes.db?.directlyFailed).toBe(true);
    expect(at(3900)?.system.activeFailures).toBe(1);
    expect(at(4000)?.system.activeFailures).toBe(0);
    expect(result.events.some((event) => event.type === "failure-injected")).toBe(true);
    expect(result.events.some((event) => event.type === "failure-cleared")).toBe(true);
  });

  it("propagates an unavailable database to upstream components", () => {
    const scenario = makeScenario({
      failures: [
        { id: "db-out", nodeId: "db", type: "unavailable", magnitude: 0, startAtMs: 0, durationMs: null },
      ],
    });
    const result = runSimulation(scenario);
    expect(result.summary.errorRate).toBeGreaterThan(0.99);
    const api = result.summary.nodes.find((node) => node.nodeId === "api");
    expect(api?.errorRate).toBeGreaterThan(0.99);
    expect(result.finalFrame.nodes.db?.status).toBe("failed");
  });

  it("rejects dependency cycles with a readable validation error", () => {
    const scenario = makeScenario();
    scenario.topology.edges.push({
      id: "cycle",
      source: "db",
      target: "gateway",
      latencyMs: 1,
      errorRate: 0,
      callsPerRequest: 1,
    });
    const issues = validateScenario(scenario);
    expect(issues.some((issue) => issue.code === "DEPENDENCY_CYCLE")).toBe(true);
    expect(() => new SimulationEngine(scenario)).toThrow(SimulationValidationError);
  });

  it("rejects unknown dependency targets", () => {
    const scenario = makeScenario();
    scenario.topology.edges.push({
      id: "ghost",
      source: "api",
      target: "missing",
      latencyMs: 1,
      errorRate: 0,
      callsPerRequest: 1,
    });
    const issues = validateScenario(scenario);
    expect(issues.some((issue) => issue.code === "EDGE_TARGET_UNKNOWN")).toBe(true);
    expect(() => new SimulationEngine(scenario)).toThrow(SimulationValidationError);
  });

  it("injects and clears runtime failures against the simulated clock", () => {
    const engine = new SimulationEngine(makeScenario({ durationMs: 5000 }));
    engine.start();
    for (let i = 0; i < 10; i++) engine.step();
    const failure = engine.injectFailure({ nodeId: "db", type: "latency", magnitude: 500 });
    expect(failure.startAtMs).toBe(1000);
    engine.step();
    expect(engine.getActiveFailures()).toHaveLength(1);
    expect(engine.clearFailure(failure.id)).toBe(true);
    expect(engine.getActiveFailures()).toHaveLength(0);
  });
});

describe("resilience mechanisms", () => {
  it("reduces request failures when retries mask transient link errors", () => {
    const base = makeScenario({ rps: 100, durationMs: 20_000 });
    base.topology.edges[1]!.errorRate = 0.4;
    const without = runSimulation(base);
    const retryScenario = structuredClone(base);
    retryScenario.topology.nodes[1]!.resilience.retries = { enabled: true, maxAttempts: 3, backoffMs: 20 };
    const withRetries = runSimulation(retryScenario);
    expect(withRetries.summary.errorRate).toBeLessThan(without.summary.errorRate - 0.2);
    expect(withRetries.summary.retryAttempts).toBeGreaterThan(0);
  });

  it("opens a circuit breaker during a persistent outage and records rejections", () => {
    const scenario = makeScenario({
      apiResilience: {
        circuitBreaker: {
          enabled: true,
          failureThreshold: 3,
          windowMs: 1000,
          openMs: 60_000,
          halfOpenMaxCalls: 1,
        },
      },
      failures: [
        { id: "db-out", nodeId: "db", type: "unavailable", magnitude: 0, startAtMs: 0, durationMs: null },
      ],
    });
    const result = runSimulation(scenario);
    expect(result.events.some((event) => event.type === "circuit-open")).toBe(true);
    expect(result.finalFrame.system.openBreakers).toBeGreaterThan(0);
    const dbEdge = scenario.topology.edges.find((edge) => edge.source === "api" && edge.target === "db")!;
    expect(result.finalFrame.edges[dbEdge.id]?.breakerState).toBe("open");
    expect(result.finalFrame.edges[dbEdge.id]?.rejectedPerSec).toBeGreaterThan(0);
  });

  it("enforces caller timeouts instead of waiting for a slow dependency", () => {
    const scenario = makeScenario({
      dbLatencyMs: 5000,
      apiResilience: { timeout: { enabled: true, timeoutMs: 400 } },
    });
    const result = runSimulation(scenario);
    expect(result.summary.errorRate).toBeGreaterThan(0.9);
    expect(result.summary.p95LatencyMs).toBeLessThan(1000);
  });

  it("serves most reads from cache without calling the database", () => {
    const scenario = makeScenario({ durationMs: 10_000 });
    const cache = scenario.topology.nodes.find((node) => node.id === "api")!;
    cache.kind = "cache";
    cache.resilience.cache = { enabled: true, hitRate: 0.9, ttlMs: 30_000 };
    const cached = runSimulation(scenario);
    const uncachedScenario = structuredClone(scenario);
    uncachedScenario.topology.nodes.find((node) => node.id === "api")!.resilience.cache.enabled = false;
    const uncached = runSimulation(uncachedScenario);
    const cachedDbCalls = cached.summary.nodes.find((node) => node.nodeId === "db")!.calls;
    const uncachedDbCalls = uncached.summary.nodes.find((node) => node.nodeId === "db")!.calls;
    expect(cachedDbCalls).toBeLessThan(uncachedDbCalls * 0.3);
  });

  it("splits load across all load-balancer targets", () => {
    const scenario = makeScenario({ rps: 200, durationMs: 20_000 });
    const lb = scenario.topology.nodes[0]!;
    lb.kind = "loadbalancer";
    const extra = structuredClone(scenario.topology.nodes[1]!);
    extra.id = "api-2";
    extra.name = "API 2";
    scenario.topology.nodes.push(extra);
    scenario.topology.edges = [
      { ...scenario.topology.edges[0]!, id: "gw-a", target: "api" },
      { ...scenario.topology.edges[0]!, id: "gw-b", target: "api-2" },
      { ...scenario.topology.edges[1]!, id: "a-db", source: "api" },
      { ...scenario.topology.edges[1]!, id: "b-db", source: "api-2" },
    ];
    const result = runSimulation(scenario);
    const a = result.summary.nodes.find((node) => node.nodeId === "api")!.calls;
    const b = result.summary.nodes.find((node) => node.nodeId === "api-2")!.calls;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
    expect(Math.abs(a - b) / (a + b)).toBeLessThan(0.2);
  });
});

describe("capacity and queues", () => {
  it("fills a queue, drops requests, and emits a saturation event", () => {
    const scenario = makeScenario({ rps: 100, durationMs: 10_000 });
    const api = scenario.topology.nodes[1]!;
    api.capacity = 10;
    api.maxQueue = 5;
    const result = runSimulation(scenario, { frameEveryNSteps: 1 });
    expect(result.summary.errorRate).toBeGreaterThan(0.5);
    expect(result.summary.peakQueueDepth).toBeGreaterThan(0);
    expect(result.events.some((event) => event.type === "node-saturated")).toBe(true);
    expect(result.events.some((event) => event.type === "rate-limited")).toBe(false);
  });

  it("rate-limits arrivals above the configured budget", () => {
    const scenario = makeScenario({ rps: 100, durationMs: 10_000 });
    scenario.topology.nodes[0]!.resilience.rateLimit = { enabled: true, maxRps: 25 };
    const result = runSimulation(scenario);
    expect(result.summary.errorRate).toBeGreaterThan(0.6);
    expect(result.events.some((event) => event.type === "rate-limited")).toBe(true);
  });
});

describe("examples and comparison", () => {
  it.each(SCENARIO_EXAMPLES.map((example) => [example.id]))("runs example %s to completion", (id) => {
    const scenario = createExampleScenario(id as string);
    const issues = validateScenario(scenario);
    expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
    const result = runSimulation(scenario);
    expect(result.summary.status).toBe("completed");
    expect(result.summary.totalRequests).toBeGreaterThan(0);
    expect(result.summary.simTimeMs).toBeGreaterThanOrEqual(scenario.traffic.durationMs);
    expect(result.frames.length).toBeGreaterThan(1);
  });

  it("compares a baseline against the resilience preset with matching inputs", () => {
    const comparison = compareResilience(createExampleScenario("example-resilient-architecture"));
    expect(comparison.baseline.summary.totalRequests).toBeGreaterThan(0);
    expect(comparison.resilient.summary.totalRequests).toBeGreaterThan(0);
    expect(Number.isFinite(comparison.deltas.errorRate)).toBe(true);
    expect(comparison.notes.length).toBeGreaterThan(2);
  });
});
