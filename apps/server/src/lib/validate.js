import { formatZodIssues } from "@signalforge/shared";
import { z } from "zod";
import { ApiError } from "./errors.js";

export function parseInput(schema, value, message = "Request validation failed") {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "VALIDATION_ERROR", message, { issues: formatZodIssues(result.error) });
  }
  return result.data;
}

export function paginationSchema(maxLimit = 200) {
  return z
    .object({
      limit: z.coerce.number().int().min(1).max(maxLimit).default(100),
      offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    })
    .strict();
}

export const runIdParamsSchema = z.object({ runId: z.string().min(1).max(80) }).strict();
export const scenarioIdParamsSchema = z.object({ id: z.string().min(1).max(128) }).strict();
export const duplicateBodySchema = z
  .object({ name: z.string().trim().min(1).max(80).optional() })
  .strict()
  .default({});
