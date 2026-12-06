import { SCENARIO_EXAMPLES } from "@signalforge/shared";
import { ApiError, notFound } from "../lib/errors.js";

export const BUILTIN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

function builtinRecord(seed) {
  return {
    id: seed.id,
    name: seed.name,
    description: seed.description,
    tags: [...seed.tags],
    builtin: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    scenario: structuredClone(seed.scenario),
  };
}

export function listBuiltinRecords() {
  return SCENARIO_EXAMPLES.map(builtinRecord);
}

export function findBuiltinRecord(id) {
  const seed = SCENARIO_EXAMPLES.find((example) => example.id === id);
  return seed ? builtinRecord(seed) : null;
}

export function listScenarioRecords(repo, { limit = 100, offset = 0 } = {}) {
  const builtins = listBuiltinRecords();
  const users = repo.list({ limit: 1000, offset: 0 });
  const all = [...builtins, ...users];
  return {
    items: all.slice(offset, offset + limit),
    total: all.length,
    limit,
    offset,
  };
}

export function findScenarioRecord(repo, id) {
  return findBuiltinRecord(id) ?? repo.get(id);
}

export function requireScenarioRecord(repo, id) {
  const record = findScenarioRecord(repo, id);
  if (!record) throw notFound(`Scenario ${id} was not found`);
  return record;
}

export function toScenarioSummary(record) {
  const { scenario: _scenario, ...summary } = record;
  return summary;
}

export function createUserScenario(repo, input) {
  return repo.create(input);
}

export function updateUserScenario(repo, id, input) {
  if (findBuiltinRecord(id)) {
    throw new ApiError(
      403,
      "BUILTIN_READ_ONLY",
      "Bundled examples are read-only. Duplicate the example to edit it.",
    );
  }
  const updated = repo.update(id, input);
  if (!updated) throw notFound(`Scenario ${id} was not found`);
  return updated;
}

export function deleteUserScenario(repo, id) {
  if (findBuiltinRecord(id)) {
    throw new ApiError(403, "BUILTIN_READ_ONLY", "Bundled examples are read-only.");
  }
  if (!repo.remove(id)) throw notFound(`Scenario ${id} was not found`);
}

export function duplicateScenario(repo, id, name) {
  const source = requireScenarioRecord(repo, id);
  const copyName = (name ?? `Copy of ${source.name}`).trim().slice(0, 80);
  return repo.create({
    name: copyName,
    description: source.description,
    tags: [...new Set([...source.tags, "copy"])].slice(0, 10),
    scenario: structuredClone(source.scenario),
  });
}

export function resolveStartScenario(repo, body) {
  if (body.scenarioId) {
    const record = requireScenarioRecord(repo, body.scenarioId);
    return {
      scenario: structuredClone(record.scenario),
      scenarioId: record.id,
      scenarioName: record.name,
    };
  }
  return {
    scenario: structuredClone(body.scenario),
    scenarioId: null,
    scenarioName: "Unsaved scenario",
  };
}
