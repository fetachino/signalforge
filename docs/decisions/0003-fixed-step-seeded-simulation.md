# ADR-003: Fixed-step seeded simulation

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

Telemetry must be reproducible and explainable. A simulation advanced by `requestAnimationFrame` or by variable wall-clock deltas would produce different results on a fast machine, a throttled tab or a CI runner. That makes screenshots, tests and comparisons unreliable.

## Decision

The engine advances in fixed `stepMs` increments (10–2000 ms) and uses one mulberry32 PRNG seeded from the scenario. The browser worker and server scheduler both accumulate elapsed real time and call `step()` a whole number of times. Rendering only reads completed frames.

The numerical model uses a fluid queue pass plus a bounded sampled request traversal, both documented in `docs/simulation-model.md`.

## Alternatives considered

- **Variable `dt` from wall clock.** Natural for animation, but not reproducible and unstable across frame rates.
- **Event-driven discrete simulation.** More precise for individual requests, but materially more complex and slower for 500-node topologies; it would not fit the scope.
- **Pure analytical model.** Fast but cannot show retries, breaker transitions, sampling variance or cascades at the request level.

## Consequences

- Results depend on the chosen step size; changing it changes the integration. The UI exposes this rather than hiding it.
- `speed` changes only wall-clock pacing, not the simulated sequence.
- The model is deterministic for the same implementation, scenario and sequence of injected events; runtime injection timing is inherently a user action.
- Tests can run headlessly with `runToEnd()` and compare summaries exactly.
