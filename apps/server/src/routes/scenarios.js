import { scenarioConfigSchema, scenarioWriteSchema, formatZodIssues } from "@signalforge/shared";
import { validateScenario } from "@signalforge/simulation";
import {
  createUserScenario,
  deleteUserScenario,
  duplicateScenario,
  listScenarioRecords,
  requireScenarioRecord,
  updateUserScenario,
} from "../scenarios/catalog.js";
import {
  duplicateBodySchema,
  paginationSchema,
  parseInput,
  scenarioIdParamsSchema,
} from "../lib/validate.js";

const listQuerySchema = paginationSchema(200);

export async function scenarioRoutes(app, { repo }) {
  app.get("/api/scenarios", async (request) => {
    const query = parseInput(listQuerySchema, request.query, "Invalid pagination parameters");
    return listScenarioRecords(repo, query);
  });

  app.post("/api/scenarios/validate", async (request) => {
    const parsed = scenarioConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return {
        valid: false,
        issues: formatZodIssues(parsed.error).map((issue) => ({
          code: "SCHEMA_INVALID",
          severity: "error",
          path: issue.path,
          message: issue.message,
        })),
      };
    }
    const issues = validateScenario(parsed.data);
    return { valid: !issues.some((issue) => issue.severity === "error"), issues };
  });

  app.post("/api/scenarios", async (request, reply) => {
    const input = parseInput(scenarioWriteSchema, request.body, "Invalid scenario payload");
    const record = createUserScenario(repo, input);
    return reply.code(201).send(record);
  });

  app.get("/api/scenarios/:id", async (request) => {
    const { id } = parseInput(scenarioIdParamsSchema, request.params);
    return requireScenarioRecord(repo, id);
  });

  app.put("/api/scenarios/:id", async (request) => {
    const { id } = parseInput(scenarioIdParamsSchema, request.params);
    const input = parseInput(scenarioWriteSchema, request.body, "Invalid scenario payload");
    return updateUserScenario(repo, id, input);
  });

  app.delete("/api/scenarios/:id", async (request, reply) => {
    const { id } = parseInput(scenarioIdParamsSchema, request.params);
    deleteUserScenario(repo, id);
    return reply.code(204).send();
  });

  app.post("/api/scenarios/:id/duplicate", async (request, reply) => {
    const { id } = parseInput(scenarioIdParamsSchema, request.params);
    const body = parseInput(duplicateBodySchema, request.body ?? {}, "Invalid duplicate payload");
    const record = duplicateScenario(repo, id, body.name);
    return reply.code(201).send(record);
  });
}
