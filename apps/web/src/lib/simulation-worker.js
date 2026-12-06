import { SimulationEngine } from "@signalforge/simulation";

/**
 * The simulation runs here, off the main thread. The worker advances the engine
 * by fixed steps; timer frequency only decides how many steps happen per frame.
 * That keeps results identical to the headless and server runners for the same seed.
 */
let engine = null;
let timer = null;
let speed = 1;
let stepMs = 100;
let accumulator = 0;
let lastWall = 0;
let lastBroadcast = 0;
let eventCursor = 0;
const BROADCAST_MS = 100;

const post = (message) => self.postMessage(message);

function activeFailures() {
  return engine ? engine.getActiveFailures() : [];
}

function flushEvents() {
  if (!engine) return [];
  const all = engine.getEvents();
  const events = all.slice(eventCursor);
  eventCursor = all.length;
  if (events.length > 0) post({ type: "events", events });
  return events;
}

function postState(extra = {}) {
  if (!engine) return;
  post({
    type: "state",
    status: engine.getStatus(),
    simTimeMs: engine.getSimTimeMs(),
    durationMs: engine.getDurationMs(),
    speed,
    ...extra,
  });
}

function postTelemetry() {
  if (!engine) return;
  const frame = engine.getFrame();
  if (!frame) return;
  post({ type: "telemetry", frame, activeFailures: activeFailures() });
}

function stopTimer() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function complete() {
  stopTimer();
  flushEvents();
  postTelemetry();
  post({ type: "completed", summary: engine.getSummary() });
  postState();
}

function startTimer() {
  stopTimer();
  lastWall = performance.now();
  accumulator = 0;
  timer = self.setInterval(advance, 50);
}

function advance() {
  if (!engine || engine.getStatus() !== "running") return;
  const now = performance.now();
  const elapsed = Math.min(500, now - lastWall);
  lastWall = now;
  accumulator += elapsed * speed;
  let stepped = 0;
  while (accumulator >= stepMs && engine.getStatus() === "running" && stepped < 200) {
    engine.step();
    accumulator -= stepMs;
    stepped += 1;
    flushEvents();
    if (engine.getStatus() !== "running") break;
  }
  if (stepped === 0) return;
  if (engine.getStatus() === "completed") {
    complete();
    return;
  }
  if (now - lastBroadcast >= BROADCAST_MS) {
    lastBroadcast = now;
    postTelemetry();
    postState();
  }
}

function start(payload) {
  stopTimer();
  speed = Number(payload.speed) || 1;
  stepMs = Math.min(2000, Math.max(10, Number(payload.scenario?.simulation?.stepMs) || 100));
  engine = new SimulationEngine(payload.scenario);
  engine.start();
  engine.step();
  eventCursor = 0;
  const events = engine.getEvents();
  eventCursor = events.length;
  lastBroadcast = performance.now();
  post({
    type: "snapshot",
    frame: engine.getFrame(),
    events,
    summary: engine.getSummary(),
    activeFailures: activeFailures(),
    status: engine.getStatus(),
    simTimeMs: engine.getSimTimeMs(),
    durationMs: engine.getDurationMs(),
    speed,
  });
  if (engine.getStatus() === "completed") {
    post({ type: "completed", summary: engine.getSummary() });
    return;
  }
  startTimer();
}

self.onmessage = (event) => {
  const message = event.data ?? {};
  try {
    switch (message.type) {
      case "start":
        start(message);
        break;
      case "pause":
        if (!engine) throw new Error("No simulation is loaded");
        engine.pause();
        stopTimer();
        flushEvents();
        postTelemetry();
        postState();
        break;
      case "resume":
        if (!engine) throw new Error("No simulation is loaded");
        if (engine.getStatus() === "paused") {
          engine.resume();
          startTimer();
          postState();
        }
        break;
      case "stop":
        if (!engine) throw new Error("No simulation is loaded");
        engine.stop();
        stopTimer();
        flushEvents();
        postTelemetry();
        postState({ summary: engine.getSummary() });
        break;
      case "step": {
        if (!engine) throw new Error("No simulation is loaded");
        if (engine.getStatus() !== "paused") throw new Error("Pause the simulation before stepping");
        engine.resume();
        engine.step();
        engine.pause();
        flushEvents();
        postTelemetry();
        if (engine.getStatus() === "completed") {
          post({ type: "completed", summary: engine.getSummary() });
        } else {
          postState();
        }
        break;
      }
      case "speed":
        speed = Math.min(8, Math.max(0.25, Number(message.speed) || 1));
        lastWall = performance.now();
        accumulator = 0;
        postState();
        break;
      case "failure": {
        if (!engine) throw new Error("No simulation is loaded");
        const failure = engine.injectFailure(message.failure);
        flushEvents();
        post({ type: "failure", failure, activeFailures: activeFailures() });
        postState();
        break;
      }
      case "clear-failure": {
        if (!engine) throw new Error("No simulation is loaded");
        const cleared = engine.clearFailure(message.failureId);
        if (!cleared) throw new Error("That failure is no longer active");
        flushEvents();
        post({ type: "failure-cleared", failureId: message.failureId, activeFailures: activeFailures() });
        postState();
        break;
      }
      default:
        break;
    }
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : "Simulation worker failed" });
  }
};
