import { z } from "zod";
import {
  FAILURE_TYPES,
  NODE_KINDS,
  TRAFFIC_PROFILES,
  type ResilienceConfig,
  type ScenarioConfig,
  type TopologyEdge,
  type TopologyNode,
  type FailureSpec,
  type TrafficConfig,
  type SimulationConfig,
} from "./types.js";

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(ID_PATTERN, "Use letters, numbers, dots, dashes or underscores (max 64 characters)");

export const retryPolicySchema = z
  .object({
    enabled: z.boolean(),
    maxAttempts: z.number().int().min(1).max(10),
    backoffMs: z.number().min(0).max(60_000),
  })
  .strict();

export const circuitBreakerPolicySchema = z
  .object({
    enabled: z.boolean(),
    failureThreshold: z.number().int().min(1).max(10_000),
    windowMs: z.number().min(100).max(600_000),
    openMs: z.number().min(100).max(600_000),
    halfOpenMaxCalls: z.number().int().min(1).max(1000),
  })
  .strict();

export const timeoutPolicySchema = z
  .object({ enabled: z.boolean(), timeoutMs: z.number().min(1).max(120_000) })
  .strict();

export const bulkheadPolicySchema = z
  .object({ enabled: z.boolean(), maxConcurrent: z.number().int().min(1).max(100_000) })
  .strict();

export const cachePolicySchema = z
  .object({
    enabled: z.boolean(),
    hitRate: z.number().min(0).max(1),
    ttlMs: z.number().min(0).max(3_600_000),
  })
  .strict();

export const rateLimitPolicySchema = z
  .object({ enabled: z.boolean(), maxRps: z.number().min(0.1).max(1_000_000) })
  .strict();

export const resilienceSchema: z.ZodType<ResilienceConfig> = z
  .object({
    retries: retryPolicySchema,
    circuitBreaker: circuitBreakerPolicySchema,
    timeout: timeoutPolicySchema,
    bulkhead: bulkheadPolicySchema,
    cache: cachePolicySchema,
    rateLimit: rateLimitPolicySchema,
  })
  .strict();

export const positionSchema = z
  .object({ x: z.number().min(-100_000).max(100_000), y: z.number().min(-100_000).max(100_000) })
  .strict();

export const topologyNodeSchema: z.ZodType<TopologyNode> = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(80),
    kind: z.enum(NODE_KINDS),
    capacity: z.number().min(0.1).max(1_000_000),
    instances: z.number().int().min(1).max(100),
    latencyMs: z.number().min(0).max(60_000),
    failureProbability: z.number().min(0).max(1),
    maxQueue: z.number().min(1).max(1_000_000),
    resilience: resilienceSchema,
    position: positionSchema,
    notes: z.string().max(500).optional(),
  })
  .strict();

export const topologyEdgeSchema: z.ZodType<TopologyEdge> = z
  .object({
    id: idSchema,
    source: idSchema,
    target: idSchema,
    latencyMs: z.number().min(0).max(10_000),
    errorRate: z.number().min(0).max(1),
    callsPerRequest: z.number().min(0.1).max(10),
  })
  .strict();

export const trafficSourceSchema = z
  .object({ nodeId: idSchema, rps: z.number().min(0).max(1_000_000) })
  .strict();

export const trafficConfigSchema: z.ZodType<TrafficConfig> = z
  .object({
    profile: z.enum(TRAFFIC_PROFILES),
    sources: z.array(trafficSourceSchema).max(50),
    durationMs: z.number().int().min(1000).max(3_600_000),
    rampUpMs: z.number().int().min(100).max(600_000).optional(),
    spikeStartMs: z.number().int().min(0).max(3_600_000).optional(),
    spikeDurationMs: z.number().int().min(100).max(600_000).optional(),
    spikeMultiplier: z.number().min(1).max(20).optional(),
  })
  .strict();

export const failureSpecSchema: z.ZodType<FailureSpec> = z
  .object({
    id: idSchema,
    nodeId: idSchema,
    type: z.enum(FAILURE_TYPES),
    magnitude: z.number().min(0).max(60_000),
    startAtMs: z.number().min(0).max(3_600_000),
    durationMs: z.number().int().min(100).max(3_600_000).nullable(),
  })
  .strict();

export const simulationConfigSchema: z.ZodType<SimulationConfig> = z
  .object({
    seed: z.number().int().min(0).max(2_147_483_647),
    stepMs: z.number().int().min(10).max(2000),
    metricsWindowMs: z.number().int().min(200).max(10_000).optional(),
    sampleBudgetPerStep: z.number().int().min(100).max(20_000).optional(),
  })
  .strict();

export const scenarioConfigSchema: z.ZodType<ScenarioConfig> = z
  .object({
    version: z.literal(1),
    topology: z
      .object({
        nodes: z.array(topologyNodeSchema).max(500),
        edges: z.array(topologyEdgeSchema).max(2000),
      })
      .strict(),
    traffic: trafficConfigSchema,
    failures: z.array(failureSpecSchema).max(100),
    simulation: simulationConfigSchema,
  })
  .strict();

export const scenarioWriteSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().max(2000).default(""),
    tags: z.array(z.string().trim().min(1).max(24)).max(12).default([]),
    scenario: scenarioConfigSchema,
  })
  .strict();
export type ScenarioWriteInput = z.infer<typeof scenarioWriteSchema>;

export const scenarioUpdateSchema = scenarioWriteSchema;
export type ScenarioUpdateInput = z.infer<typeof scenarioUpdateSchema>;

export const startSimulationBodySchema = z
  .object({
    scenarioId: z.string().min(1).max(128).optional(),
    scenario: scenarioConfigSchema.optional(),
    speed: z.number().min(0.25).max(8).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.scenarioId) !== Boolean(value.scenario), {
    message: "Provide exactly one of scenarioId or scenario",
    path: ["scenarioId"],
  });
export type StartSimulationBody = z.infer<typeof startSimulationBodySchema>;

export const failureRequestSchema = z
  .object({
    nodeId: idSchema,
    type: z.enum(FAILURE_TYPES),
    magnitude: z.number().min(0).max(60_000),
    durationMs: z.number().int().min(100).max(3_600_000).nullable().optional(),
  })
  .strict();
export type FailureRequestInput = z.infer<typeof failureRequestSchema>;

export const idParamSchema = z.object({ id: z.string().min(1).max(128) }).strict();

export const speedSchema = z.object({ speed: z.number().min(0.25).max(8).optional() }).strict();

/** Format a Zod error into a compact, user-facing list. */
export function formatZodIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join(".") : "(root)",
    message: issue.message,
  }));
}
