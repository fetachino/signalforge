/** Thin typed-ish wrapper around the simulation Web Worker. */
export class LocalSimulationClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.disposed = false;
    if (typeof Worker === "undefined") {
      throw new Error("This browser does not support Web Workers, which SignalForge uses for simulation.");
    }
    this.worker = new Worker(new URL("./simulation-worker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = (event) => this.handle(event.data);
    this.worker.onerror = (event) => {
      this.handlers.onError?.(event.message || "The simulation worker crashed");
    };
  }

  handle(message) {
    if (this.disposed) return;
    switch (message?.type) {
      case "snapshot":
        this.handlers.onSnapshot?.({
          runId: null,
          info: { status: message.status, simTimeMs: message.simTimeMs, speed: message.speed },
          frame: message.frame,
          events: message.events ?? [],
          summary: message.summary,
          activeFailures: message.activeFailures ?? [],
        });
        break;
      case "telemetry":
        this.handlers.onTelemetry?.(message.frame, message.activeFailures ?? []);
        break;
      case "events":
        this.handlers.onEvents?.(message.events ?? []);
        break;
      case "state":
        this.handlers.onState?.(message);
        break;
      case "completed":
        this.handlers.onCompleted?.(message.summary);
        break;
      case "failure":
        this.handlers.onFailure?.(message.failure, message.activeFailures ?? []);
        break;
      case "failure-cleared":
        this.handlers.onFailureCleared?.(message.failureId, message.activeFailures ?? []);
        break;
      case "error":
        this.handlers.onError?.(message.message);
        break;
      default:
        break;
    }
  }

  start(scenario, { speed = 1 } = {}) {
    this.worker.postMessage({ type: "start", scenario, speed });
  }

  pause() {
    this.worker.postMessage({ type: "pause" });
  }

  resume() {
    this.worker.postMessage({ type: "resume" });
  }

  stop() {
    this.worker.postMessage({ type: "stop" });
  }

  step() {
    this.worker.postMessage({ type: "step" });
  }

  setSpeed(speed) {
    this.worker.postMessage({ type: "speed", speed });
  }

  injectFailure(failure) {
    this.worker.postMessage({ type: "failure", failure });
  }

  clearFailure(failureId) {
    this.worker.postMessage({ type: "clear-failure", failureId });
  }

  dispose() {
    this.disposed = true;
    this.worker.terminate();
  }
}
