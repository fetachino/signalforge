# Architecture

SignalForge is a local-first reliability lab. The same simulation package runs in a browser Web Worker, in a headless Node process, or behind the Fastify API; the UI never re-implements the simulation for display.

## Design goals

- **Real, inspectable behavior.** Every number in the UI comes from the engine, not from a canned dashboard fixture.
- **Deterministic runs.** The same scenario and seed produce the same sequence of simulation steps. Wall-clock speed and rendering frequency are separate concerns.
- **Local first.** The editor and simulator work with no backend. The server adds persistence, shareable runs and Socket.IO streaming.
- **Small trusted surface.** Scenario configuration is validated twice: by a shared Zod schema and by semantic graph validation before an engine is constructed.
- **Debuggable boundaries.** The shared contracts, the engine, the API and the browser app are separate packages with no circular runtime dependencies.

## Runtime view

```mermaid
flowchart LR
  subgraph Browser[apps/web]
    UI[React UI] --> Stores[Zustand stores]
    Stores --> LocalClient[LocalSimulationClient]
    LocalClient --> Worker[Simulation Web Worker]
    Worker --> Engine1[@signalforge/simulation]
    Stores --> ServerClient[ServerSimulationClient]
    CompareWorker[Compare Web Worker] --> Compare[compareResilience]
  end

  subgraph Node[apps/server]
    API[Fastify REST API] --> Manager[SimulationManager]
    Socket[Socket.IO] --> Manager
    Manager --> Engine2[@signalforge/simulation]
    API --> Repo[ScenarioRepository]
    Repo --> SQLite[(SQLite WAL)]
  end

  ServerClient <-->|REST + Socket.IO| API
  Engine1 --> Shared[@signalforge/shared]
  Engine2 --> Shared
  UI --> Shared
```

The browser and server are two execution hosts for one engine, not two implementations. The shared package contains the scenario types, Zod schemas, defaults, examples and API contracts. The simulation package contains graph construction, validation, the PRNG, the engine, comparison helpers and benchmark code.

## Package boundaries

| Path                  | Language               | Responsibility                                                                                       | Must not depend on             |
| --------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------ |
| `packages/shared`     | TypeScript             | Types, Zod schemas, defaults, six examples, API envelopes, edge ID hashing                           | React, Fastify, DOM, Node APIs |
| `packages/simulation` | TypeScript             | Graph index, cycle detection, validation, mulberry32 PRNG, `SimulationEngine`, resilience comparison | React, DOM, Fastify, SQLite    |
| `apps/web`            | JavaScript / JSX (ESM) | React Flow editor, inspector, telemetry dock, local/server clients, workers, stores                  | Server internals               |
| `apps/server`         | JavaScript (ESM)       | Fastify routes, Socket.IO rooms, run scheduler, SQLite repository, static hosting                    | Browser globals                |

TypeScript is used where the contracts and numerical model benefit from static checking. The application layer is JavaScript with JSX because the UI is mostly data flow and rendering; Vitest and Playwright cover it. Both apps consume the compiled `dist` output of the TypeScript packages through npm workspaces.

## Browser execution path

1. The scenario store holds the current `ScenarioConfig`. Edits update the graph and run semantic validation through `validateScenario`.
2. `LocalSimulationClient` creates `simulation-worker.js` as a module worker. The scenario is posted with `structuredClone` semantics; the worker constructs its own engine.
3. The worker runs a 50 ms interval. On each tick it accumulates `elapsed * speed` and advances zero or more fixed `stepMs` steps. A 200-step guard prevents a throttled tab from freezing the worker indefinitely.
4. The worker posts `snapshot`, `telemetry`, `events`, `state`, `completed`, `failure`, `failure-cleared` and `error` messages. The simulation store keeps a bounded frame/event history for the charts and event log.
5. `server-client.js` implements the same client-shaped interface with REST calls and Socket.IO events, so the UI can switch between local and server execution without a separate page.

The engine is cloned per run. Editing the canvas during a run does not mutate the running engine's scenario; the UI starts a fresh run to apply topology changes.

## Server execution path

`apps/server/src/app.js` builds a Fastify instance with:

- JSON body limit of 2 MiB, Helmet CSP, CORS restricted to `WEB_ORIGIN`, and a global rate limit of 600 requests per minute.
- `ScenarioRepository` over a SQLite database opened with WAL mode, a 5 second busy timeout and versioned migrations.
- `SimulationManager`, which keeps active runs in memory and ticks each run on a `SIM_TICK_MS` interval.
- REST routes for scenarios, simulations, failure injection and resilience comparison.
- A Socket.IO server that broadcasts run state, telemetry frames, events and errors.

### Run lifecycle

1. `POST /api/simulations` resolves either a stored `scenarioId` or an inline `scenario`. It validates the scenario and returns 422 for semantic errors.
2. `SimulationManager.start()` constructs an engine, starts it, advances one step and stores the run. The maximum is six active runs.
3. The scheduler accumulates `elapsedMs * speed`, advances whole `stepMs` increments (at most 1000 steps per tick), and broadcasts the latest frame at most every `SIM_BROADCAST_MS`.
4. Pause and resume stop/restart the engine state; stop is terminal. Completed, stopped and failed runs are retained for 30 minutes, up to 50 retained runs.
5. Failure injection is allowed while running or paused; clearing a failure is immediate at the current simulated time.

Runs are process-local. Restarting the API loses active runs; saved scenarios remain in SQLite.

### Socket.IO events

Clients join a room named after the run ID. Server-to-client events are `simulation:state`, `simulation:telemetry`, `simulation:event`, `simulation:snapshot`, `simulation:error` and `server:notice`. Client-to-server commands are `simulation:start`, `simulation:attach`, `simulation:pause`, `simulation:resume`, `simulation:stop`, `simulation:failure` and `simulation:clear-failure`; commands accept optional acknowledgements. The contracts are in `packages/shared/src/api-types.ts`.

See [API reference](api.md) for request and response shapes.

## Persistence

```sql
CREATE TABLE scenarios (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  config TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

The scenario itself is stored as validated JSON in `config`; list and detail responses parse it back into a `ScenarioConfig`. A `schema_migrations` table tracks applied migrations. The six bundled examples are generated from `packages/shared/src/examples.ts` on every request and are never written to SQLite, which is why they are read-only and always current after an upgrade. `npm run seed` adds one editable starter scenario.

SQLite is deliberate. SignalForge is a single-tenant local tool with one API process; a WAL database is enough for scenario persistence without asking the user to run PostgreSQL or Prisma. The trade-off is documented in [ADR-002](decisions/0002-sqlite-persistence.md).

## Validation and error contract

Scenario validation has two layers:

1. **Schema validation.** `scenarioConfigSchema` in `packages/shared/src/schemas.ts` enforces types, ranges, required fields, maximum collection sizes and strict objects.
2. **Semantic validation.** `validateScenario()` in `packages/simulation/src/validation.ts` checks duplicate IDs, unknown endpoints, self-loops, duplicate edges, traffic sources, failure targets, limits and dependency cycles. `buildGraph()` performs Kahn topological sorting; a cycle produces `DEPENDENCY_CYCLE` with the path and is rejected before a run starts.

Errors use one envelope in every route:

```json
{ "error": { "code": "SIMULATION_INVALID", "message": "...", "details": { "issues": [] } } }
```

HTTP statuses are 400 for malformed payloads or parameters, 403 for writes to read-only bundled examples, 404 for missing resources, 409 for invalid lifecycle transitions, 422 for semantically invalid scenarios and 429 when six runs are already active. Health responses use 503 when SQLite cannot answer a trivial query.

## Determinism boundary

The engine consumes one seeded PRNG stream and fixed time steps. The browser worker and server scheduler decide _when_ to call `step()`, but each call advances the same `stepMs`. Rendering, chart sampling and network latency do not enter the engine. The remaining sources of variation are deliberate:

- Changing the seed changes sampled outcomes.
- Changing `stepMs` changes the numerical integration and therefore results.
- Injecting a failure while a run is in progress depends on the simulated time at which the command is processed.
- Different JavaScript engines can differ in low-order floating-point behavior; determinism is guaranteed for the same implementation and inputs, not as a bit-for-bit cross-platform promise.

The model itself is documented in [Simulation model](simulation-model.md).

## Deployment

The default development setup runs two processes: Vite on 5173 and Fastify on 3001. For a single container, `SERVE_WEB=true` makes Fastify serve `apps/web/dist` with an SPA fallback for non-API GET routes. `Dockerfile` builds both workspaces in a Node 24 image, prunes dev dependencies and runs as the unprivileged `node` user. `docker-compose.yml` mounts a named volume at `/app/data` so SQLite survives container replacement.

The API binds to `127.0.0.1` by default. Docker Compose overrides this to `0.0.0.0` because the container must accept connections from the host; the published port is still the exposure boundary.

## Security posture

- No authentication or multi-tenancy. This is a local design tool; do not expose it to an untrusted network without a reverse proxy, authentication and TLS.
- No user-supplied code execution. Scenarios are data; validation caps collection sizes.
- Helmet sets a self-only CSP, `frame-ancestors 'none'`, and disables the object embedder policy. Inline styles are allowed for React Flow and chart geometry.
- CORS allows one configured origin. Body size is capped at 2 MiB and requests are rate limited globally.
- SQLite queries are parameterized; scenario JSON is parsed through the schema before use.
- Secrets are not required. `.env` is ignored and `.env.example` contains only local defaults.

## Design records

- [ADR-001: Local-first simulation with an optional server](decisions/0001-local-first-simulation.md)
- [ADR-002: SQLite instead of PostgreSQL/Prisma](decisions/0002-sqlite-persistence.md)
- [ADR-003: Fixed-step seeded simulation](decisions/0003-fixed-step-seeded-simulation.md)
