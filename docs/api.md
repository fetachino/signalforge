# API reference

SignalForge's server exposes a JSON REST API and a Socket.IO endpoint for live runs. The web app uses both; the API is also usable directly with `curl`, a script or another client.

## Base URL and envelope

Default local base URL: `http://127.0.0.1:3001`. All REST bodies are JSON. Every error uses:

```json
{
  "error": {
    "code": "SIMULATION_INVALID",
    "message": "The scenario has validation errors and cannot be simulated.",
    "details": {
      "issues": [
        { "code": "DEPENDENCY_CYCLE", "severity": "error", "path": "topology.edges", "message": "..." }
      ]
    }
  }
}
```

List endpoints return `{ items, total, limit, offset }`. Scenario and simulation list limits default to 100 and are capped at 200 and 100 respectively.

## Status codes

| Status | Meaning                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| 200    | Success.                                                                                                      |
| 201    | Scenario, run or failure created.                                                                             |
| 204    | Scenario deleted.                                                                                             |
| 400    | Malformed JSON, query or field validation failed (`VALIDATION_ERROR`).                                        |
| 403    | Attempt to update or delete a bundled example (`BUILTIN_READ_ONLY`).                                          |
| 404    | Scenario, run or failure not found.                                                                           |
| 409    | Invalid lifecycle transition (`RUN_NOT_RUNNING`, `RUN_NOT_PAUSED`, `RUN_ALREADY_FINISHED`, `RUN_NOT_ACTIVE`). |
| 422    | Semantically invalid scenario (`SIMULATION_INVALID`) with issues in `details`.                                |
| 429    | Six active simulations already exist (`TOO_MANY_RUNS`).                                                       |
| 500    | Unexpected server error (`INTERNAL_ERROR`).                                                                   |
| 503    | Health check could not read SQLite.                                                                           |

## Health

### `GET /api/health`

Returns service, version, uptime, active run count, database status and current server time. This route is exempt from the global rate limit.

```json
{
  "status": "ok",
  "service": "signalforge",
  "version": "0.1.0",
  "environment": "development",
  "uptimeSeconds": 42,
  "activeRuns": 0,
  "database": "ok",
  "time": "2026-12-05T20:22:23.000Z"
}
```

## Scenarios

A scenario record contains `id`, `name`, `description`, `tags`, `builtin`, `createdAt`, `updatedAt` and the full `scenario` object. Write endpoints accept:

```json
{
  "name": "Checkout canary",
  "description": "Database latency under peak traffic",
  "tags": ["checkout", "database"],
  "scenario": {
    "version": 1,
    "topology": { "nodes": [], "edges": [] },
    "traffic": {},
    "failures": [],
    "simulation": {}
  }
}
```

The example is abbreviated; use a complete `ScenarioConfig` (the type exported by `@signalforge/shared`) or start from a bundled example.

| Method   | Path                           | Purpose                                                                                         |
| -------- | ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `GET`    | `/api/scenarios`               | List bundled examples first, then user scenarios. Query: `limit`, `offset`.                     |
| `GET`    | `/api/scenarios/:id`           | Read one record, including its scenario.                                                        |
| `POST`   | `/api/scenarios`               | Create a user scenario. Returns 201.                                                            |
| `PUT`    | `/api/scenarios/:id`           | Replace a user scenario. Bundled IDs return 403.                                                |
| `DELETE` | `/api/scenarios/:id`           | Delete a user scenario. Returns 204.                                                            |
| `POST`   | `/api/scenarios/:id/duplicate` | Copy any scenario, including a bundled example. Optional body `{ "name": "..." }`. Returns 201. |
| `POST`   | `/api/scenarios/validate`      | Validate an inline scenario without saving it.                                                  |

### Validation

`POST /api/scenarios/validate` accepts a complete scenario object directly and returns issues without throwing for semantic errors:

```json
{
  "valid": false,
  "issues": [{ "code": "DEPENDENCY_CYCLE", "severity": "error", "path": "topology.edges", "message": "..." }]
}
```

Schema errors are reported as `SCHEMA_INVALID`; semantic errors use the engine's codes. A bundled example can be validated but not modified.

### Bundled examples

`example-three-service`, `example-database-bottleneck`, `example-queue-saturation`, `example-external-outage`, `example-cascading-failure` and `example-resilient-architecture` are generated from code and are read-only. Duplicate one to edit it.

## Simulations

Start a run with either a stored scenario or an inline scenario, plus an optional speed:

```json
{ "scenarioId": "example-database-bottleneck", "speed": 1 }
```

or

```json
{ "scenario": { "version": 1, "topology": {}, "traffic": {}, "failures": [], "simulation": {} }, "speed": 2 }
```

Exactly one of `scenarioId` and `scenario` is required. Speed must be between 0.25 and 8; the server default is `SIM_SPEED`. The inline form is validated with the same schema and semantic checks as a saved scenario.

| Method   | Path                                          | Purpose                                                                             |
| -------- | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `POST`   | `/api/simulations`                            | Start a run. Returns 201 with `runId`, `info`, first `frame` and events.            |
| `GET`    | `/api/simulations`                            | List in-memory runs. Query: `limit`, `offset`.                                      |
| `GET`    | `/api/simulations/:runId`                     | Snapshot: `runId`, `info`, latest `frame`, retained `events`, cumulative `summary`. |
| `POST`   | `/api/simulations/:runId/pause`               | Pause a running run.                                                                |
| `POST`   | `/api/simulations/:runId/resume`              | Resume a paused run.                                                                |
| `POST`   | `/api/simulations/:runId/stop`                | Stop a run (terminal).                                                              |
| `POST`   | `/api/simulations/:runId/failures`            | Inject a failure into a running or paused run. Returns 201.                         |
| `DELETE` | `/api/simulations/:runId/failures/:failureId` | Clear an active failure.                                                            |
| `POST`   | `/api/simulations/compare`                    | Run baseline and resilient variants headlessly.                                     |

A run's `info` includes `runId`, `scenarioId`, `scenarioName`, `status`, `speed`, `simTimeMs`, `createdAt` and `updatedAt`. Status is one of `running`, `paused`, `stopped`, `completed` or `failed`.

### Failure injection

```json
{
  "nodeId": "orders-db",
  "type": "latency",
  "magnitude": 1200,
  "durationMs": 15000
}
```

`type` is one of `unavailable`, `latency`, `capacity`, `partition`, `database-slowdown`, `queue-saturation` or `external-failure`. `durationMs` is optional; omit it or use `null` to keep the failure active until cleared. The response contains `{ failure, info, activeFailures }`.

### Resilience comparison

`POST /api/simulations/compare` accepts the same start body (without starting a streaming run). It returns:

```json
{
  "baseline": { "label": "Baseline (no resilience)", "summary": {} },
  "resilient": { "label": "Resilient preset (all strategies)", "summary": {} },
  "deltas": {
    "errorRate": 0,
    "errorRateRelative": 0,
    "avgLatencyMs": 0,
    "p95LatencyMs": 0,
    "availability": 0,
    "successRps": 0
  },
  "notes": ["..."]
}
```

The baseline disables every policy; the resilient preset enables timeouts, retries, breakers, bulkheads and caches according to `packages/simulation/src/compare.ts`. Both use the same scenario, failures, seed and step size. The preset is a demonstration aid, not a guarantee: retries and caches can make a specific scenario worse. The compare endpoint can take longer than a normal request because it runs two complete simulations synchronously.

## Socket.IO

The server attaches Socket.IO to the same HTTP listener. The default namespace is `/`; the client is `socket.io-client` v4. Join a run with `simulation:start` or `simulation:attach`; the server keeps one active `run:<id>` room per socket and leaves previous run rooms automatically.

### Server to client

| Event                  | Payload                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `server:notice`        | `{ message }` on connection.                                  |
| `simulation:snapshot`  | Full snapshot: `runId`, `info`, `frame`, `events`, `summary`. |
| `simulation:telemetry` | `{ runId, frame, activeFailures }`.                           |
| `simulation:state`     | `{ runId, status, simTimeMs, speed }`.                        |
| `simulation:event`     | `{ runId, event }` for each new event.                        |
| `simulation:error`     | `{ runId?, code, message }`.                                  |

### Client to server

| Event                                                        | Payload                                                        | Acknowledgement          |
| ------------------------------------------------------------ | -------------------------------------------------------------- | ------------------------ |
| `simulation:start`                                           | `{ scenarioId? , scenario?, speed? }`                          | `{ ok, runId?, error? }` |
| `simulation:attach`                                          | `{ runId }`                                                    | `{ ok, error? }`         |
| `simulation:pause` / `simulation:resume` / `simulation:stop` | `{ runId }`                                                    | `{ ok, error? }`         |
| `simulation:failure`                                         | `{ runId, failure: { nodeId, type, magnitude, durationMs? } }` | `{ ok, error? }`         |
| `simulation:clear-failure`                                   | `{ runId, failureId }`                                         | `{ ok, error? }`         |

```js
import { io } from "socket.io-client";

const socket = io("http://127.0.0.1:3001");
socket.on("simulation:snapshot", (snapshot) => console.log(snapshot.info));
socket.on("simulation:telemetry", ({ frame }) => console.log(frame.system.errorRate));
socket.emit("simulation:start", { scenarioId: "example-three-service", speed: 2 }, (ack) => {
  if (!ack.ok) console.error(ack.error);
});
```

Commands also have REST equivalents, so a client can control a run over HTTP and attach only for telemetry.

## Limits

- At most 6 active simulation runs per server process.
- Runs are retained in memory for 30 minutes after completion, up to 50 total retained runs.
- Request bodies are capped at 2 MiB; the global REST rate limit is 600 requests/minute.
- JSON scenario writes are capped at 500 components, 2,000 edges, 50 traffic sources and 100 failures by the shared schema.
- There is no authentication. See the security posture in [Architecture](architecture.md#security-posture).
