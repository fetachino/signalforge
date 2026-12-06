import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createExampleScenario } from "@signalforge/shared";
import { openDatabase } from "../src/db/database.js";
import { ScenarioRepository } from "../src/db/scenario-repository.js";

const tempDirs = [];

function tempDbPath() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "signalforge-db-"));
  tempDirs.push(dir);
  return path.join(dir, "nested", "signalforge.db");
}

after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

test("persists scenarios across database reopen", () => {
  const dbPath = tempDbPath();
  const db = openDatabase(dbPath);
  const repo = new ScenarioRepository(db);
  const scenario = createExampleScenario("example-queue-saturation");
  const created = repo.create({
    name: "Persisted queue scenario",
    description: "Survives a restart",
    tags: ["queue", "test"],
    scenario,
  });
  assert.equal(repo.count(), 1);
  assert.deepEqual(repo.get(created.id).tags, ["queue", "test"]);
  db.close();

  const reopened = openDatabase(dbPath);
  const reopenedRepo = new ScenarioRepository(reopened);
  const loaded = reopenedRepo.get(created.id);
  assert.ok(loaded);
  assert.equal(loaded.name, "Persisted queue scenario");
  assert.equal(loaded.scenario.version, 1);
  assert.equal(loaded.scenario.topology.nodes.length, scenario.topology.nodes.length);

  const updated = reopenedRepo.update(created.id, {
    name: "Updated after reopen",
    description: "",
    tags: [],
    scenario: loaded.scenario,
  });
  assert.equal(updated.name, "Updated after reopen");
  assert.deepEqual(updated.tags, []);
  assert.equal(reopenedRepo.remove(created.id), true);
  assert.equal(reopenedRepo.remove(created.id), false);
  assert.equal(reopenedRepo.count(), 0);
  reopened.close();
});

test("applies migrations once and reports the schema version", () => {
  const db = openDatabase(":memory:");
  const versions = db.prepare("SELECT version FROM schema_migrations ORDER BY version").all();
  assert.deepEqual(
    versions.map((row) => row.version),
    [1],
  );
  db.close();
});
