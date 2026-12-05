import type {
  NodeKind,
  ResilienceConfig,
  ScenarioConfig,
  TopologyEdge,
  TopologyNode,
  TrafficConfig,
} from "./types.js";

export interface NodeKindMeta {
  label: string;
  description: string;
  defaultCapacity: number;
  defaultLatencyMs: number;
  defaultMaxQueue: number;
}

export const NODE_KIND_META: Record<NodeKind, NodeKindMeta> = {
  gateway: {
    label: "API Gateway",
    description: "Entry point that terminates client traffic and routes it into the system.",
    defaultCapacity: 1000,
    defaultLatencyMs: 3,
    defaultMaxQueue: 1000,
  },
  service: {
    label: "Application Service",
    description: "Stateless application instance that processes requests and calls dependencies.",
    defaultCapacity: 100,
    defaultLatencyMs: 15,
    defaultMaxQueue: 200,
  },
  database: {
    label: "Database",
    description: "Stateful storage. Capacity is shared unless replica instances are configured.",
    defaultCapacity: 200,
    defaultLatencyMs: 8,
    defaultMaxQueue: 100,
  },
  cache: {
    label: "Cache",
    description: "Low-latency store. Its hit rate can short-circuit downstream calls.",
    defaultCapacity: 5000,
    defaultLatencyMs: 1,
    defaultMaxQueue: 1000,
  },
  queue: {
    label: "Message Queue",
    description: "Buffers requests. Queue depth exposes consumer throughput deficits.",
    defaultCapacity: 500,
    defaultLatencyMs: 2,
    defaultMaxQueue: 5000,
  },
  external: {
    label: "External Service",
    description: "Third-party dependency outside your control.",
    defaultCapacity: 50,
    defaultLatencyMs: 60,
    defaultMaxQueue: 50,
  },
  loadbalancer: {
    label: "Load Balancer",
    description: "Spreads each request across downstream targets instead of fan-out.",
    defaultCapacity: 5000,
    defaultLatencyMs: 1,
    defaultMaxQueue: 2000,
  },
};

export function createResilience(overrides: Partial<ResilienceConfig> = {}): ResilienceConfig {
  return {
    retries: { enabled: false, maxAttempts: 2, backoffMs: 50, ...overrides.retries },
    circuitBreaker: {
      enabled: false,
      failureThreshold: 5,
      windowMs: 5000,
      openMs: 10000,
      halfOpenMaxCalls: 2,
      ...overrides.circuitBreaker,
    },
    timeout: { enabled: false, timeoutMs: 2000, ...overrides.timeout },
    bulkhead: { enabled: false, maxConcurrent: 50, ...overrides.bulkhead },
    cache: { enabled: false, hitRate: 0.8, ttlMs: 30000, ...overrides.cache },
    rateLimit: { enabled: false, maxRps: 500, ...overrides.rateLimit },
  };
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomId(length = 6): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
    const bytes = new Uint8Array(length);
    cryptoApi.getRandomValues(bytes);
    let out = "";
    for (const byte of bytes) {
      out += ID_ALPHABET.charAt(byte % ID_ALPHABET.length);
    }
    return out;
  }
  return Math.random()
    .toString(36)
    .slice(2, 2 + length);
}

export function createNode(
  kind: NodeKind,
  overrides: Partial<Omit<TopologyNode, "resilience">> & { resilience?: Partial<ResilienceConfig> } = {},
): TopologyNode {
  const meta = NODE_KIND_META[kind];
  const { resilience, ...rest } = overrides;
  return {
    id: `${kind}-${randomId()}`,
    name: meta.label,
    kind,
    capacity: meta.defaultCapacity,
    instances: 1,
    latencyMs: meta.defaultLatencyMs,
    failureProbability: 0,
    maxQueue: meta.defaultMaxQueue,
    position: { x: 0, y: 0 },
    ...rest,
    resilience: createResilience(resilience),
  };
}

function hashString(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function createEdge(
  source: string,
  target: string,
  overrides: Partial<Omit<TopologyEdge, "id" | "source" | "target">> = {},
): TopologyEdge {
  return {
    id: `edge-${hashString(`${source}->${target}`)}`,
    source,
    target,
    latencyMs: 2,
    errorRate: 0,
    callsPerRequest: 1,
    ...overrides,
  };
}

export function createTrafficConfig(overrides: Partial<TrafficConfig> = {}): TrafficConfig {
  return {
    profile: "steady",
    sources: [],
    durationMs: 60000,
    rampUpMs: 10000,
    spikeStartMs: 15000,
    spikeDurationMs: 10000,
    spikeMultiplier: 3,
    ...overrides,
  };
}

export function createEmptyScenario(): ScenarioConfig {
  return {
    version: 1,
    topology: { nodes: [], edges: [] },
    traffic: createTrafficConfig(),
    failures: [],
    simulation: { seed: 42, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  };
}

export function cloneScenario(scenario: ScenarioConfig): ScenarioConfig {
  return structuredClone(scenario);
}

export function createFailureId(): string {
  return `failure-${randomId(8)}`;
}
