import { compareResilience, validateScenario } from "@signalforge/simulation";
import { failureRequestSchema, startSimulationBodySchema } from "@signalforge/shared";
import { z } from "zod";
import { ApiError } from "../lib/errors.js";
import { resolveStartScenario } from "../scenarios/catalog.js";
import { paginationSchema, parseInput, runIdParamsSchema } from "../lib/validate.js";

const listQuerySchema = paginationSchema(100);
const failureRouteParamsSchema = runIdParamsSchema.extend({ failureId: z.string().min(1).max(80) }).strict();

function assertRunnable(scenario) {
  const issues = validateScenario(scenario).filter((issue) => issue.severity === "error");
  if (issues.length > 0) {
    throw new ApiError(
      422,
      "SIMULATION_INVALID",
      "The scenario has validation errors and cannot be simulated.",
      { issues },
    );
  }
}

export async function simulationRoutes(app, { repo, manager }) {
  app.post("/api/simulations/compare", async (request) => {
    const body = parseInput(startSimulationBodySchema, request.body, "Invalid comparison payload");
    const resolved = resolveStartScenario(repo, body);
    assertRunnable(resolved.scenario);
    return compareResilience(resolved.scenario);
  });

  app.post("/api/simulations", async (request, reply) => {
    const body = parseInput(startSimulationBodySchema, request.body, "Invalid simulation payload");
    const resolved = resolveStartScenario(repo, body);
    const result = manager.start({ ...resolved, speed: body.speed });
    return reply.code(201).send(result);
  });

  app.get("/api/simulations", async (request) => {
    const query = parseInput(listQuerySchema, request.query, "Invalid pagination parameters");
    return manager.list(query);
  });

  app.get("/api/simulations/:runId", async (request) => {
    const { runId } = parseInput(runIdParamsSchema, request.params);
    return manager.getSnapshot(runId);
  });

  app.post("/api/simulations/:runId/pause", async (request) => {
    const { runId } = parseInput(runIdParamsSchema, request.params);
    return manager.pause(runId);
  });

  app.post("/api/simulations/:runId/resume", async (request) => {
    const { runId } = parseInput(runIdParamsSchema, request.params);
    return manager.resume(runId);
  });

  app.post("/api/simulations/:runId/stop", async (request) => {
    const { runId } = parseInput(runIdParamsSchema, request.params);
    return manager.stop(runId);
  });

  app.post("/api/simulations/:runId/failures", async (request, reply) => {
    const { runId } = parseInput(runIdParamsSchema, request.params);
    const failure = parseInput(failureRequestSchema, request.body, "Invalid failure payload");
    const result = manager.injectFailure(runId, failure);
    return reply.code(201).send(result);
  });

  app.delete("/api/simulations/:runId/failures/:failureId", async (request) => {
    const { runId, failureId } = parseInput(failureRouteParamsSchema, request.params);
    const result = manager.clearFailure(runId, failureId);
    return { cleared: true, failureId, ...result };
  });
}
