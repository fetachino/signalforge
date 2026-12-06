import { io } from "socket.io-client";
import { api, apiOrigin } from "./api.js";

/**
 * Server-backed run. Start/attach/control travel over Socket.IO; failures and
 * final snapshots use the REST API because those responses carry identifiers
 * and aggregate summaries that the UI needs.
 */
export class ServerSimulationClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.runId = null;
    this.disposed = false;
    this.socket = io(apiOrigin(), {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 600,
      timeout: 8000,
    });

    this.socket.on("connect", () => {
      this.handlers.onConnection?.("connected");
      if (this.runId) {
        this.socket.emit("simulation:attach", { runId: this.runId }, (ack) => {
          if (!ack?.ok) this.handlers.onError?.(ack?.error ?? "Could not reattach to the run");
        });
      }
    });
    this.socket.on("disconnect", (reason) => {
      this.handlers.onConnection?.(reason === "io client disconnect" ? "closed" : "reconnecting");
    });
    this.socket.on("connect_error", (error) => {
      this.handlers.onConnection?.("offline");
      this.handlers.onError?.(error?.message || "Could not connect to the simulation server");
    });
    this.socket.on("simulation:snapshot", (snapshot) => {
      this.runId = snapshot.runId ?? this.runId;
      this.handlers.onSnapshot?.(snapshot);
    });
    this.socket.on("simulation:telemetry", ({ frame, activeFailures }) => {
      this.handlers.onTelemetry?.(frame, activeFailures ?? []);
    });
    this.socket.on("simulation:event", ({ event }) => {
      if (event) this.handlers.onEvents?.([event]);
    });
    this.socket.on("simulation:state", (state) => {
      this.handlers.onState?.(state);
      if (state?.status === "completed" && this.runId) {
        api
          .getSnapshot(this.runId)
          .then((snapshot) => this.handlers.onSnapshot?.(snapshot))
          .catch(() => undefined);
      }
    });
    this.socket.on("simulation:error", (payload) => {
      this.handlers.onError?.(payload?.message || "The server simulation reported an error");
    });
  }

  emitAck(event, payload, timeout = 12000) {
    return new Promise((resolve, reject) => {
      this.socket.timeout(timeout).emit(event, payload, (error, ack) => {
        if (error) return reject(new Error(`${event} timed out`));
        if (!ack?.ok) return reject(new Error(ack?.error ?? `${event} failed`));
        return resolve(ack);
      });
    });
  }

  async start(scenario, { speed = 1 } = {}) {
    const ack = await this.emitAck("simulation:start", { scenario, speed });
    this.runId = ack.runId;
    return ack;
  }

  async pause() {
    await this.emitAck("simulation:pause", { runId: this.runId });
  }

  async resume() {
    await this.emitAck("simulation:resume", { runId: this.runId });
  }

  async stop() {
    await this.emitAck("simulation:stop", { runId: this.runId });
  }

  async injectFailure(failure) {
    const response = await api.injectFailure(this.runId, failure);
    this.handlers.onFailure?.(response.failure, response.activeFailures ?? []);
    return response.failure;
  }

  async clearFailure(failureId) {
    const response = await api.clearFailure(this.runId, failureId);
    this.handlers.onFailureCleared?.(failureId, response.activeFailures ?? []);
    return response;
  }

  dispose() {
    this.disposed = true;
    this.socket.disconnect();
  }
}
