import { Server } from "socket.io";
import { failureRequestSchema, startSimulationBodySchema } from "@signalforge/shared";
import { z } from "zod";
import { ApiError } from "./lib/errors.js";
import { parseInput } from "./lib/validate.js";
import { resolveStartScenario } from "./scenarios/catalog.js";

const runPayloadSchema = z.object({ runId: z.string().min(1).max(80) }).strict();
const socketFailureSchema = z
  .object({ runId: z.string().min(1).max(80), failure: failureRequestSchema })
  .strict();
const clearFailureSchema = z
  .object({ runId: z.string().min(1).max(80), failureId: z.string().min(1).max(80) })
  .strict();

const roomFor = (runId) => `run:${runId}`;

function socketError(error) {
  if (error instanceof ApiError) return { code: error.code, message: error.message };
  return { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Unexpected error" };
}

function fail(socket, ack, error) {
  const payload = socketError(error);
  socket.emit("simulation:error", payload);
  ack?.({ ok: false, error: payload.message });
}

function joinRun(socket, runId) {
  for (const room of socket.rooms) {
    if (room.startsWith("run:") && room !== roomFor(runId)) socket.leave(room);
  }
  socket.join(roomFor(runId));
}

export function attachRealtime(app, manager, config, repo) {
  const io = new Server(app.server, {
    serveClient: false,
    cors: { origin: config.webOrigin, methods: ["GET", "POST"] },
  });

  const onFrame = ({ runId, frame, activeFailures }) =>
    io.to(roomFor(runId)).emit("simulation:telemetry", { runId, frame, activeFailures });
  const onEvent = ({ runId, event }) => io.to(roomFor(runId)).emit("simulation:event", { runId, event });
  const onState = ({ runId, info }) => {
    io.to(roomFor(runId)).emit("simulation:state", {
      runId,
      status: info.status,
      simTimeMs: info.simTimeMs,
      speed: info.speed,
    });
  };
  const onRunError = (payload) => {
    io.to(roomFor(payload.runId)).emit("simulation:error", {
      runId: payload.runId,
      code: payload.code,
      message: payload.message,
    });
  };

  manager.on("frame", onFrame);
  manager.on("event", onEvent);
  manager.on("state", onState);
  manager.on("run-error", onRunError);

  io.on("connection", (socket) => {
    socket.emit("server:notice", { message: "Connected to the SignalForge simulation service." });

    socket.on("simulation:start", (payload, ack) => {
      try {
        const body = parseInput(startSimulationBodySchema, payload, "Invalid simulation payload");
        const resolved = resolveStartScenario(repo, body);
        const result = manager.start({ ...resolved, speed: body.speed });
        joinRun(socket, result.runId);
        socket.emit("simulation:snapshot", manager.getSnapshot(result.runId));
        ack?.({ ok: true, runId: result.runId });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:attach", (payload, ack) => {
      try {
        const { runId } = parseInput(runPayloadSchema, payload, "Invalid attach payload");
        const snapshot = manager.getSnapshot(runId);
        joinRun(socket, runId);
        socket.emit("simulation:snapshot", snapshot);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:pause", (payload, ack) => {
      try {
        const { runId } = parseInput(runPayloadSchema, payload, "Invalid pause payload");
        manager.pause(runId);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:resume", (payload, ack) => {
      try {
        const { runId } = parseInput(runPayloadSchema, payload, "Invalid resume payload");
        manager.resume(runId);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:stop", (payload, ack) => {
      try {
        const { runId } = parseInput(runPayloadSchema, payload, "Invalid stop payload");
        manager.stop(runId);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:failure", (payload, ack) => {
      try {
        const parsed = parseInput(socketFailureSchema, payload, "Invalid failure payload");
        manager.injectFailure(parsed.runId, parsed.failure);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });

    socket.on("simulation:clear-failure", (payload, ack) => {
      try {
        const parsed = parseInput(clearFailureSchema, payload, "Invalid failure payload");
        manager.clearFailure(parsed.runId, parsed.failureId);
        ack?.({ ok: true });
      } catch (error) {
        fail(socket, ack, error);
      }
    });
  });

  app.decorate("io", io);
  app.addHook("onClose", async () => {
    manager.off("frame", onFrame);
    manager.off("event", onEvent);
    manager.off("state", onState);
    manager.off("run-error", onRunError);
    await new Promise((resolve) => io.close(resolve));
  });
  return io;
}
