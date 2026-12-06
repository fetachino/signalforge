<p align="center">
  <img src="docs/screenshots/editor.png" alt="SignalForge topology editor with gateway, service, cache and database components, live telemetry and event log" width="100%" />
</p>

<h1 align="center">SignalForge</h1>

<p align="center">
  <strong>Design failure before production does.</strong><br />
  A browser-based reliability lab for distributed systems: draw a request path, inject failures, and watch traffic, queues and cascades respond in real time.
</p>

<p align="center">
  <a href="https://github.com/fetachino/signalforge/actions/workflows/ci.yml"><img src="https://github.com/fetachino/signalforge/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4cc2ff.svg" alt="MIT license" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22.13-339933.svg" alt="Node 22.13 or newer" /></a>
  <a href="https://github.com/fetachino/signalforge"><img src="https://img.shields.io/badge/simulation-deterministic-8b5cf6.svg" alt="Deterministic simulation" /></a>
</p>

SignalForge is a working simulator, not a dashboard mockup. Every chart is produced by a seeded engine that models request arrival, fluid queues, dependency calls, retries, timeouts, circuit breakers, bulkheads, rate limits, caches and cascading failures. The same engine runs in a browser Web Worker or on a Fastify server; the UI never invents a metric.

<!-- Screenshot: editor -->

## What you can do

- **Build a topology.** Drag gateways, services, databases, caches, queues, external APIs and load balancers onto a canvas, connect them and edit capacities, latency, error rates, queues and policies in the inspector. Dependency cycles are rejected before a run.
- **Break it on purpose.** Schedule an outage, latency spike, capacity loss, network partition, database slowdown, queue saturation or external failure. Inject and clear failures live while a run is paused or running.
- **Watch the failure move.** Live charts show requests/s, error rate and availability, average and P95 latency, queue depth, utilization, retries and open circuit breakers. Node borders and edge activity show which component is actually failing.
- **Compare strategies.** Run the same scenario twice: once with every resilience policy disabled and once with a conservative timeout/retry/breaker/bulkhead/cache preset. Deltas and explanatory notes make the trade-offs visible.
- **Save and reopen.** Start from six worked examples, save your own scenarios in the server library, duplicate examples and inspect validation issues before a run.
- **Choose an execution host.** Use the browser engine with no backend, or switch to Server mode for SQLite persistence and Socket.IO telemetry from a Node process.

## Quick start

**Prerequisites:** Node.js **22.13 or newer** (Node 24 recommended) and npm 10 or newer. Docker is optional.

```bash
git clone https://github.com/fetachino/signalforge.git
cd signalforge
npm ci
npm run dev
```

Open <http://localhost:5173>. The API starts on <http://127.0.0.1:3001>. No `.env`, database service or Docker container is required for local development.

The browser engine is selected by default and works even when the API is offline; the header shows `offline` and Server mode is disabled. To persist scenarios through the API, leave the server running and start it from the library or use Server mode in the header.

### Other commands

| Command             | What it does                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Build the shared packages, then run the API and Vite together.                                                  |
| `npm run build`     | Type-check and build both packages, build the server, and produce `apps/web/dist`.                              |
| `npm start`         | Start the API from source (run `npm run build` first). Set `SERVE_WEB=true` to serve the built UI from Fastify. |
| `npm test`          | Run shared, simulation, server and web unit/integration tests.                                                  |
| `npm run test:e2e`  | Build the web app and run the five Playwright flows against isolated API/preview servers.                       |
| `npm run lint`      | Run ESLint over the workspace.                                                                                  |
| `npm run typecheck` | Run every workspace's TypeScript checks.                                                                        |
| `npm run bench`     | Regenerate `packages/simulation/bench/results/benchmark.json`.                                                  |
| `npm run seed`      | Add one editable starter scenario to the SQLite library.                                                        |
| `npm run docker:up` | Build and start the single-container deployment on port 3001.                                                   |

## Docker

The container serves the built React app and the API from one process. SQLite lives on a named volume, so scenarios survive `docker compose down` (use `down -v` only when you intend to delete them).

```bash
docker compose up --build
# open http://localhost:3001

# or run the prebuilt image directly
docker build -t signalforge:local .
docker run --rm -p 3001:3001 -v signalforge-data:/app/data signalforge:local
```

The container binds `0.0.0.0` internally and publishes port `3001`; the image includes a `HEALTHCHECK` against `/api/health`. Override the host port with `SIGNALFORGE_PORT=8080 docker compose up`.

## Examples

| Scenario                      | What it demonstrates                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Three-Service Baseline**    | A gateway, orders API, read-through cache and primary database. A gentle starter for the editor and telemetry.                                      |
| **Database Bottleneck**       | Two API pods behind a load balancer issue more database queries than the primary can serve. Instances look healthy while queue depth and P95 climb. |
| **Queue Saturation**          | Checkout accepts more work than the order queue can consume. Watch backlog, queue wait and timeouts.                                                |
| **External API Outage**       | A payments provider disappears at t=8s for 15 seconds. Retries recover some calls but amplify load until the breaker opens.                         |
| **Cascading Failure**         | A shared cache slows from about 1ms to about 5s. Retry load reaches the database that cache hits previously shielded.                               |
| **Resilient Orders Platform** | A protected order path with timeouts, retries, a breaker, a bulkhead, a cache and admission rate limiting. Built for comparison.                    |

Each example is generated from `packages/shared/src/examples.ts` and is read-only in the library; duplicate it to make an editable copy.

## How it works

```mermaid
flowchart LR
  Editor[React topology editor] --> Store[Zustand scenario store]
  Store --> Local[Local client] --> Worker[Web Worker]
  Worker --> Engine[Deterministic simulation engine]
  Store --> Server[Server client]
  Server -->|REST + Socket.IO| API[Fastify API]
  API --> Manager[Run manager] --> Engine
  API --> SQLite[(SQLite scenarios)]
  Engine --> Telemetry[Frames, events, summary] --> Charts[React Flow + Recharts]
```

The engine advances in fixed steps (10–2000 ms) using one seeded mulberry32 stream. A fluid pass integrates aggregate demand and queue depth in topological order; a bounded sampled pass routes individual requests through the graph to produce outcomes and latency percentiles. That two-part model keeps 500-node topologies interactive while preserving saturation, retries, timeouts, breaker state and cascades.

The full math, evaluation order and honest limits are in **[docs/simulation-model.md](docs/simulation-model.md)**. Package boundaries, the API lifecycle and security posture are in **[docs/architecture.md](docs/architecture.md)**; request/response shapes and Socket.IO events are in **[docs/api.md](docs/api.md)**.

### Built with

| Layer                | Stack                                                                        |
| -------------------- | ---------------------------------------------------------------------------- |
| UI                   | React 19, Vite 6, `@xyflow/react`, Zustand, Recharts, Tailwind CSS 4         |
| Engine and contracts | TypeScript 5.9, Zod 4, custom seeded PRNG                                    |
| API                  | Fastify 5, Socket.IO 4, Helmet, rate limiting                                |
| Persistence          | SQLite through Node's built-in `node:sqlite`, WAL mode, versioned migrations |
| Quality              | Vitest, Testing Library, Node's test runner, Playwright, ESLint, Prettier    |

TypeScript is used for the shared scenario contracts and the numerical engine. The browser and server applications are JavaScript/JSX ESM.

## Scenarios and validation

A scenario is a versioned JSON document:

```json
{
  "version": 1,
  "topology": { "nodes": [], "edges": [] },
  "traffic": { "sources": [], "profile": "steady", "durationMs": 30000 },
  "failures": [],
  "simulation": { "seed": 42, "stepMs": 100, "metricsWindowMs": 1000 }
}
```

The real schema is strict and checked with Zod, then with graph validation. Unknown IDs, duplicate edges, self-loops, invalid ranges, missing traffic and dependency cycles produce actionable issues. Validation runs continuously as the graph and inspector change, and the API exposes the same check for scripts and integrations.

## Benchmark

The benchmark runs a star topology (`gateway → N services → database`) for 5 simulated seconds at 500 requests/s, 50 fixed steps, sample budget 3,000 and telemetry frames disabled. Times include scenario construction and a full headless run, and are the best of two repetitions. Measured on Windows 11, Node 24.19.0, Intel Core i7-13700F, 32 GB RAM:

| Nodes | Edges | Requests | Wall time (best) | Steps/s |
| ----: | ----: | -------: | ---------------: | ------: |
|    10 |    16 |    2,500 |          26.8 ms | 1,866.9 |
|    50 |    96 |    2,500 |         151.8 ms |   329.3 |
|   100 |   196 |    2,500 |         301.3 ms |   166.0 |
|   250 |   496 |    2,500 |         723.5 ms |    69.1 |
|   500 |   996 |    2,500 |       1,497.2 ms |    33.4 |

This is engine CPU time, not rendering or network throughput. At 500 nodes the run costs roughly 30 ms of CPU per 100 ms simulated step, so a 10 Hz run uses about 30% of one Node core; a browser may be slower and its main thread still has to render. The benchmark is a synthetic stress test, not a claim about a production workload. Raw data and hardware metadata are in [`packages/simulation/bench/results/benchmark.json`](packages/simulation/bench/results/benchmark.json).

## Baseline vs resilient

The comparison dialog runs both variants with the same seed, topology, traffic and failures. The baseline strips every policy. The resilient preset enables:

- timeouts at `max(500 ms, node latency × 12 + 750 ms)`;
- three attempts with 50 ms backoff on service, gateway and external nodes;
- circuit breakers (5 failures / 5 s window, 8 s open, 2 half-open probes);
- bulkheads at half the node queue (minimum 20) and cache hit rate at least 80%;
- the existing rate limits.

The preset is a demonstration aid, not a recommendation. Retries can amplify an outage, breakers trade failures for fast failure and caches hide stale data. The result includes deltas and notes; the model does not guarantee that the resilient variant wins.

<p align="center">
  <img src="docs/screenshots/compare.png" alt="Resilience comparison showing baseline vs resilient error rate, P95 latency and availability" width="92%" />
</p>

In the captured **Resilient Orders Platform** run, the baseline recorded **12.52% errors, 972 ms P95 and 87.48% availability**; the preset recorded **0% errors, 44 ms P95 and 100% availability**. That is one documented run for that scenario, not a general claim. The same preset makes the Database Bottleneck example _worse_ (it adds retry load), which is exactly the kind of trade-off the comparison is meant to expose.

## Tests and CI

```bash
npm test          # 67 unit/integration tests
npm run test:e2e  # 5 Playwright flows
npm run lint
npm run typecheck
```

The suite covers the PRNG and graph validation, engine behavior (determinism, traffic, queueing, failures, retries, breakers, timeouts, bulkheads, caches, rate limits and load balancing), scenario storage and lifecycle guards, React components and stores, and end-to-end flows for editing/running, pause/step/stop, library CRUD, server streaming and comparison.

GitHub Actions runs lint, typecheck, all unit tests, the production build and `docker compose config` on Node 24, then Playwright against isolated API and preview servers. Failed Playwright runs upload reports and traces. Dependencies are checked with `npm audit --audit-level=high` locally; the lockfile currently reports zero vulnerabilities.

<details>
<summary>More screenshots</summary>

|                                                                                                      |                                                                                                      |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/library.png" alt="Scenario library with examples and search" />           | <img src="docs/screenshots/running.png" alt="Live simulation with telemetry charts and event log" /> |
| <img src="docs/screenshots/summary.png" alt="Run summary with outcome, latency and queue metrics" /> | <img src="docs/screenshots/mobile.png" alt="SignalForge responsive mobile layout" width="240" />     |

</details>

## Configuration

Copy `.env.example` to `.env` if you need to override defaults. The server loads the root `.env` automatically; Vite reads `SIGNALFORGE_API_URL` when proxying.

| Variable              | Default                      | Purpose                                                                         |
| --------------------- | ---------------------------- | ------------------------------------------------------------------------------- |
| `HOST`                | `127.0.0.1`                  | API bind address. Use `0.0.0.0` only when you intend to expose it.              |
| `PORT`                | `3001`                       | API port.                                                                       |
| `WEB_ORIGIN`          | `http://localhost:5173`      | Allowed CORS origin for REST and Socket.IO.                                     |
| `SIGNALFORGE_DB`      | `<repo>/data/signalforge.db` | SQLite file, or `:memory:`. Relative paths resolve against the repository root. |
| `SIM_TICK_MS`         | `100`                        | Server scheduler interval (10–2000 ms).                                         |
| `SIM_BROADCAST_MS`    | `100`                        | Minimum interval between telemetry broadcasts (50–2000 ms).                     |
| `SIM_SPEED`           | `1`                          | Default server run speed (0.25–8). Clients may override it per run.             |
| `SERVE_WEB`           | `false`                      | Serve `apps/web/dist` from Fastify, with SPA fallback.                          |
| `WEB_DIST`            | `../web/dist`                | Web build directory relative to the server source.                              |
| `LOG_LEVEL`           | `info`                       | Pino log level.                                                                 |
| `SIGNALFORGE_API_URL` | `http://127.0.0.1:3001`      | Vite dev proxy target. Useful when port 3001 is occupied.                       |

If port 3001 is already in use, run the API on another port and point Vite at it:

```bash
PORT=3101 npm run dev -w @signalforge/server
SIGNALFORGE_API_URL=http://127.0.0.1:3101 npm run dev -w @signalforge/web
```

On Windows PowerShell, use `$env:PORT=3101; npm run dev -w @signalforge/server` and similarly for `SIGNALFORGE_API_URL`.

## Project layout

```text
.
├─ apps/
│  ├─ server/            Fastify API, SQLite repository, run manager, Socket.IO
│  └─ web/               React editor, stores, workers, charts, component tests
├─ packages/
│  ├─ shared/            Types, Zod schemas, defaults, examples, API contracts
│  └─ simulation/        Graph validation, seeded engine, comparison, benchmark
├─ docs/                 Architecture, simulation model, API, ADRs, screenshots
├─ e2e/                  Playwright specs
├─ Dockerfile
├─ docker-compose.yml
└─ .github/workflows/    CI
```

## Limitations

- **It is a model, not a production predictor.** Fluid queues and sampled traversal approximate discrete request behavior; results depend on the scenario assumptions and `stepMs`.
- **DAG only.** Cyclic call graphs are rejected rather than approximated.
- **No request cancellation or parallel sibling calls.** A timeout is caller-side; work already admitted downstream still counts.
- **Cache TTL is not simulated.** Only `hitRate` changes behavior.
- **Bulkheads are queue-based, not semaphores.** Load balancing is uniform and not health-aware.
- **Latency failures affect sampled latency, not service rate.** A pure latency injection therefore does not fill the fluid queue by itself; use capacity or queue saturation to model a bottleneck.
- **No authentication, authorization or multi-tenancy.** The default bind is loopback. Do not expose the API to an untrusted network without TLS, authentication and a reverse proxy.
- **SQLite and in-memory runs are single-process.** Horizontal scaling would need a different persistence and scheduler design.
- **Runs are ephemeral.** Active runs disappear on restart; only saved scenarios persist.
- **Benchmarks are synthetic and hardware-specific.** They measure the engine, not browser rendering or network transport.
- **Cross-platform determinism is practical, not formal.** The same implementation and inputs reproduce results; floating-point behavior across different engines is not bit-guaranteed.

The detailed model has a fuller list in [docs/simulation-model.md#limits](docs/simulation-model.md#limits).

## Roadmap

- Discrete-event request queues and parallel fan-out with cancellation, for burst and tail-latency fidelity.
- Cache expiry, coherence and stampede behavior; health-aware and least-connections load balancing.
- More failure types (DNS, TLS, clock skew, partial partitions) and reusable failure schedules.
- Scenario import/export polish, shareable run links and a public read-only mode.
- Optional auth, PostgreSQL and multi-user workspaces for a hosted deployment.
- Broader browser E2E coverage (Firefox/WebKit) and accessibility regression checks.

## Contributing

Issues and focused pull requests are welcome. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` before opening a PR. Keep simulation changes paired with tests and update the model documentation when behavior changes. Please do not commit `.env`, databases, generated reports or credentials.

## License

MIT © 2026 SignalForge contributors. See [LICENSE](LICENSE).
