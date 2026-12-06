import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createEdge, createExampleScenario } from "@signalforge/shared";
import { buildApp } from "../src/app.js";

let app;
let duplicateId;

before(async () => {
  app = await buildApp({
    config: {
      dbPath: ":memory:",
      serveWeb: false,
      logLevel: "silent",
      tickMs: 20,
      broadcastMs: 40,
      defaultSpeed: 8,
    },
  });
  await app.ready();
});

after(async () => {
  await app.close();
});

async function call(method, url, payload) {
  const options = { method, url };
  if (payload !== undefined) options.payload = payload;
  return app.inject(options);
}

test("health reports the service and database state", async () => {
  const response = await call("GET", "/api/health");
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.status, "ok");
  assert.equal(body.database, "ok");
  assert.equal(body.service, "signalforge");
});

test("lists the six read-only bundled examples first", async () => {
  const response = await call("GET", "/api/scenarios?limit=100");
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.total, 6);
  assert.equal(body.items.length, 6);
  assert.ok(body.items.every((item) => item.builtin === true));
  assert.equal(body.items[0].id, "example-three-service");

  const example = await call("GET", "/api/scenarios/example-three-service");
  assert.equal(example.statusCode, 200);
  assert.equal(example.json().builtin, true);
  assert.ok(example.json().scenario.topology.nodes.length > 0);
});

test("creates, reads, updates and deletes a persisted scenario", async () => {
  const scenario = createExampleScenario("example-three-service");
  const createResponse = await call("POST", "/api/scenarios", {
    name: "API test scenario",
    description: "Created by the server contract test",
    tags: ["test", "api"],
    scenario,
  });
  assert.equal(createResponse.statusCode, 201);
  const created = createResponse.json();
  assert.equal(created.name, "API test scenario");
  assert.equal(created.builtin, false);
  assert.equal(created.scenario.topology.nodes.length, scenario.topology.nodes.length);
  assert.ok(created.id.startsWith("scn-"));

  const read = await call("GET", `/api/scenarios/${created.id}`);
  assert.equal(read.statusCode, 200);
  assert.deepEqual(read.json().tags, ["test", "api"]);

  const update = await call("PUT", `/api/scenarios/${created.id}`, {
    name: "API test scenario renamed",
    description: "Updated",
    tags: ["test"],
    scenario,
  });
  assert.equal(update.statusCode, 200);
  assert.equal(update.json().name, "API test scenario renamed");

  const list = await call("GET", "/api/scenarios?limit=100");
  assert.equal(list.json().total, 7);
  assert.ok(list.json().items.some((item) => item.id === created.id));

  const duplicate = await call("POST", `/api/scenarios/${created.id}/duplicate`, { name: "API test copy" });
  assert.equal(duplicate.statusCode, 201);
  duplicateId = duplicate.json().id;
  assert.notEqual(duplicateId, created.id);
  assert.equal(duplicate.json().name, "API test copy");
  assert.ok(duplicate.json().tags.includes("copy"));

  const removed = await call("DELETE", `/api/scenarios/${created.id}`);
  assert.equal(removed.statusCode, 204);
  const missing = await call("GET", `/api/scenarios/${created.id}`);
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, "NOT_FOUND");

  const removeCopy = await call("DELETE", `/api/scenarios/${duplicateId}`);
  assert.equal(removeCopy.statusCode, 204);
});

test("rejects invalid scenario writes and protects bundled examples", async () => {
  const scenario = createExampleScenario("example-three-service");
  const invalid = await call("POST", "/api/scenarios", {
    name: "",
    description: "",
    tags: [],
    scenario,
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(invalid.json().error.details.issues));

  const protectedResponse = await call("DELETE", "/api/scenarios/example-three-service");
  assert.equal(protectedResponse.statusCode, 403);
  assert.equal(protectedResponse.json().error.code, "BUILTIN_READ_ONLY");
});

test("validation reports dependency cycles without mutating the scenario", async () => {
  const scenario = createExampleScenario("example-three-service");
  scenario.topology.edges.push(createEdge("orders-db", "edge-gateway"));
  const response = await call("POST", "/api/scenarios/validate", scenario);
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.valid, false);
  assert.ok(body.issues.some((issue) => issue.code === "DEPENDENCY_CYCLE"));
});

test("runs a server-side simulation through its full lifecycle", async () => {
  const scenario = createExampleScenario("example-three-service");
  const started = await call("POST", "/api/simulations", { scenario, speed: 4 });
  assert.equal(started.statusCode, 201);
  const startBody = started.json();
  assert.ok(startBody.runId.startsWith("run-"));
  assert.equal(startBody.info.status, "running");
  assert.ok(startBody.frame);
  const runId = startBody.runId;

  const paused = await call("POST", `/api/simulations/${runId}/pause`);
  assert.equal(paused.statusCode, 200);
  assert.equal(paused.json().status, "paused");

  const snapshot = await call("GET", `/api/simulations/${runId}`);
  assert.equal(snapshot.statusCode, 200);
  assert.equal(snapshot.json().info.status, "paused");
  assert.ok(snapshot.json().summary.totalRequests > 0);
  assert.ok(Array.isArray(snapshot.json().events));

  const nodeId = scenario.topology.nodes[1].id;
  const injected = await call("POST", `/api/simulations/${runId}/failures`, {
    nodeId,
    type: "unavailable",
    magnitude: 1,
    durationMs: 60000,
  });
  assert.equal(injected.statusCode, 201);
  const failureId = injected.json().failure.id;
  assert.ok(failureId);

  const cleared = await call("DELETE", `/api/simulations/${runId}/failures/${failureId}`);
  assert.equal(cleared.statusCode, 200);
  assert.equal(cleared.json().cleared, true);

  const resumed = await call("POST", `/api/simulations/${runId}/resume`);
  assert.equal(resumed.statusCode, 200);
  assert.equal(resumed.json().status, "running");

  const stopped = await call("POST", `/api/simulations/${runId}/stop`);
  assert.equal(stopped.statusCode, 200);
  assert.equal(stopped.json().status, "stopped");

  const runs = await call("GET", "/api/simulations?limit=10");
  assert.equal(runs.statusCode, 200);
  assert.ok(runs.json().items.some((run) => run.runId === runId));
});

test("rejects invalid starts with a single error envelope", async () => {
  const missing = await call("GET", "/api/simulations/run-does-not-exist");
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, "NOT_FOUND");

  const invalid = await call("POST", "/api/simulations", {
    scenarioId: "example-three-service",
    scenario: createExampleScenario("example-three-service"),
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, "VALIDATION_ERROR");

  const empty = createExampleScenario("example-three-service");
  empty.topology.edges = [];
  empty.traffic.sources = [];
  const semanticallyInvalid = await call("POST", "/api/simulations", { scenario: empty });
  assert.equal(semanticallyInvalid.statusCode, 422);
  assert.equal(semanticallyInvalid.json().error.code, "SIMULATION_INVALID");
  assert.ok(semanticallyInvalid.json().error.details.issues.length > 0);
});

test("starts a run from a stored scenario id and compares resilience modes", async () => {
  const started = await call("POST", "/api/simulations", { scenarioId: "example-three-service", speed: 1 });
  assert.equal(started.statusCode, 201);
  assert.equal(started.json().info.scenarioId, "example-three-service");
  assert.equal(started.json().info.scenarioName, "Three-Service Baseline");
  await call("POST", `/api/simulations/${started.json().runId}/stop`);

  const comparison = await call("POST", "/api/simulations/compare", { scenarioId: "example-three-service" });
  assert.equal(comparison.statusCode, 200);
  const body = comparison.json();
  assert.ok(body.baseline.summary.totalRequests > 0);
  assert.ok(body.resilient.summary.totalRequests > 0);
  assert.ok(Array.isArray(body.notes));
  assert.ok(body.deltas);
});
