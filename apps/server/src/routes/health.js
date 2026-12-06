export async function healthRoutes(app, { config, db, manager }) {
  app.get("/api/health", { config: { rateLimit: false } }, async (request, reply) => {
    try {
      db.prepare("SELECT 1 AS ok").get();
    } catch (error) {
      request.log.error({ err: error }, "health database check failed");
      return reply.code(503).send({
        status: "unavailable",
        service: "signalforge",
        database: "error",
        activeRuns: manager.activeCount(),
      });
    }
    return {
      status: "ok",
      service: "signalforge",
      version: "0.1.0",
      environment: config.env,
      uptimeSeconds: Math.round(process.uptime()),
      activeRuns: manager.activeCount(),
      database: "ok",
      time: new Date().toISOString(),
    };
  });
}
