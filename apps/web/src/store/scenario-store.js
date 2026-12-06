import { create } from "zustand";
import {
  SCENARIO_EXAMPLES,
  cloneScenario,
  createEdge,
  createEmptyScenario,
  createExampleScenario,
  createFailureId,
  createNode,
} from "@signalforge/shared";
import { applyResilienceMode, validateScenario } from "@signalforge/simulation";
import { autoLayout } from "../lib/layout.js";

const first = SCENARIO_EXAMPLES[0];

function initialMetadata(seed) {
  return {
    scenarioId: seed.id,
    scenarioName: seed.name,
    description: seed.description,
    tags: [...seed.tags],
    builtin: true,
    dirty: false,
  };
}

function normalizeSelection(selection) {
  return selection?.kind && selection?.id ? selection : { kind: null, id: null };
}

export const useScenarioStore = create((set, get) => ({
  scenario: cloneScenario(first.scenario),
  ...initialMetadata(first),
  selection: { kind: null, id: null },
  inspectorTab: "properties",

  setMetadata(patch) {
    set((state) => ({
      ...state,
      ...patch,
      tags: patch.tags ? [...patch.tags] : state.tags,
      dirty: true,
    }));
  },

  loadRecord(record) {
    if (!record?.scenario) throw new Error("Scenario record is missing its topology");
    set({
      scenario: cloneScenario(record.scenario),
      scenarioId: record.id ?? null,
      scenarioName: record.name,
      description: record.description ?? "",
      tags: [...(record.tags ?? [])],
      builtin: Boolean(record.builtin),
      dirty: false,
      selection: { kind: null, id: null },
      inspectorTab: "properties",
    });
  },

  loadExample(id) {
    const seed = SCENARIO_EXAMPLES.find((example) => example.id === id);
    if (!seed) return false;
    set({
      scenario: createExampleScenario(id),
      ...initialMetadata(seed),
      selection: { kind: null, id: null },
      inspectorTab: "properties",
    });
    return true;
  },

  newScenario() {
    const scenario = createEmptyScenario();
    scenario.traffic.durationMs = 30000;
    scenario.traffic.rampUpMs = 5000;
    scenario.traffic.spikeStartMs = 10000;
    scenario.traffic.spikeDurationMs = 8000;
    set({
      scenario,
      scenarioId: null,
      scenarioName: "Untitled topology",
      description: "",
      tags: [],
      builtin: false,
      dirty: true,
      selection: { kind: null, id: null },
      inspectorTab: "properties",
    });
  },

  markDirty() {
    set({ dirty: true });
  },

  markSaved(record) {
    set({
      scenarioId: record.id,
      scenarioName: record.name,
      description: record.description ?? get().description,
      tags: [...(record.tags ?? get().tags)],
      builtin: false,
      dirty: false,
    });
  },

  setSelection(kind, id) {
    set({ selection: { kind: kind && id ? kind : null, id: kind && id ? id : null } });
  },

  clearSelection() {
    set({ selection: { kind: null, id: null } });
  },

  setInspectorTab(inspectorTab) {
    set({ inspectorTab });
  },

  updateNode(id, patch) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          ...state.scenario.topology,
          nodes: state.scenario.topology.nodes.map((node) =>
            node.id === id
              ? {
                  ...node,
                  ...patch,
                  position: patch.position ?? node.position,
                  resilience: node.resilience,
                }
              : node,
          ),
        },
      },
      dirty: true,
    }));
  },

  updateResilience(id, policy, patch) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          ...state.scenario.topology,
          nodes: state.scenario.topology.nodes.map((node) =>
            node.id === id
              ? {
                  ...node,
                  resilience: {
                    ...node.resilience,
                    [policy]: { ...node.resilience[policy], ...patch },
                  },
                }
              : node,
          ),
        },
      },
      dirty: true,
    }));
  },

  addNode(kind, position = { x: 120, y: 120 }) {
    const state = get();
    if (state.scenario.topology.nodes.length >= 500) {
      return { ok: false, message: "Topologies are limited to 500 components." };
    }
    let node = createNode(kind, { position });
    const ids = new Set(state.scenario.topology.nodes.map((item) => item.id));
    let suffix = 2;
    while (ids.has(node.id)) {
      node = createNode(kind, { position, name: `${node.name} ${suffix}` });
      suffix += 1;
    }
    const nextTraffic = { ...state.scenario.traffic, sources: [...state.scenario.traffic.sources] };
    if (kind === "gateway" && nextTraffic.sources.length === 0) {
      nextTraffic.sources.push({ nodeId: node.id, rps: 50 });
    }
    set({
      scenario: {
        ...state.scenario,
        topology: { ...state.scenario.topology, nodes: [...state.scenario.topology.nodes, node] },
        traffic: nextTraffic,
      },
      selection: { kind: "node", id: node.id },
      inspectorTab: "properties",
      dirty: true,
    });
    return { ok: true, node };
  },

  removeNode(id) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          nodes: state.scenario.topology.nodes.filter((node) => node.id !== id),
          edges: state.scenario.topology.edges.filter((edge) => edge.source !== id && edge.target !== id),
        },
        traffic: {
          ...state.scenario.traffic,
          sources: state.scenario.traffic.sources.filter((source) => source.nodeId !== id),
        },
        failures: state.scenario.failures.filter((failure) => failure.nodeId !== id),
      },
      selection: state.selection.id === id ? { kind: null, id: null } : state.selection,
      dirty: true,
    }));
  },

  connectNodes(source, target) {
    const state = get();
    if (!source || !target) return { ok: false, message: "Pick a source and a target." };
    if (source === target) return { ok: false, message: "A component cannot depend on itself." };
    const ids = new Set(state.scenario.topology.nodes.map((node) => node.id));
    if (!ids.has(source) || !ids.has(target)) return { ok: false, message: "Unknown component." };
    if (state.scenario.topology.edges.some((edge) => edge.source === source && edge.target === target)) {
      return { ok: false, message: "That dependency already exists." };
    }
    if (state.scenario.topology.edges.length >= 2000) {
      return { ok: false, message: "Topologies are limited to 2,000 dependencies." };
    }
    const edge = createEdge(source, target);
    const candidate = {
      ...state.scenario,
      topology: {
        ...state.scenario.topology,
        edges: [...state.scenario.topology.edges, edge],
      },
    };
    const cycle = validateScenario(candidate).find((issue) => issue.code === "DEPENDENCY_CYCLE");
    if (cycle) return { ok: false, message: cycle.message };
    set({
      scenario: candidate,
      selection: { kind: "edge", id: edge.id },
      inspectorTab: "properties",
      dirty: true,
    });
    return { ok: true, edge };
  },

  updateEdge(id, patch) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          ...state.scenario.topology,
          edges: state.scenario.topology.edges.map((edge) => (edge.id === id ? { ...edge, ...patch } : edge)),
        },
      },
      dirty: true,
    }));
  },

  removeEdge(id) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          ...state.scenario.topology,
          edges: state.scenario.topology.edges.filter((edge) => edge.id !== id),
        },
      },
      selection: state.selection.id === id ? { kind: null, id: null } : state.selection,
      dirty: true,
    }));
  },

  deleteSelection() {
    const { selection } = get();
    if (selection.kind === "node") get().removeNode(selection.id);
    if (selection.kind === "edge") get().removeEdge(selection.id);
  },

  setPositions(positions) {
    if (!positions?.length) return;
    const byId = new Map(positions.map((item) => [item.id, item.position]));
    set((state) => ({
      scenario: {
        ...state.scenario,
        topology: {
          ...state.scenario.topology,
          nodes: state.scenario.topology.nodes.map((node) =>
            byId.has(node.id) ? { ...node, position: { ...node.position, ...byId.get(node.id) } } : node,
          ),
        },
      },
      dirty: true,
    }));
  },

  autoLayout() {
    const positions = autoLayout(get().scenario);
    get().setPositions(positions);
  },

  updateTrafficSource(nodeId, rps) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        traffic: {
          ...state.scenario.traffic,
          sources: state.scenario.traffic.sources.map((source) =>
            source.nodeId === nodeId ? { ...source, rps: Math.max(0, Number(rps) || 0) } : source,
          ),
        },
      },
      dirty: true,
    }));
  },

  addTrafficSource(nodeId) {
    const state = get();
    const target = nodeId ?? state.scenario.topology.nodes[0]?.id;
    if (!target) return { ok: false, message: "Add a component first." };
    if (state.scenario.traffic.sources.some((source) => source.nodeId === target)) {
      return { ok: false, message: "That component is already an entry point." };
    }
    set({
      scenario: {
        ...state.scenario,
        traffic: {
          ...state.scenario.traffic,
          sources: [...state.scenario.traffic.sources, { nodeId: target, rps: 50 }],
        },
      },
      dirty: true,
    });
    return { ok: true };
  },

  removeTrafficSource(nodeId) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        traffic: {
          ...state.scenario.traffic,
          sources: state.scenario.traffic.sources.filter((source) => source.nodeId !== nodeId),
        },
      },
      dirty: true,
    }));
  },

  updateTraffic(patch) {
    set((state) => ({
      scenario: { ...state.scenario, traffic: { ...state.scenario.traffic, ...patch } },
      dirty: true,
    }));
  },

  updateSimulation(patch) {
    set((state) => ({
      scenario: { ...state.scenario, simulation: { ...state.scenario.simulation, ...patch } },
      dirty: true,
    }));
  },

  addFailure(overrides = {}) {
    const state = get();
    const nodeId = overrides.nodeId ?? state.scenario.topology.nodes[0]?.id;
    if (!nodeId) return { ok: false, message: "Add a component first." };
    const failure = {
      id: createFailureId(),
      nodeId,
      type: "unavailable",
      magnitude: 1,
      startAtMs: 5000,
      durationMs: 10000,
      ...overrides,
    };
    set({
      scenario: { ...state.scenario, failures: [...state.scenario.failures, failure] },
      dirty: true,
    });
    return { ok: true, failure };
  },

  updateFailure(id, patch) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        failures: state.scenario.failures.map((failure) =>
          failure.id === id ? { ...failure, ...patch } : failure,
        ),
      },
      dirty: true,
    }));
  },

  removeFailure(id) {
    set((state) => ({
      scenario: {
        ...state.scenario,
        failures: state.scenario.failures.filter((failure) => failure.id !== id),
      },
      dirty: true,
    }));
  },

  applyResiliencePreset(mode) {
    set((state) => ({ scenario: applyResilienceMode(state.scenario, mode), dirty: true }));
  },
}));

export function selectedNode(state = useScenarioStore.getState()) {
  if (state.selection.kind !== "node") return null;
  return state.scenario.topology.nodes.find((node) => node.id === state.selection.id) ?? null;
}

export function selectedEdge(state = useScenarioStore.getState()) {
  if (state.selection.kind !== "edge") return null;
  return state.scenario.topology.edges.find((edge) => edge.id === state.selection.id) ?? null;
}

export { normalizeSelection };
