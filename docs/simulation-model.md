# Simulation model

This document describes what the engine in `packages/simulation/src/engine.ts` actually computes. It is written for someone who needs to interpret a chart, reproduce a run or extend the model without reverse-engineering the source.

## Scope

SignalForge models a request path as a directed acyclic graph of components. Traffic enters at one or more sources, flows along dependency edges, consumes service capacity and may fail, queue, retry, time out or trip a circuit breaker. A run has a seed, a fixed time step, a duration, traffic profile and optional failures.

It is a **fluid queue model plus sampled request traversal**. The fluid pass integrates aggregate demand and queue depth for every node. The sampled pass routes a bounded number of individual requests to determine outcome and latency distributions. This keeps large topologies tractable while preserving the behavior that matters for reliability reasoning: saturation, cascades, retries and fast failure.

It is not a packet-level network simulator, a capacity planner for a specific runtime, or a benchmark of a real service. See [Limits](#limits) before treating a result as a prediction.

## Time

- A step is `simulation.stepMs`, clamped to 10–2000 ms. The UI exposes the configured value; the scenario schema also enforces it.
- `traffic.durationMs` is the simulated duration. The engine completes when `simTimeMs >= durationMs` after a step, so the final step may cross the boundary.
- Time is simulated only. `speed` in the browser or server changes the wall-clock rate at which steps are scheduled, never the step size or accumulated simulated time.
- The rolling telemetry window is `metricsWindowMs` (default 1000 ms), converted to a whole number of steps with `ceil(metricsWindowMs / stepMs)`.

## Randomness

The engine uses a single mulberry32 stream seeded by `simulation.seed`:

```text
state = (state + 0x6d2b79f5) mod 2^32
t = state
t = imul(t XOR (t >>> 15), t OR 1)
t = t XOR (t + imul(t XOR (t >>> 7), t OR 61))
u = ((t XOR (t >>> 14)) mod 2^32) / 2^32
```

All stochastic decisions use this one stream in a fixed order: arrival rounding, sample allocation, request traversal, jitter, edge failures, intrinsic failures, cache hits, overload rejection, retries and load-balancer selection. Changing the order of those calls changes the run even with the same seed. The benchmark and tests compare identical seeds and step sizes.

## One step

```text
step():
  t = simTimeMs
  applyFailures(t)             # activate/deactivate failures at this boundary
  factor = trafficFactor(t)    # steady, ramp or spike multiplier
  updateInfrastructure(dt, factor)  # fluid demand, queues, breaker/retry demand
  routeRequests(factor, dt)    # sampled requests and latency/outcome windows
  simTimeMs = t + dt
  applyFailures(simTimeMs)     # frame at t+dt reflects boundary changes
  commit totals and rolling windows
  build frame
  if simTimeMs >= duration: status = completed
```

Failures and clearing take effect at simulated boundaries. A failure that starts exactly at `t` affects the traffic processed for `[t, t+dt)`. A failure that ends exactly at `t+dt` is removed before the frame is built, so it does not appear active in the frame at that timestamp.

## Traffic

For a source with rate `rps`, the arrivals in a step are:

```text
raw = rps * factor * (stepMs / 1000) + carry
count = floor(raw)
carry = raw - count
```

The carry preserves fractional arrivals across steps, so a source at 0.5 requests/second with 100 ms steps does not disappear. `factor` is:

| Profile  | Factor                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------- |
| `steady` | `1`                                                                                                  |
| `ramp`   | `clamp(t / rampUpMs, 0, 1)`, with `rampUpMs` defaulting to `min(10 s, duration)` and at least 100 ms |
| `spike`  | `spikeMultiplier` while `t` is in `[spikeStartMs, spikeStartMs + spikeDurationMs)`, otherwise `1`    |

The sampled pass then chooses a budget:

```text
budget = min(simulation.sampleBudgetPerStep ?? 1500, totalArrivals)
weight = totalArrivals / budget
```

Each sampled request represents `weight` requests in the weighted counters. Allocations are proportional to arrivals, with floors and largest-remainder distribution of leftover budget. If `totalArrivals <= budget`, every request is sampled and `weight = 1`.

## Fluid demand and queues

The fluid pass visits nodes in topological order. Sources contribute `rps * factor`; every incoming dependency contributes its parent's outgoing flow. For each node:

```text
incoming = sourceRps + sum(parentOutgoing)
effective = rateLimit.enabled ? min(incoming, maxRps) : incoming
rejectRatio = incoming > 0 ? 1 - effective / incoming : 0

base = capacity * instances
service = down ? 0 : base * (1 - capacityLoss)

available = queue + effective * dtSeconds
overflow = max(0, available - maxQueue)
served = service > 0 ? min(available - overflow, service * dtSeconds) : 0
queue = available - overflow - served

utilization = service > 0 ? min(effective / service, 1) : (effective > 0 ? 1 : 0)
queueWaitMs = service > 0 ? min(120000, queue / service * 1000) : 0
```

`overflow` is the fraction of this step's arrivals that found the queue full and were dropped. It is stored in `droppedTotal` and drives `overloadRatio`, which the sampled pass uses as a rejection probability. A node with zero service capacity accumulates queued requests up to `maxQueue` and drops the rest.

### Downstream demand

After its queue update, a healthy, non-partitioned node propagates demand to each outgoing dependency:

```text
missFactor = cache.enabled ? 1 - hitRate : 1
outgoing = effective * missFactor
share = loadbalancer with outgoing edges ? 1 / edgeCount : 1
targetDemand += outgoing * callsPerRequest * share * retryMultiplier(edge)
```

`retryMultiplier` is 1 when retries are disabled or the previous frame's edge error rate is zero. Otherwise, with `p = clamp(previousEdgeErrorRate, 0, 0.95)` and `n = maxAttempts`:

```text
attempts = (1 - p^n) / (1 - p)
retryMultiplier = min(n, attempts)
```

The expected-attempts formula models the extra demand retries place on a dependency. Using the previous frame's edge error rate introduces a one-step feedback delay and keeps the fluid pass from depending on sampled outcomes that have not happened yet.

A down, partitioned or zero-service node does not propagate downstream demand. A load balancer divides demand evenly across its outgoing edges in the fluid pass; its sampled traversal picks one random edge per request.

## Sampled request traversal

The sampled pass starts at each traffic source, calls `invokeNode` and accumulates a client-level latency. Each node contributes:

```text
jitter = uniform(0.85, 1.15)
localLatency = (baseLatencyMs + injectedLatencyMs) * jitter + queueWaitMs
```

The order of checks at a node is:

1. Unknown node or depth > 64: fail in 1 ms (`unavailable` / `depth-limit`).
2. Down: fail in 1 ms (`unavailable`).
3. Service rate <= 0: fail in 1 ms (`overloaded`).
4. Fluid overflow fraction: fail with probability `overloadRatio` in 1 ms.
5. Rate limiter rejection: fail with probability `rejectRatio` in 1 ms (`rate-limited`).
6. Intrinsic failure probability: fail with `localLatency` (`intrinsic`).
7. Cache hit probability: succeed with `localLatency` and do **not** call dependencies.
8. Otherwise call dependencies and add their measured latencies. A failed dependency fails the node and short-circuits the remaining siblings for that request.

For a non-load-balancer, every outgoing edge is visited in order and `callsPerRequest` is sampled: floor it, then add one with probability equal to the fractional part. A load balancer selects one outgoing edge uniformly and ignores `callsPerRequest` (with a validation warning when it is not 1).

The traversal is depth-first and sequential, not a parallel fan-out. If edge A fails, edge B is not called for that sampled request. This is a deliberate simplification; it makes cascades easy to read but does not model request hedging or join semantics.

### Dependency calls

A call across an edge measures `edge.latencyMs + targetLatency`. Before invoking the target, the engine checks:

- **Circuit breaker.** If the caller's breaker for that edge is open, reject in 1 ms with `circuit-open`; this is not retried.
- **Bulkhead.** If the caller's bulkhead is enabled and the target queue is greater than `maxConcurrent`, reject in 1 ms with `bulkhead`; this is not retried.
- **Partition.** If either endpoint is partitioned, add `edge.latencyMs + 2000 ms` and fail with `partition`.
- **Link error.** With probability `edge.errorRate`, add `edge.latencyMs` and fail with `link`.

If the target returns and the caller's timeout is enabled, a measured latency greater than `timeoutMs` is replaced by a timeout result with latency exactly `timeoutMs`. The target's work and telemetry have already happened; the engine does not cancel it. That is intentional: a timeout is a caller-side observation, not a rollback.

`isRetryable` excludes `circuit-open`, `bulkhead` and `rate-limited`; all other errors, including timeout, link, partition and downstream failures, are eligible for retry.

## Resilience policies

### Retries

A caller with retries enabled gets up to `maxAttempts` (1–10) attempts per dependency call. Each retry after the first adds `backoffMs` to the caller-visible latency and increments the retry counter. The loop stops on success, on a non-retryable error, or after the last attempt. The returned latency includes every failed attempt and every backoff. Retries amplify demand in the fluid pass through `retryMultiplier`, so a retry storm can make a saturated dependency worse rather than better.

### Circuit breaker

Breakers are per directed edge (`caller → dependency`), configured on the caller. Failures are timestamped in simulated time. When the number of failures within `windowMs` reaches `failureThreshold`, the breaker opens:

- While open, calls are rejected immediately (1 ms, `circuit-open`) and are not retried.
- Once `openMs` has elapsed, the breaker enters `half-open` and allows at most `halfOpenMaxCalls` probes.
- A successful probe closes the breaker. A failure while half-open reopens it immediately.

`openBreakers` in telemetry counts non-closed outgoing edges for the node, not a system-wide unique set. Rejections are reported as `rejectedPerSec` on the edge and are not counted as edge calls.

### Timeout

The timeout is owned by the caller and applies to the whole measured dependency call (edge latency plus downstream work). When exceeded, the caller records the timeout latency and error and may retry. Since the target has already run, the target's call metrics still reflect the work. Timeout latency is not added on top of the target latency; it replaces the measured value.

### Bulkhead

The bulkhead is a queue-based admission proxy: if the target's current fluid queue exceeds `maxConcurrent`, the call is rejected. It is not a semaphore with in-flight request accounting, and the rejected call does not enqueue. This makes the policy cheap to evaluate but means a fast, high-latency target can be admitted even when many callers are waiting.

### Cache

On a cache-enabled node, a hit is sampled with probability `hitRate`. A hit succeeds at the node's local latency and skips all downstream calls. A miss behaves normally. `ttlMs` is stored in the scenario but the engine does not model expiry or coherence; only the hit rate affects behavior. A 100% hit rate is possible and produces a validation warning because it hides the dependency path.

### Rate limiting

A node's effective inbound rate is capped at `maxRps` in the fluid pass. The unsampled fraction becomes `rejectRatio`; sampled calls are rejected with that probability and marked `rate-limited` (not retried). This is a node-level arrival cap, not a token bucket with bursts.

### Load balancing

A `loadbalancer` node splits fluid demand evenly across outgoing edges and, in the sampled pass, selects one edge uniformly per request. It is not health-aware and does not retry a different target after a failure. The configured fan-out is ignored for load-balancer edges during sampling.

## Failures

Failures are `{ nodeId, type, magnitude, startAtMs, durationMs }`. `durationMs: null` stays active until cleared or the run ends. A runtime injection gets an ID, starts at the current simulated time and can be cleared individually. Multiple active failures on the same node accumulate where the type allows it.

| Type                | Magnitude    | Effect                                                                                                                                                  |
| ------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unavailable`       | ignored      | Node is down: queue cleared, service rate 0, calls fail in 1 ms.                                                                                        |
| `external-failure`  | ignored      | Same effect as `unavailable`; intended for external services.                                                                                           |
| `latency`           | milliseconds | Adds `magnitude` to the node's sampled processing latency.                                                                                              |
| `database-slowdown` | milliseconds | Same as `latency`; intended for databases.                                                                                                              |
| `capacity`          | fraction 0–1 | Removes that fraction of `capacity * instances`; queue/overflow react immediately.                                                                      |
| `partition`         | ignored      | Dependency calls with either endpoint partitioned fail after `edge.latencyMs + 2000 ms`; the node is marked failed. Direct local work is not cancelled. |
| `queue-saturation`  | fraction 0–1 | Fills the node's queue to `fraction * maxQueue` once when the failure activates; normal service drains it afterward.                                    |

Added latency is applied only to the sampled request path. It does not reduce the configured service rate, so a latency injection alone does not make the fluid queue grow; capacity failures are the mechanism for that. This distinction is visible in the UI: latency raises request latencies, while capacity or queue saturation raises queue depth and drops.

A failure on a node marks it `directlyFailed`. Downstream callers can still fail because their dependency failed, so their error rates include propagated failures even when they themselves are healthy.

## Telemetry

A frame is built from the rolling window after every step. With `windowSeconds = windowSteps * stepMs / 1000`:

- `requestsPerSec = weighted requests / windowSeconds`; successes and failures use the same weighting.
- `errorRate = failures / requests`, `availability = 1 - errorRate`. These are client-level outcomes for the sampled roots, not node-local rates.
- `latencyAvgMs` is the arithmetic mean of sampled client latencies. `latencyP95Ms` is nearest-rank: sort ascending, take index `ceil(0.95 * n) - 1`.
- `queueDepth` is the sum of current fluid queues. `utilizationAvg` averages utilization over nodes with nonzero effective demand.
- `openBreakers` counts non-closed outgoing breakers across nodes. `retryAttemptsPerSec` is weighted retry attempts divided by the window.
- At node level, `callsPerSec`, `successPerSec` and `errorPerSec` are weighted sampled call counts. `errorRate` includes failures propagated from dependencies. Node latency includes accepted downstream latency; a node's own cache hit does not include dependencies.
- `droppedTotal` is cumulative fluid overflow for that node. `directlyFailed` is true only for a node targeted by an active failure.

Node status thresholds are:

| Status     | Condition                                                                  |
| ---------- | -------------------------------------------------------------------------- |
| `failed`   | down, partitioned, zero service, overflow > 1%, or queue ≥ 95% of capacity |
| `degraded` | utilization ≥ 75%, queue ≥ 50%, injected latency > 0, or capacity loss > 0 |
| `healthy`  | none of the above                                                          |

Latency samples are not weighted; a high-volume source and a low-volume source contribute one sample each if both are sampled. The P95 is therefore a distribution over sampled requests, not a mathematically weighted population percentile. For runs with more than 200,000 stored summary latencies, the cumulative reservoir halves itself by keeping even indices, so the summary P95 becomes an approximation. Use the rolling frames for short-window behavior.

The engine retains at most 2,000 events. The UI keeps at most 240 telemetry frames and 500 events; the API snapshot returns the engine's retained events. These are presentation limits, not simulation limits.

## Validation and limits

Semantic validation rejects:

- duplicate node, edge or traffic-source IDs;
- unknown edge endpoints or failure targets;
- self-loops and duplicate directed edges;
- empty or zero-rate traffic, and traffic sources that point at nothing;
- graph cycles, with the cycle path in the error;
- more than 500 nodes, 2,000 edges, 50 traffic sources or 100 failures;
- invalid ranges for capacity, queues, retries, breakers, timeouts, bulkheads, caches and rate limits;
- sample budgets outside 100–20,000 and steps outside 10–2,000 ms.

Warnings flag unreachable nodes, dependency chains longer than 32 hops, a 100% cache hit rate, high intrinsic failure rates, type/kind mismatches and failures scheduled after the run ends. Depth 64 is a hard runtime guard even when validation only warns.

## Determinism and replay

Given the same scenario object (including seed and `stepMs`), the same sequence of `step()` calls produces the same frames and summary. Speed only changes scheduling; rendering does not call the engine. To replay a run:

```js
import { SimulationEngine } from "@signalforge/simulation";

const engine = new SimulationEngine(scenario);
engine.start();
while (engine.getStatus() === "running") engine.step();
const summary = engine.getSummary();
```

Runtime failure injection is deterministic only if injected at the same simulated time. Capturing a finished scenario's `failures` and replaying it headlessly is the reproducible option.

## Limits

- **DAG only.** Feedback loops are rejected. Real systems can have cyclic calls; model them as separate scenarios or with explicit retry/backoff edges.
- **Two coupled approximations.** Queue depth comes from the fluid pass; outcomes and latencies come from sampled requests. They share capacity and queue state but are not a single discrete-event queue.
- **No request cancellation.** A timeout changes the caller's observation, not work already admitted downstream.
- **No parallel fan-out.** A sampled request calls dependencies sequentially and stops at the first error.
- **Cache TTL is not modeled.** Only hit rate changes behavior.
- **Bulkhead is queue-based.** It does not track in-flight concurrency exactly.
- **Load balancing is uniform.** No health checks, least-connections or zone awareness.
- **No autoscaling, connection pools, priorities or multi-region topology.**
- **Latency injection does not slow the fluid service rate.** It affects sampled latency only.
- **Cross-platform determinism is implementation-level.** JavaScript floating-point behavior is stable in practice, but this is not a bit-for-bit formal guarantee across every engine.
- **The benchmark measures engine CPU, not browser rendering or network streaming.** See [Benchmark](../README.md#benchmark).

These limits are intentional for a teaching and design tool. They are the first place to look when a result disagrees with production.
