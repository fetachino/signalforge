import { SCENARIO_EXAMPLES, createExampleScenario, cloneScenario } from "@signalforge/shared";

const BUILTIN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const EXAMPLE_RECORDS = SCENARIO_EXAMPLES.map((seed) => ({
  id: seed.id,
  name: seed.name,
  description: seed.description,
  tags: [...seed.tags],
  builtin: true,
  createdAt: BUILTIN_TIMESTAMP,
  updatedAt: BUILTIN_TIMESTAMP,
  nodeCount: seed.scenario.topology.nodes.length,
  edgeCount: seed.scenario.topology.edges.length,
  durationMs: seed.scenario.traffic.durationMs,
}));

export function builtinRecord(id) {
  const seed = SCENARIO_EXAMPLES.find((example) => example.id === id);
  if (!seed) return null;
  const summary = EXAMPLE_RECORDS.find((record) => record.id === id);
  return { ...summary, scenario: createExampleScenario(id) };
}

export function draftFromBuiltin(id) {
  const seed = SCENARIO_EXAMPLES.find((example) => example.id === id);
  if (!seed) return null;
  return {
    id: null,
    name: `${seed.name} (copy)`,
    description: seed.description,
    tags: [...seed.tags],
    builtin: false,
    scenario: cloneScenario(seed.scenario),
  };
}

export function exampleScenario(id) {
  return createExampleScenario(id);
}
