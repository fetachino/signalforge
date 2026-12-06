import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createEdge, createNode, createTrafficConfig, createEmptyScenario } from "@signalforge/shared";
import { runSimulation } from "../dist/index.js";

const SIZES = [10, 50, 100, 250, 500];
const REPETITIONS = 2;
const DURATION_MS = 5_000;
const RPS = 500;

function makeFanoutScenario(nodeCount) {
  const scenario = createEmptyScenario();
  scenario.simulation = { seed: 2026, stepMs: 100, metricsWindowMs: 1000, sampleBudgetPerStep: 3000 };
  scenario.traffic = createTrafficConfig({
    profile: "steady",
    sources: [{ nodeId: "bench-gateway", rps: RPS }],
    durationMs: DURATION_MS,
  });
  const gateway = createNode("gateway", {
    id: "bench-gateway",
    name: "Benchmark Gateway",
    capacity: 1_000_000_000,
    latencyMs: 0,
    maxQueue: 10_000_000,
  });
  const database = createNode("database", {
    id: "bench-db",
    name: "Benchmark Database",
    capacity: 1_000_000_000,
    latencyMs: 0,
    maxQueue: 10_000_000,
  });
  const nodes = [gateway, database];
  const edges = [];
  for (let index = 0; index < nodeCount - 2; index += 1) {
    const id = `bench-service-${index}`;
    nodes.push(
      createNode("service", {
        id,
        name: `Service ${index}`,
        capacity: 1_000_000_000,
        latencyMs: 0,
        maxQueue: 10_000_000,
        position: { x: 200, y: index * 20 },
      }),
    );
    edges.push(createEdge("bench-gateway", id, { latencyMs: 0 }));
    edges.push(createEdge(id, "bench-db", { latencyMs: 0 }));
  }
  scenario.topology = { nodes, edges };
  return scenario;
}

const rows = [];

// Warm the JIT with the smallest topology before measuring.
runSimulation(makeFanoutScenario(10), { frameEveryNSteps: 0 });

for (const size of SIZES) {
  const scenario = makeFanoutScenario(size);
  const wallTimes = [];
  let result;
  for (let repetition = 0; repetition < REPETITIONS; repetition += 1) {
    const started = performance.now();
    result = runSimulation(scenario, { frameEveryNSteps: 0 });
    wallTimes.push(performance.now() - started);
  }
  const bestMs = Math.min(...wallTimes);
  const meanMs = wallTimes.reduce((sum, value) => sum + value, 0) / wallTimes.length;
  const steps = result.summary.steps;
  rows.push({
    nodes: scenario.topology.nodes.length,
    edges: scenario.topology.edges.length,
    requests: result.summary.totalRequests,
    errors: result.summary.totalFailures,
    events: result.summary.eventCount,
    steps,
    simDurationMs: DURATION_MS,
    wallMsBest: Number(bestMs.toFixed(1)),
    wallMsMean: Number(meanMs.toFixed(1)),
    stepsPerSecond: Number(((steps / bestMs) * 1000).toFixed(1)),
    simulatedRps: Number(((result.summary.totalRequests / DURATION_MS) * 1000).toFixed(1)),
  });
}

const report = {
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version,
  platform: `${process.platform} ${process.arch}`,
  cpu: os.cpus()[0]?.model ?? "unknown",
  totalMemoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
  configuration: {
    topology: "star: gateway → N services → database",
    sizes: SIZES,
    repetitions: REPETITIONS,
    durationMs: DURATION_MS,
    requestsPerSecond: RPS,
    sampleBudgetPerStep: 3000,
    notes: "Wall time covers scenario construction plus a full headless run; frames were disabled.",
  },
  results: rows,
};

const here = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(here, "results"), { recursive: true });
writeFileSync(path.join(here, "results", "benchmark.json"), JSON.stringify(report, null, 2) + "\n");

console.log(`SignalForge simulation benchmark — Node ${process.version}, ${report.cpu}`);
console.log("nodes\tedges\tsteps\twall ms (best)\tsteps/s\tsim requests\tsimulated rps");
for (const row of rows) {
  console.log(
    `${row.nodes}\t${row.edges}\t${row.steps}\t${row.wallMsBest.toFixed(1)}\t\t${row.stepsPerSecond.toFixed(0)}\t\t${row.requests}\t\t${row.simulatedRps.toFixed(0)}`,
  );
}
console.log(`\nWrote ${path.join(here, "results", "benchmark.json")}`);
