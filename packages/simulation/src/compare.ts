import type { ScenarioConfig } from "@signalforge/shared";
import { createResilience } from "@signalforge/shared";
import { SimulationEngine } from "./engine.js";
import type { ResilienceComparison, SimulationSummary } from "./types.js";

export type ResilienceMode = "baseline" | "resilient";

function cloneScenario(scenario: ScenarioConfig): ScenarioConfig {
  return structuredClone(scenario);
}

/** Turn off every resilience mechanism, keeping topology, traffic and failures intact. */
export function disableResilience(scenario: ScenarioConfig): ScenarioConfig {
  const next = cloneScenario(scenario);
  for (const node of next.topology.nodes) {
    node.resilience = createResilience();
  }
  return next;
}

/**
 * Enable a conservative set of protections on every component.
 *
 * This preset is deliberately generic: timeouts, retries, circuit breakers,
 * bulkheads and caches are enabled with defaults derived from each node's
 * latency. It is a demonstration aid, not a recommendation for a real service.
 */
export function enableResilience(scenario: ScenarioConfig): ScenarioConfig {
  const next = cloneScenario(scenario);
  for (const node of next.topology.nodes) {
    const timeoutMs = Math.max(500, Math.round(node.latencyMs * 12 + 750));
    const isService = node.kind === "service" || node.kind === "gateway" || node.kind === "external";
    const isCache = node.kind === "cache";
    node.resilience = createResilience(node.resilience);
    if (isService) {
      node.resilience.retries = { enabled: true, maxAttempts: 3, backoffMs: 50 };
      node.resilience.circuitBreaker = {
        enabled: true,
        failureThreshold: 5,
        windowMs: 5000,
        openMs: 8000,
        halfOpenMaxCalls: 2,
      };
      node.resilience.bulkhead = {
        enabled: true,
        maxConcurrent: Math.max(20, Math.round(node.maxQueue * 0.5)),
      };
    }
    node.resilience.timeout = { enabled: true, timeoutMs };
    if (isCache) {
      node.resilience.cache = {
        enabled: true,
        hitRate: Math.max(node.resilience.cache.hitRate, 0.8),
        ttlMs: node.resilience.cache.ttlMs || 30000,
      };
    }
  }
  return next;
}

export function applyResilienceMode(scenario: ScenarioConfig, mode: ResilienceMode): ScenarioConfig {
  return mode === "resilient" ? enableResilience(scenario) : disableResilience(scenario);
}

function summarize(scenario: ScenarioConfig): SimulationSummary {
  const engine = new SimulationEngine(scenario);
  engine.start();
  while (engine.getStatus() === "running") engine.step();
  return engine.getSummary();
}

function relative(baseline: number, resilient: number): number | null {
  if (baseline === 0) return resilient === 0 ? 0 : null;
  return (resilient - baseline) / baseline;
}

/**
 * Compare a scenario against the same scenario with every strategy disabled.
 * Both runs use the same seed and failure schedule. The result is descriptive:
 * no strategy is guaranteed to improve every metric.
 */
export function compareResilience(scenario: ScenarioConfig): ResilienceComparison {
  const baseline = summarize(disableResilience(scenario));
  const resilient = summarize(enableResilience(scenario));
  const baselineMinutes = baseline.simTimeMs / 60000;
  const resilientMinutes = resilient.simTimeMs / 60000;
  const notes = [
    "Both runs use the same topology, traffic, failure schedule and random seed; only resilience settings differ.",
    "Retries can recover transient errors but multiply dependency attempts during an outage; check retry attempts and latency.",
    "Circuit breakers trade some failed requests for fast failure and lower dependency load while open.",
    "Caches reduce downstream demand but serve stale or cached data; the model does not simulate consistency.",
    "A preset is not guaranteed to improve reliability. Use the comparison to inspect the trade-offs.",
  ];
  return {
    baseline: { label: "Baseline (no resilience)", summary: baseline },
    resilient: { label: "Resilient preset (all strategies)", summary: resilient },
    deltas: {
      errorRate: resilient.errorRate - baseline.errorRate,
      errorRateRelative: relative(baseline.errorRate, resilient.errorRate),
      avgLatencyMs: resilient.avgLatencyMs - baseline.avgLatencyMs,
      p95LatencyMs: resilient.p95LatencyMs - baseline.p95LatencyMs,
      availability: resilient.availability - baseline.availability,
      successRps:
        resilientMinutes > 0 && baselineMinutes > 0
          ? resilient.totalSuccesses / (resilient.simTimeMs / 1000) -
            baseline.totalSuccesses / (baseline.simTimeMs / 1000)
          : 0,
    },
    notes,
  };
}
