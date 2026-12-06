import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createExampleScenario } from "@signalforge/shared";
import { io as createClient } from "socket.io-client";
import { buildApp } from "../src/app.js";

let app;
let socket;
let baseUrl;

function waitForEvent(emitter, event, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    emitter.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function emitAck(emitter, event, payload, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event} ack`)), timeoutMs);
    emitter.emit(event, payload, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

before(async () => {
  app = await buildApp({
    config: {
      dbPath: ":memory:",
      serveWeb: false,
      logLevel: "silent",
      tickMs: 20,
      broadcastMs: 40,
    },
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
  socket = createClient(baseUrl, { transports: ["websocket"], reconnection: false, timeout: 2000 });
  await waitForEvent(socket, "connect");
});

after(async () => {
  socket?.disconnect();
  await app.close();
});

test("starts a run over Socket.IO and streams snapshots and telemetry", async () => {
  const scenario = createExampleScenario("example-three-service");
  const snapshotPromise = waitForEvent(socket, "simulation:snapshot");
  const ack = await emitAck(socket, "simulation:start", { scenario, speed: 4 });
  assert.equal(ack.ok, true);
  assert.ok(ack.runId);

  const snapshot = await snapshotPromise;
  assert.equal(snapshot.runId, ack.runId);
  assert.ok(snapshot.frame);
  assert.ok(snapshot.summary.totalRequests > 0);
  assert.ok(snapshot.events.length > 0);

  const telemetryPromise = waitForEvent(socket, "simulation:telemetry");
  const frame = await telemetryPromise;
  assert.equal(frame.runId, ack.runId);
  assert.ok(frame.frame.simTimeMs >= snapshot.frame.simTimeMs);

  const pausedPromise = waitForEvent(socket, "simulation:state");
  const pauseAck = await emitAck(socket, "simulation:pause", { runId: ack.runId });
  assert.equal(pauseAck.ok, true);
  const pausedState = await pausedPromise;
  assert.equal(pausedState.status, "paused");

  const resumeAck = await emitAck(socket, "simulation:resume", { runId: ack.runId });
  assert.equal(resumeAck.ok, true);
  const stopAck = await emitAck(socket, "simulation:stop", { runId: ack.runId });
  assert.equal(stopAck.ok, true);
});

test("attaches to an existing run and returns a snapshot", async () => {
  const scenario = createExampleScenario("example-three-service");
  const snapshotPromise = waitForEvent(socket, "simulation:snapshot");
  const started = await emitAck(socket, "simulation:start", { scenario, speed: 1 });
  assert.equal(started.ok, true);
  await snapshotPromise;

  const attachSnapshot = waitForEvent(socket, "simulation:snapshot");
  const attached = await emitAck(socket, "simulation:attach", { runId: started.runId });
  assert.equal(attached.ok, true);
  const snapshot = await attachSnapshot;
  assert.equal(snapshot.runId, started.runId);

  await emitAck(socket, "simulation:stop", { runId: started.runId });
});

test("returns structured errors for unknown runs and invalid starts", async () => {
  const missing = await emitAck(socket, "simulation:attach", { runId: "run-missing" });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /not found/i);

  const invalid = await emitAck(socket, "simulation:start", {});
  assert.equal(invalid.ok, false);
});
