import type { ScenarioConfig, ValidationIssue } from "@signalforge/shared";
import { buildGraph, longestPathLength, type GraphIndex } from "./graph.js";

const MAX_NODES = 500;
const MAX_EDGES = 2000;
const MAX_SAMPLE_BUDGET = 20_000;

function issue(
  severity: ValidationIssue["severity"],
  code: string,
  message: string,
  path: string,
  extra: { nodeId?: string; edgeId?: string } = {},
): ValidationIssue {
  return { severity, code, message, path, ...extra };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Structural and semantic validation. Never mutates the scenario. */
export function validateScenario(scenario: ScenarioConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!scenario || typeof scenario !== "object") {
    return [issue("error", "SCENARIO_REQUIRED", "Scenario must be an object", "(root)")];
  }

  if (scenario.version !== 1) {
    issues.push(issue("error", "SCENARIO_VERSION", "Scenario version must be 1", "version"));
  }

  const nodes = scenario.topology?.nodes ?? [];
  const edges = scenario.topology?.edges ?? [];

  if (nodes.length === 0) {
    issues.push(
      issue(
        "error",
        "TOPOLOGY_EMPTY",
        "Add at least one component before running a simulation",
        "topology.nodes",
      ),
    );
  }
  if (nodes.length > MAX_NODES) {
    issues.push(
      issue(
        "error",
        "TOPOLOGY_TOO_LARGE",
        `Topologies are limited to ${MAX_NODES} components`,
        "topology.nodes",
      ),
    );
  }
  if (edges.length > MAX_EDGES) {
    issues.push(
      issue(
        "error",
        "EDGES_TOO_LARGE",
        `Topologies are limited to ${MAX_EDGES} dependencies`,
        "topology.edges",
      ),
    );
  }

  const nodeIds = new Set<string>();
  nodes.forEach((node, index) => {
    const path = `topology.nodes[${index}]`;
    if (!node.id || typeof node.id !== "string") {
      issues.push(issue("error", "NODE_ID_REQUIRED", "Every component needs an id", path));
    } else if (nodeIds.has(node.id)) {
      issues.push(
        issue("error", "NODE_ID_DUPLICATE", `Duplicate component id "${node.id}"`, `${path}.id`, {
          nodeId: node.id,
        }),
      );
    } else {
      nodeIds.add(node.id);
    }
    if (!node.name || !node.name.trim()) {
      issues.push(
        issue("error", "NODE_NAME_REQUIRED", "Every component needs a name", `${path}.name`, {
          nodeId: node.id,
        }),
      );
    }
    if (!isFiniteNumber(node.capacity) || node.capacity <= 0) {
      issues.push(
        issue(
          "error",
          "NODE_CAPACITY",
          "Capacity must be greater than 0 requests/second",
          `${path}.capacity`,
          { nodeId: node.id },
        ),
      );
    }
    if (!Number.isInteger(node.instances) || node.instances < 1 || node.instances > 100) {
      issues.push(
        issue(
          "error",
          "NODE_INSTANCES",
          "Instances must be a whole number between 1 and 100",
          `${path}.instances`,
          { nodeId: node.id },
        ),
      );
    }
    if (!isFiniteNumber(node.latencyMs) || node.latencyMs < 0) {
      issues.push(
        issue("error", "NODE_LATENCY", "Base latency must be zero or greater", `${path}.latencyMs`, {
          nodeId: node.id,
        }),
      );
    }
    if (
      !isFiniteNumber(node.failureProbability) ||
      node.failureProbability < 0 ||
      node.failureProbability > 1
    ) {
      issues.push(
        issue(
          "error",
          "NODE_FAILURE_PROBABILITY",
          "Failure probability must be between 0 and 1",
          `${path}.failureProbability`,
          { nodeId: node.id },
        ),
      );
    } else if (node.failureProbability > 0.5) {
      issues.push(
        issue(
          "warning",
          "NODE_HIGH_FAILURE_RATE",
          "Intrinsic failure probability above 50% makes the component unstable by design",
          `${path}.failureProbability`,
          { nodeId: node.id },
        ),
      );
    }
    if (!isFiniteNumber(node.maxQueue) || node.maxQueue < 1) {
      issues.push(
        issue("error", "NODE_QUEUE", "Queue capacity must be at least 1", `${path}.maxQueue`, {
          nodeId: node.id,
        }),
      );
    }
    if (node.resilience) {
      const { retries, circuitBreaker, timeout, bulkhead, cache, rateLimit } = node.resilience;
      if (retries.enabled && (retries.maxAttempts < 1 || retries.maxAttempts > 10)) {
        issues.push(
          issue(
            "error",
            "RETRY_ATTEMPTS",
            "Retries must allow between 1 and 10 attempts",
            `${path}.resilience.retries`,
            { nodeId: node.id },
          ),
        );
      }
      if (circuitBreaker.enabled && (circuitBreaker.failureThreshold < 1 || circuitBreaker.openMs <= 0)) {
        issues.push(
          issue(
            "error",
            "BREAKER_CONFIG",
            "Circuit breaker needs a positive failure threshold and open duration",
            `${path}.resilience.circuitBreaker`,
            { nodeId: node.id },
          ),
        );
      }
      if (timeout.enabled && timeout.timeoutMs <= 0) {
        issues.push(
          issue(
            "error",
            "TIMEOUT_CONFIG",
            "Timeout must be greater than zero",
            `${path}.resilience.timeout`,
            { nodeId: node.id },
          ),
        );
      }
      if (bulkhead.enabled && bulkhead.maxConcurrent < 1) {
        issues.push(
          issue(
            "error",
            "BULKHEAD_CONFIG",
            "Bulkhead concurrency must be at least 1",
            `${path}.resilience.bulkhead`,
            { nodeId: node.id },
          ),
        );
      }
      if (cache.enabled && (cache.hitRate < 0 || cache.hitRate > 1)) {
        issues.push(
          issue(
            "error",
            "CACHE_HIT_RATE",
            "Cache hit rate must be between 0 and 1",
            `${path}.resilience.cache`,
            { nodeId: node.id },
          ),
        );
      }
      if (rateLimit.enabled && rateLimit.maxRps <= 0) {
        issues.push(
          issue(
            "error",
            "RATE_LIMIT_CONFIG",
            "Rate limit must be greater than zero",
            `${path}.resilience.rateLimit`,
            { nodeId: node.id },
          ),
        );
      }
      if (cache.enabled && cache.hitRate >= 1) {
        issues.push(
          issue(
            "warning",
            "CACHE_TOTAL_HIT",
            "A 100% cache hit rate hides all downstream dependencies; that is usually not the behavior you want to test",
            `${path}.resilience.cache`,
            { nodeId: node.id },
          ),
        );
      }
    }
  });

  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  edges.forEach((edge, index) => {
    const path = `topology.edges[${index}]`;
    if (!edge.id) {
      issues.push(issue("error", "EDGE_ID_REQUIRED", "Every dependency needs an id", path));
    } else if (edgeIds.has(edge.id)) {
      issues.push(
        issue("error", "EDGE_ID_DUPLICATE", `Duplicate dependency id "${edge.id}"`, `${path}.id`, {
          edgeId: edge.id,
        }),
      );
    } else {
      edgeIds.add(edge.id);
    }
    if (!nodeIds.has(edge.source)) {
      issues.push(
        issue(
          "error",
          "EDGE_SOURCE_UNKNOWN",
          `Dependency source "${edge.source}" does not exist`,
          `${path}.source`,
          { edgeId: edge.id },
        ),
      );
    }
    if (!nodeIds.has(edge.target)) {
      issues.push(
        issue(
          "error",
          "EDGE_TARGET_UNKNOWN",
          `Dependency target "${edge.target}" does not exist`,
          `${path}.target`,
          { edgeId: edge.id },
        ),
      );
    }
    if (edge.source === edge.target) {
      issues.push(
        issue("error", "EDGE_SELF_LOOP", "A component cannot depend on itself", path, { edgeId: edge.id }),
      );
    }
    const pair = `${edge.source}->${edge.target}`;
    if (edgePairs.has(pair)) {
      issues.push(
        issue(
          "error",
          "EDGE_DUPLICATE",
          `There is already a dependency from "${edge.source}" to "${edge.target}"`,
          path,
          { edgeId: edge.id },
        ),
      );
    } else {
      edgePairs.add(pair);
    }
    if (!isFiniteNumber(edge.latencyMs) || edge.latencyMs < 0) {
      issues.push(
        issue("error", "EDGE_LATENCY", "Network latency must be zero or greater", `${path}.latencyMs`, {
          edgeId: edge.id,
        }),
      );
    }
    if (!isFiniteNumber(edge.errorRate) || edge.errorRate < 0 || edge.errorRate > 1) {
      issues.push(
        issue("error", "EDGE_ERROR_RATE", "Link error rate must be between 0 and 1", `${path}.errorRate`, {
          edgeId: edge.id,
        }),
      );
    }
    if (!isFiniteNumber(edge.callsPerRequest) || edge.callsPerRequest < 0.1 || edge.callsPerRequest > 10) {
      issues.push(
        issue(
          "error",
          "EDGE_FANOUT",
          "Calls per request must be between 0.1 and 10",
          `${path}.callsPerRequest`,
          { edgeId: edge.id },
        ),
      );
    }
    const sourceNode = nodes.find((node) => node.id === edge.source);
    if (sourceNode?.kind === "loadbalancer" && Math.abs(edge.callsPerRequest - 1) > 0.001) {
      issues.push(
        issue(
          "warning",
          "LB_FANOUT",
          "Load balancers distribute one request per target; calls per request is ignored for this edge during request sampling",
          `${path}.callsPerRequest`,
          { edgeId: edge.id },
        ),
      );
    }
  });

  const traffic = scenario.traffic;
  const sources = traffic?.sources ?? [];
  if (sources.length === 0) {
    issues.push(
      issue("error", "TRAFFIC_NO_SOURCE", "Select at least one traffic entry point", "traffic.sources"),
    );
  }
  const sourceIds = new Set<string>();
  sources.forEach((source, index) => {
    if (!nodeIds.has(source.nodeId)) {
      issues.push(
        issue(
          "error",
          "TRAFFIC_UNKNOWN_TARGET",
          `Traffic targets unknown component "${source.nodeId}"`,
          `traffic.sources[${index}].nodeId`,
          { nodeId: source.nodeId },
        ),
      );
    }
    if (sourceIds.has(source.nodeId)) {
      issues.push(
        issue(
          "error",
          "TRAFFIC_DUPLICATE_SOURCE",
          `Traffic is already defined for "${source.nodeId}"`,
          `traffic.sources[${index}]`,
          { nodeId: source.nodeId },
        ),
      );
    }
    sourceIds.add(source.nodeId);
    if (!isFiniteNumber(source.rps) || source.rps < 0) {
      issues.push(
        issue(
          "error",
          "TRAFFIC_RPS",
          "Arrival rate must be zero or greater",
          `traffic.sources[${index}].rps`,
          { nodeId: source.nodeId },
        ),
      );
    }
  });
  const totalRps = sources.reduce((sum, source) => sum + (isFiniteNumber(source.rps) ? source.rps : 0), 0);
  if (sources.length > 0 && totalRps <= 0) {
    issues.push(
      issue(
        "error",
        "TRAFFIC_ZERO",
        "At least one traffic source must send more than 0 requests/second",
        "traffic.sources",
      ),
    );
  }
  if (!isFiniteNumber(traffic?.durationMs) || traffic.durationMs < 1000) {
    issues.push(
      issue(
        "error",
        "TRAFFIC_DURATION",
        "Simulation duration must be at least one second",
        "traffic.durationMs",
      ),
    );
  }

  const simulation = scenario.simulation;
  if (!simulation || !Number.isInteger(simulation.seed) || simulation.seed < 0) {
    issues.push(issue("error", "SIM_SEED", "Seed must be a non-negative integer", "simulation.seed"));
  }
  if (
    !simulation ||
    !Number.isFinite(simulation.stepMs) ||
    simulation.stepMs < 10 ||
    simulation.stepMs > 2000
  ) {
    issues.push(
      issue("error", "SIM_STEP", "Simulation step must be between 10ms and 2000ms", "simulation.stepMs"),
    );
  }
  if (
    simulation?.sampleBudgetPerStep !== undefined &&
    (simulation.sampleBudgetPerStep < 100 || simulation.sampleBudgetPerStep > MAX_SAMPLE_BUDGET)
  ) {
    issues.push(
      issue(
        "error",
        "SIM_SAMPLE_BUDGET",
        `Sample budget must be between 100 and ${MAX_SAMPLE_BUDGET}`,
        "simulation.sampleBudgetPerStep",
      ),
    );
  }

  (scenario.failures ?? []).forEach((failure, index) => {
    const path = `failures[${index}]`;
    if (!nodeIds.has(failure.nodeId)) {
      issues.push(
        issue(
          "error",
          "FAILURE_UNKNOWN_NODE",
          `Failure targets unknown component "${failure.nodeId}"`,
          `${path}.nodeId`,
          { nodeId: failure.nodeId },
        ),
      );
    }
    if (failure.startAtMs < 0) {
      issues.push(
        issue("error", "FAILURE_START", "Failure start time cannot be negative", `${path}.startAtMs`, {
          nodeId: failure.nodeId,
        }),
      );
    }
    if (failure.durationMs !== null && failure.durationMs < 100) {
      issues.push(
        issue(
          "error",
          "FAILURE_DURATION",
          "Failure duration must be at least 100ms or null for persistent",
          `${path}.durationMs`,
          { nodeId: failure.nodeId },
        ),
      );
    }
    if (failure.type === "capacity" && (failure.magnitude < 0 || failure.magnitude > 1)) {
      issues.push(
        issue(
          "error",
          "FAILURE_CAPACITY_MAGNITUDE",
          "Capacity failures use a fraction between 0 and 1",
          `${path}.magnitude`,
          { nodeId: failure.nodeId },
        ),
      );
    }
    if (failure.type === "queue-saturation" && (failure.magnitude < 0 || failure.magnitude > 1)) {
      issues.push(
        issue(
          "error",
          "FAILURE_QUEUE_MAGNITUDE",
          "Queue saturation uses a fill fraction between 0 and 1",
          `${path}.magnitude`,
          { nodeId: failure.nodeId },
        ),
      );
    }
    if ((failure.type === "latency" || failure.type === "database-slowdown") && failure.magnitude < 0) {
      issues.push(
        issue(
          "error",
          "FAILURE_LATENCY_MAGNITUDE",
          "Latency injections use a non-negative number of milliseconds",
          `${path}.magnitude`,
          { nodeId: failure.nodeId },
        ),
      );
    }
    const target = nodes.find((node) => node.id === failure.nodeId);
    if (target) {
      if (failure.type === "database-slowdown" && target.kind !== "database") {
        issues.push(
          issue(
            "warning",
            "FAILURE_DB_KIND",
            "Database slowdown is usually applied to a database component",
            path,
            { nodeId: failure.nodeId },
          ),
        );
      }
      if (failure.type === "external-failure" && target.kind !== "external") {
        issues.push(
          issue(
            "warning",
            "FAILURE_EXTERNAL_KIND",
            "External failure is usually applied to an external service",
            path,
            { nodeId: failure.nodeId },
          ),
        );
      }
      if (failure.type === "queue-saturation" && target.kind !== "queue") {
        issues.push(
          issue(
            "warning",
            "FAILURE_QUEUE_KIND",
            "Queue saturation is usually applied to a message queue",
            path,
            { nodeId: failure.nodeId },
          ),
        );
      }
    }
    if (traffic?.durationMs && failure.startAtMs >= traffic.durationMs) {
      issues.push(
        issue(
          "warning",
          "FAILURE_AFTER_DURATION",
          "This failure starts after the simulation ends and will never activate",
          `${path}.startAtMs`,
          { nodeId: failure.nodeId },
        ),
      );
    }
  });

  let graph: GraphIndex | null = null;
  try {
    graph = buildGraph(scenario.topology ?? { nodes: [], edges: [] });
  } catch (error) {
    issues.push(
      issue("error", "GRAPH_INVALID", error instanceof Error ? error.message : "Invalid graph", "topology"),
    );
  }

  if (graph?.cycle) {
    const names = graph.cycle.map((id) => nodes.find((node) => node.id === id)?.name ?? id);
    issues.push(
      issue(
        "error",
        "DEPENDENCY_CYCLE",
        `Dependency cycle detected: ${names.join(" → ")}. SignalForge requires an acyclic graph because request flow would otherwise be unbounded.`,
        "topology.edges",
      ),
    );
  }

  if (graph && graph.order.length > 0 && totalRps > 0) {
    const reachable = new Set<string>();
    const queue = sources.filter((source) => nodeIds.has(source.nodeId)).map((source) => source.nodeId);
    for (const id of queue) reachable.add(id);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const id = queue[cursor];
      if (!id) continue;
      for (const edge of graph.outgoing.get(id) ?? []) {
        if (!reachable.has(edge.target)) {
          reachable.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
    for (const node of nodes) {
      if (!reachable.has(node.id)) {
        issues.push(
          issue(
            "warning",
            "NODE_UNREACHABLE",
            `"${node.name}" is not reachable from any traffic source`,
            `topology.nodes`,
            { nodeId: node.id },
          ),
        );
      }
    }
    if (graph.order.length < nodes.length) {
      // The cycle error above is sufficient; avoid duplicate unreachable warnings.
    } else if (longestPathLength(graph) > 32) {
      issues.push(
        issue(
          "warning",
          "DEPENDENCY_DEPTH",
          "This dependency chain is deeper than 32 hops; the simulator bounds request traversal to 64 hops",
          "topology.edges",
        ),
      );
    }
  }

  return issues;
}

export function hasErrors(issues: readonly ValidationIssue[]): boolean {
  return issues.some((entry) => entry.severity === "error");
}

export class SimulationValidationError extends Error {
  readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[]) {
    const errors = issues.filter((entry) => entry.severity === "error");
    super(`Invalid scenario: ${errors.map((entry) => entry.message).join("; ")}`);
    this.name = "SimulationValidationError";
    this.issues = issues;
  }
}
