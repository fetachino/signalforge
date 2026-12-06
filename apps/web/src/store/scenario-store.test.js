import { beforeEach, describe, expect, it } from "vitest";
import { useScenarioStore } from "./scenario-store.js";

const initial = () => useScenarioStore.getState().loadExample("example-three-service");

describe("scenario store", () => {
  beforeEach(() => {
    initial();
  });

  it("loads a bundled example as a clean built-in scenario", () => {
    const state = useScenarioStore.getState();
    expect(state.scenarioName).toBe("Three-Service Baseline");
    expect(state.builtin).toBe(true);
    expect(state.dirty).toBe(false);
    expect(state.scenario.topology.nodes).toHaveLength(4);
  });

  it("adds a node, selects it and marks the scenario dirty", () => {
    const before = useScenarioStore.getState().scenario.topology.nodes.length;
    const result = useScenarioStore.getState().addNode("queue", { x: 20, y: 30 });
    const state = useScenarioStore.getState();
    expect(result.ok).toBe(true);
    expect(state.scenario.topology.nodes).toHaveLength(before + 1);
    expect(state.selection).toEqual({ kind: "node", id: result.node.id });
    expect(state.dirty).toBe(true);
  });

  it("rejects a dependency that would create a cycle", () => {
    const store = useScenarioStore.getState();
    const before = store.scenario.topology.edges.length;
    const result = store.connectNodes("orders-db", "edge-gateway");
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/cycle/i);
    expect(useScenarioStore.getState().scenario.topology.edges).toHaveLength(before);
  });

  it("removes a node together with its edges, traffic source and failures", () => {
    const store = useScenarioStore.getState();
    store.addFailure({ nodeId: "orders-db", startAtMs: 5000, durationMs: 1000 });
    store.removeNode("orders-db");
    const state = useScenarioStore.getState();
    expect(state.scenario.topology.nodes.some((node) => node.id === "orders-db")).toBe(false);
    expect(
      state.scenario.topology.edges.some(
        (edge) => edge.source === "orders-db" || edge.target === "orders-db",
      ),
    ).toBe(false);
    expect(state.scenario.failures.some((failure) => failure.nodeId === "orders-db")).toBe(false);
  });

  it("marks a locally duplicated draft dirty until it is saved", () => {
    const record = {
      id: null,
      name: "Copied example",
      description: "draft",
      tags: ["draft"],
      builtin: false,
      scenario: useScenarioStore.getState().scenario,
    };
    useScenarioStore.getState().loadRecord(record);
    expect(useScenarioStore.getState().dirty).toBe(false);
    useScenarioStore.getState().markDirty();
    expect(useScenarioStore.getState().dirty).toBe(true);
    useScenarioStore.getState().markSaved({ ...record, id: "scn-test" });
    expect(useScenarioStore.getState().dirty).toBe(false);
    expect(useScenarioStore.getState().scenarioId).toBe("scn-test");
  });

  it("applies the resilient preset across nodes", () => {
    useScenarioStore.getState().applyResiliencePreset("resilient");
    const nodes = useScenarioStore.getState().scenario.topology.nodes;
    expect(nodes.some((node) => node.resilience.timeout.enabled)).toBe(true);
    expect(nodes.some((node) => node.resilience.circuitBreaker.enabled)).toBe(true);
    expect(nodes.some((node) => node.resilience.retries.enabled)).toBe(true);
    expect(useScenarioStore.getState().dirty).toBe(true);
  });
});
