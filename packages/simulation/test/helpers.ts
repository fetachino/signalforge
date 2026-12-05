import {
  createEdge,
  createNode,
  type FailureSpec,
  type ResilienceConfig,
  type ScenarioConfig,
} from "@signalforge/shared";

export interface ScenarioOptions {
  rps?: number;
  durationMs?: number;
  seed?: number;
  failures?: FailureSpec[];
  apiResilience?: Partial<ResilienceConfig>;
  dbLatencyMs?: number;
}

/** gateway -> api -> db with a fixed layout and predictable defaults. */
export function makeScenario(options: ScenarioOptions = {}): ScenarioConfig {
  const gateway = createNode("gateway", {
    id: "gateway",
    name: "Gateway",
    capacity: 2000,
    latencyMs: 2,
    maxQueue: 1000,
    position: { x: 0, y: 0 },
  });
  const api = createNode("service", {
    id: "api",
    name: "API",
    capacity: 500,
    latencyMs: 15,
    maxQueue: 200,
    resilience: options.apiResilience,
    position: { x: 200, y: 0 },
  });
  const database = createNode("database", {
    id: "db",
    name: "Database",
    capacity: 1000,
    latencyMs: options.dbLatencyMs ?? 10,
    maxQueue: 200,
    position: { x: 400, y: 0 },
  });

  return {
    version: 1,
    topology: {
      nodes: [gateway, api, database],
      edges: [createEdge("gateway", "api", { latencyMs: 2 }), createEdge("api", "db", { latencyMs: 2 })],
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "gateway", rps: options.rps ?? 50 }],
      durationMs: options.durationMs ?? 10_000,
    },
    failures: options.failures ?? [],
    simulation: {
      seed: options.seed ?? 1234,
      stepMs: 100,
      metricsWindowMs: 1000,
      sampleBudgetPerStep: 1500,
    },
  };
}
