# ADR-001: Local-first simulation with an optional server

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

The tool must be useful immediately after opening it, without requiring PostgreSQL, Redis or a backend deployment. It must also support saved scenarios and multi-client telemetry for a more realistic demo. Running the simulation only on the server would make local use depend on a process; running it only in the browser would make persistence and WebSocket transport impossible to demonstrate honestly.

## Decision

Ship one simulation package and two execution hosts:

- The browser runs the engine in a Web Worker (`apps/web/src/lib/simulation-worker.js`).
- The API runs the same engine in `SimulationManager` and streams frames over Socket.IO.

The React UI talks to either host through clients with the same method surface. The engine is never duplicated or reimplemented for charts.

## Alternatives considered

- **Server-only.** Simple persistence and telemetry, but the app is useless without a running API and cannot be hosted as a static demo.
- **Browser-only.** Excellent offline story, but no real WebSocket path, no database persistence and no second client viewing a live run.
- **A separate lightweight engine in the UI.** Rejected: duplicated math drifts immediately and the charts stop matching the server.

## Consequences

- Local mode needs no database or network. Server mode requires Node and SQLite.
- The engine must remain free of DOM and Node APIs; it does.
- The two schedulers have different timing, but both advance fixed steps, so results for the same scenario and step sequence match.
- Packaging must include a browser-safe build and a Node-safe build of the same ESM package.
