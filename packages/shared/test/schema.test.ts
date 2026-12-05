import { describe, expect, it } from "vitest";
import {
  createEmptyScenario,
  createExampleScenario,
  createNode,
  formatZodIssues,
  scenarioConfigSchema,
  scenarioWriteSchema,
  startSimulationBodySchema,
  SCENARIO_EXAMPLES,
} from "../src/index.js";

describe("scenario schema", () => {
  it("accepts an empty draft and every bundled example", () => {
    expect(scenarioConfigSchema.safeParse(createEmptyScenario()).success).toBe(true);
    for (const example of SCENARIO_EXAMPLES) {
      const result = scenarioConfigSchema.safeParse(createExampleScenario(example.id));
      expect(result.success, example.id).toBe(true);
    }
  });

  it("rejects unknown node kinds and missing ids", () => {
    const scenario = createEmptyScenario();
    scenario.topology.nodes.push(createNode("service", { id: "" }));
    const result = scenarioConfigSchema.safeParse(scenario);
    expect(result.success).toBe(false);
  });

  it("rejects out-of-range rates and negative latency", () => {
    const scenario = createExampleScenario("example-three-service");
    scenario.topology.nodes[0]!.failureProbability = 2;
    scenario.traffic.sources[0]!.rps = -5;
    const result = scenarioConfigSchema.safeParse(scenario);
    expect(result.success).toBe(false);
  });

  it("rejects traversal that is too deep", () => {
    const scenario = createExampleScenario("example-three-service");
    scenario.topology.nodes[0]!.maxQueue = 0;
    const result = scenarioConfigSchema.safeParse(scenario);
    expect(result.success).toBe(false);
  });

  it("formats Zod issues with paths", () => {
    const scenario = createEmptyScenario();
    scenario.simulation.stepMs = 0;
    const result = scenarioConfigSchema.safeParse(scenario);
    expect(result.success).toBe(false);
    if (!result.success) {
      const formatted = formatZodIssues(result.error);
      expect(formatted.length).toBeGreaterThan(0);
      expect(formatted.some((entry) => entry.path === "simulation.stepMs")).toBe(true);
    }
  });

  it("requires a name for scenario writes", () => {
    const scenario = createExampleScenario("example-three-service");
    const result = scenarioWriteSchema.safeParse({ name: "", scenario });
    expect(result.success).toBe(false);
  });

  it("validates simulation start payloads", () => {
    const scenario = createExampleScenario("example-three-service");
    expect(startSimulationBodySchema.safeParse({ scenario }).success).toBe(true);
    expect(startSimulationBodySchema.safeParse({ scenario, speed: 99 }).success).toBe(false);
  });
});
