import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../src/app.js";

let app;
let webDist;

before(async () => {
  webDist = await mkdtemp(path.join(os.tmpdir(), "signalforge-static-"));
  await writeFile(path.join(webDist, "index.html"), "<!doctype html><title>SignalForge static test</title>");
  app = await buildApp({
    config: {
      dbPath: ":memory:",
      serveWeb: true,
      webDist,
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
  await rm(webDist, { recursive: true, force: true });
});

test("serves the SPA at the root and falls back for client routes", async () => {
  const root = await app.inject({ method: "GET", url: "/" });
  assert.equal(root.statusCode, 200);
  assert.match(root.body, /SignalForge static test/);

  const clientRoute = await app.inject({ method: "GET", url: "/topology/example" });
  assert.equal(clientRoute.statusCode, 200);
  assert.match(clientRoute.body, /SignalForge static test/);

  const apiRoute = await app.inject({ method: "GET", url: "/api/does-not-exist" });
  assert.equal(apiRoute.statusCode, 404);
  assert.equal(apiRoute.json().error.code, "NOT_FOUND");
});
