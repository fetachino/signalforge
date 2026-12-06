import { createEdge, createNode, createResilience } from "./defaults.js";
import type { ScenarioConfig, ScenarioSeed, TopologyEdge } from "./types.js";

function edges(list: TopologyEdge[]): TopologyEdge[] {
  return list;
}

const threeService: ScenarioSeed = {
  id: "example-three-service",
  name: "Three-Service Baseline",
  description:
    "A gateway, an orders API, a read-through cache and a primary database. 80 rps enters the gateway; the cache absorbs 80% of database reads. Use it to learn the editor and the telemetry views.",
  tags: ["starter", "baseline", "cache"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("gateway", {
          id: "edge-gateway",
          name: "Edge Gateway",
          capacity: 600,
          latencyMs: 3,
          maxQueue: 500,
          position: { x: 40, y: 240 },
        }),
        createNode("service", {
          id: "orders-api",
          name: "Orders API",
          capacity: 120,
          latencyMs: 25,
          maxQueue: 200,
          position: { x: 330, y: 240 },
        }),
        createNode("cache", {
          id: "session-cache",
          name: "Read Cache",
          capacity: 4000,
          latencyMs: 2,
          maxQueue: 1000,
          resilience: { cache: { enabled: true, hitRate: 0.8, ttlMs: 30000 } },
          position: { x: 620, y: 120 },
        }),
        createNode("database", {
          id: "orders-db",
          name: "Orders Postgres",
          capacity: 180,
          latencyMs: 12,
          maxQueue: 150,
          position: { x: 620, y: 360 },
        }),
      ],
      edges: edges([
        createEdge("edge-gateway", "orders-api", { latencyMs: 3 }),
        createEdge("orders-api", "session-cache", { latencyMs: 2 }),
        createEdge("session-cache", "orders-db", { latencyMs: 1 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "edge-gateway", rps: 80 }],
      durationMs: 30000,
    },
    failures: [],
    simulation: { seed: 7, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

const databaseBottleneck: ScenarioSeed = {
  id: "example-database-bottleneck",
  name: "Database Bottleneck",
  description:
    "A load balancer spreads 120 rps across two API pods. Each request issues two database queries, so the primary sees 240 qps against 90 qps of capacity. Watch queue depth and p95 latency climb while every instance still reports itself healthy.",
  tags: ["bottleneck", "database", "load-balancing"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("loadbalancer", {
          id: "public-lb",
          name: "Public Load Balancer",
          capacity: 5000,
          latencyMs: 1,
          maxQueue: 2000,
          position: { x: 40, y: 260 },
        }),
        createNode("service", {
          id: "api-pod-a",
          name: "API Pod A",
          capacity: 70,
          latencyMs: 20,
          maxQueue: 150,
          position: { x: 330, y: 120 },
        }),
        createNode("service", {
          id: "api-pod-b",
          name: "API Pod B",
          capacity: 70,
          latencyMs: 20,
          maxQueue: 150,
          position: { x: 330, y: 400 },
        }),
        createNode("database", {
          id: "primary-db",
          name: "Primary Postgres",
          capacity: 90,
          latencyMs: 20,
          maxQueue: 60,
          position: { x: 650, y: 260 },
        }),
      ],
      edges: edges([
        createEdge("public-lb", "api-pod-a", { latencyMs: 2 }),
        createEdge("public-lb", "api-pod-b", { latencyMs: 2 }),
        createEdge("api-pod-a", "primary-db", { latencyMs: 4, callsPerRequest: 2 }),
        createEdge("api-pod-b", "primary-db", { latencyMs: 4, callsPerRequest: 2 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "public-lb", rps: 120 }],
      durationMs: 45000,
    },
    failures: [],
    simulation: { seed: 11, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

const queueSaturation: ScenarioSeed = {
  id: "example-queue-saturation",
  name: "Queue Saturation",
  description:
    "Checkout accepts 120 rps but the order queue can only be consumed at 60 events per second. The backlog becomes visible as queue depth and a growing p95; checkout timeouts eventually fail requests before they reach the worker.",
  tags: ["queue", "backlog", "timeout"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("gateway", {
          id: "checkout-gateway",
          name: "Checkout Gateway",
          capacity: 800,
          latencyMs: 4,
          maxQueue: 800,
          position: { x: 40, y: 260 },
        }),
        createNode("service", {
          id: "checkout-api",
          name: "Checkout Service",
          capacity: 180,
          latencyMs: 18,
          maxQueue: 300,
          resilience: { timeout: { enabled: true, timeoutMs: 2500 } },
          position: { x: 300, y: 260 },
        }),
        createNode("queue", {
          id: "order-queue",
          name: "Order Queue",
          capacity: 60,
          latencyMs: 1,
          maxQueue: 2000,
          position: { x: 545, y: 260 },
        }),
        createNode("service", {
          id: "order-worker",
          name: "Order Worker",
          capacity: 55,
          latencyMs: 40,
          maxQueue: 100,
          position: { x: 790, y: 180 },
        }),
        createNode("database", {
          id: "orders-db",
          name: "Orders DB",
          capacity: 300,
          latencyMs: 15,
          maxQueue: 200,
          position: { x: 790, y: 360 },
        }),
      ],
      edges: edges([
        createEdge("checkout-gateway", "checkout-api", { latencyMs: 4 }),
        createEdge("checkout-api", "order-queue", { latencyMs: 2 }),
        createEdge("order-queue", "order-worker", { latencyMs: 1 }),
        createEdge("order-worker", "orders-db", { latencyMs: 3, callsPerRequest: 2 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "checkout-gateway", rps: 120 }],
      durationMs: 45000,
    },
    failures: [],
    simulation: { seed: 23, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

const externalOutage: ScenarioSeed = {
  id: "example-external-outage",
  name: "External API Outage",
  description:
    "A checkout API depends on a third-party payments provider. At t=8s the provider becomes unavailable for 15 seconds. Retries recover some transient errors but amplify load until the circuit breaker opens.",
  tags: ["failure", "retries", "circuit-breaker", "external"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("gateway", {
          id: "storefront-gateway",
          name: "Storefront Gateway",
          capacity: 1000,
          latencyMs: 3,
          maxQueue: 800,
          position: { x: 40, y: 260 },
        }),
        createNode("service", {
          id: "checkout-api",
          name: "Checkout API",
          capacity: 160,
          latencyMs: 20,
          maxQueue: 220,
          resilience: createResilience({
            retries: { enabled: true, maxAttempts: 3, backoffMs: 60 },
            circuitBreaker: {
              enabled: true,
              failureThreshold: 5,
              windowMs: 4000,
              openMs: 8000,
              halfOpenMaxCalls: 2,
            },
            timeout: { enabled: true, timeoutMs: 2000 },
          }),
          position: { x: 300, y: 260 },
        }),
        createNode("external", {
          id: "payments-provider",
          name: "Payments Provider",
          capacity: 120,
          latencyMs: 80,
          maxQueue: 100,
          failureProbability: 0.01,
          position: { x: 620, y: 120 },
        }),
        createNode("service", {
          id: "inventory-service",
          name: "Inventory Service",
          capacity: 500,
          latencyMs: 10,
          maxQueue: 300,
          position: { x: 620, y: 380 },
        }),
        createNode("database", {
          id: "inventory-db",
          name: "Inventory DB",
          capacity: 500,
          latencyMs: 6,
          maxQueue: 300,
          position: { x: 900, y: 380 },
        }),
      ],
      edges: edges([
        createEdge("storefront-gateway", "checkout-api", { latencyMs: 3 }),
        createEdge("checkout-api", "payments-provider", { latencyMs: 30 }),
        createEdge("checkout-api", "inventory-service", { latencyMs: 3 }),
        createEdge("inventory-service", "inventory-db", { latencyMs: 2 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "storefront-gateway", rps: 90 }],
      durationMs: 40000,
    },
    failures: [
      {
        id: "payments-outage",
        nodeId: "payments-provider",
        type: "unavailable",
        magnitude: 0,
        startAtMs: 8000,
        durationMs: 15000,
      },
    ],
    simulation: { seed: 31, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

const cascadingFailure: ScenarioSeed = {
  id: "example-cascading-failure",
  name: "Cascading Failure",
  description:
    "At t=10s the shared cache slows from ~1ms to ~5s. Catalog requests time out, clients retry, and the retry load reaches the database that was previously shielded by cache hits. The failure begins in one component and appears in four.",
  tags: ["failure", "cascade", "cache", "retries"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("loadbalancer", {
          id: "edge-lb",
          name: "Edge Load Balancer",
          capacity: 5000,
          latencyMs: 1,
          maxQueue: 2000,
          position: { x: 40, y: 260 },
        }),
        createNode("service", {
          id: "catalog-a",
          name: "Catalog Service A",
          capacity: 90,
          latencyMs: 15,
          maxQueue: 150,
          resilience: createResilience({
            retries: { enabled: true, maxAttempts: 3, backoffMs: 50 },
            timeout: { enabled: true, timeoutMs: 700 },
          }),
          position: { x: 300, y: 130 },
        }),
        createNode("service", {
          id: "catalog-b",
          name: "Catalog Service B",
          capacity: 90,
          latencyMs: 15,
          maxQueue: 150,
          resilience: createResilience({
            retries: { enabled: true, maxAttempts: 3, backoffMs: 50 },
            timeout: { enabled: true, timeoutMs: 700 },
          }),
          position: { x: 300, y: 390 },
        }),
        createNode("cache", {
          id: "catalog-cache",
          name: "Catalog Cache",
          capacity: 3000,
          latencyMs: 1,
          maxQueue: 500,
          resilience: { cache: { enabled: true, hitRate: 0.85, ttlMs: 60000 } },
          position: { x: 590, y: 260 },
        }),
        createNode("database", {
          id: "catalog-db",
          name: "Catalog DB",
          capacity: 160,
          latencyMs: 12,
          maxQueue: 100,
          position: { x: 870, y: 260 },
        }),
      ],
      edges: edges([
        createEdge("edge-lb", "catalog-a", { latencyMs: 2 }),
        createEdge("edge-lb", "catalog-b", { latencyMs: 2 }),
        createEdge("catalog-a", "catalog-cache", { latencyMs: 2 }),
        createEdge("catalog-b", "catalog-cache", { latencyMs: 2 }),
        createEdge("catalog-cache", "catalog-db", { latencyMs: 2 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "edge-lb", rps: 150 }],
      durationMs: 50000,
    },
    failures: [
      {
        id: "cache-slowness",
        nodeId: "catalog-cache",
        type: "latency",
        magnitude: 5000,
        startAtMs: 10000,
        durationMs: 20000,
      },
    ],
    simulation: { seed: 47, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

const resilientArchitecture: ScenarioSeed = {
  id: "example-resilient-architecture",
  name: "Resilient Orders Platform",
  description:
    "The same order path protected by timeouts, retries, a circuit breaker, a bulkhead, a read cache and admission rate limiting. During a database slowdown the strategies keep errors bounded, but retries and cache misses still add load. Compare it with its baseline using the resilience comparison.",
  tags: ["resilience", "comparison", "circuit-breaker", "timeout"],
  scenario: {
    version: 1,
    topology: {
      nodes: [
        createNode("gateway", {
          id: "api-gateway",
          name: "API Gateway",
          capacity: 1200,
          latencyMs: 2,
          maxQueue: 1000,
          resilience: {
            rateLimit: { enabled: true, maxRps: 200 },
            timeout: { enabled: true, timeoutMs: 1200 },
          },
          position: { x: 40, y: 240 },
        }),
        createNode("service", {
          id: "orders-service",
          name: "Orders Service",
          capacity: 220,
          latencyMs: 12,
          maxQueue: 400,
          resilience: createResilience({
            retries: { enabled: true, maxAttempts: 2, backoffMs: 50 },
            circuitBreaker: {
              enabled: true,
              failureThreshold: 10,
              windowMs: 5000,
              openMs: 6000,
              halfOpenMaxCalls: 2,
            },
            timeout: { enabled: true, timeoutMs: 800 },
            bulkhead: { enabled: true, maxConcurrent: 200 },
            cache: { enabled: true, hitRate: 0.35, ttlMs: 15000 },
          }),
          position: { x: 300, y: 240 },
        }),
        createNode("cache", {
          id: "orders-cache",
          name: "Orders Cache",
          capacity: 4000,
          latencyMs: 1,
          maxQueue: 1000,
          resilience: { cache: { enabled: true, hitRate: 0.8, ttlMs: 30000 } },
          position: { x: 560, y: 140 },
        }),
        createNode("database", {
          id: "orders-primary",
          name: "Orders Primary",
          capacity: 150,
          latencyMs: 8,
          maxQueue: 120,
          position: { x: 840, y: 100 },
        }),
        createNode("database", {
          id: "orders-replica",
          name: "Read Replica",
          capacity: 120,
          latencyMs: 10,
          maxQueue: 100,
          position: { x: 840, y: 340 },
        }),
      ],
      edges: edges([
        createEdge("api-gateway", "orders-service", { latencyMs: 2 }),
        createEdge("orders-service", "orders-cache", { latencyMs: 2 }),
        createEdge("orders-cache", "orders-primary", { latencyMs: 2 }),
        createEdge("orders-service", "orders-replica", { latencyMs: 4 }),
      ]),
    },
    traffic: {
      profile: "steady",
      sources: [{ nodeId: "api-gateway", rps: 140 }],
      durationMs: 45000,
    },
    failures: [
      {
        id: "primary-slowdown",
        nodeId: "orders-primary",
        type: "database-slowdown",
        magnitude: 180,
        startAtMs: 12000,
        durationMs: 12000,
      },
    ],
    simulation: { seed: 59, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 1500 },
  },
};

export const SCENARIO_EXAMPLES: ScenarioSeed[] = [
  threeService,
  databaseBottleneck,
  queueSaturation,
  externalOutage,
  cascadingFailure,
  resilientArchitecture,
];

export function getScenarioExample(id: string): ScenarioSeed | undefined {
  return SCENARIO_EXAMPLES.find((example) => example.id === id);
}

export const DEFAULT_EXAMPLE_ID = threeService.id;

export function createExampleScenario(id: string = DEFAULT_EXAMPLE_ID): ScenarioConfig {
  const example = getScenarioExample(id) ?? threeService;
  return structuredClone(example.scenario);
}
