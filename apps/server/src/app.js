import { existsSync } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/database.js";
import { ScenarioRepository } from "./db/scenario-repository.js";
import { SimulationManager } from "./simulation/manager.js";
import { attachRealtime } from "./realtime.js";
import { healthRoutes } from "./routes/health.js";
import { scenarioRoutes } from "./routes/scenarios.js";
import { simulationRoutes } from "./routes/simulations.js";
import { ApiError, errorPayload } from "./lib/errors.js";

export async function buildApp(options = {}) {
  const config = { ...loadConfig(options.env ?? process.env), ...(options.config ?? {}) };
  const app = Fastify({
    logger:
      options.logger ??
      (config.logLevel === "silent"
        ? false
        : { level: config.logLevel, redact: ["req.headers.authorization"] }),
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: config.trustProxy ?? false,
  });

  const db = options.db ?? openDatabase(config.dbPath);
  const repo = new ScenarioRepository(db);
  const manager = new SimulationManager({
    tickMs: config.tickMs,
    broadcastMs: config.broadcastMs,
    defaultSpeed: config.defaultSpeed,
    logger: app.log,
  });

  await app.register(cors, {
    origin: config.webOrigin,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  });
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'", "ws:", "wss:"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: "1 minute",
  });

  app.decorate("services", { config, db, repo, manager });

  let staticReady = false;

  // Error and not-found handlers must be installed at the root before child
  // route plugins are registered, otherwise those plugins inherit Fastify's
  // default envelope instead of this API's error contract.
  app.setNotFoundHandler((request, reply) => {
    if (
      staticReady &&
      request.method === "GET" &&
      !request.url.startsWith("/api/") &&
      !request.url.startsWith("/socket.io")
    ) {
      return reply.type("text/html").sendFile("index.html");
    }
    return reply
      .code(404)
      .send(errorPayload("NOT_FOUND", `Route ${request.method} ${request.url} was not found`));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send(errorPayload(error.code, error.message, error.details));
    }
    const status = Number(error.statusCode);
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return reply.status(status).send(errorPayload(error.code ?? "REQUEST_ERROR", error.message));
    }
    request.log.error({ err: error }, "unhandled request error");
    return reply.status(500).send(errorPayload("INTERNAL_ERROR", "An unexpected server error occurred."));
  });

  await app.register(healthRoutes, { config, db, manager });
  await app.register(scenarioRoutes, { repo });
  await app.register(simulationRoutes, { repo, manager });

  if (config.serveWeb) {
    if (existsSync(path.join(config.webDist, "index.html"))) {
      await app.register(fastifyStatic, {
        root: config.webDist,
        prefix: "/",
        decorateReply: true,
        index: "index.html",
        maxAge: "1h",
      });
      staticReady = true;
    } else {
      app.log.warn({ webDist: config.webDist }, "SERVE_WEB is enabled but no built web app was found");
    }
  }

  attachRealtime(app, manager, config, repo);

  app.addHook("onClose", async () => {
    manager.shutdown();
    if (!options.db) db.close();
  });

  return app;
}
