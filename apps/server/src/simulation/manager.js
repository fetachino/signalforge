import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { SimulationEngine, validateScenario } from "@signalforge/simulation";
import { ApiError, conflict, notFound } from "../lib/errors.js";

const MAX_ACTIVE_RUNS = 6;
const RUN_TTL_MS = 30 * 60 * 1000;
const MAX_RETAINED_RUNS = 50;
const TERMINAL = new Set(["completed", "stopped", "failed"]);

function assertSpeed(speed) {
  if (typeof speed !== "number" || !Number.isFinite(speed) || speed < 0.25 || speed > 8) {
    throw new ApiError(400, "INVALID_SPEED", "Speed must be a number between 0.25 and 8.");
  }
}

export class SimulationManager extends EventEmitter {
  constructor({ tickMs = 100, broadcastMs = 100, defaultSpeed = 1, logger = null } = {}) {
    super();
    this.tickMs = tickMs;
    this.broadcastMs = broadcastMs;
    this.defaultSpeed = defaultSpeed;
    this.logger = logger && typeof logger.error === "function" ? logger : null;
    this.runs = new Map();
    this.timers = new Map();
  }

  start({ scenario, scenarioId = null, scenarioName, speed }) {
    this.cleanup();
    const active = [...this.runs.values()].filter((run) => !TERMINAL.has(run.status));
    if (active.length >= MAX_ACTIVE_RUNS) {
      throw new ApiError(
        429,
        "TOO_MANY_RUNS",
        `At most ${MAX_ACTIVE_RUNS} simulations can run at once. Stop one before starting another.`,
      );
    }
    const effectiveSpeed = speed ?? this.defaultSpeed;
    assertSpeed(effectiveSpeed);

    const issues = validateScenario(scenario).filter((issue) => issue.severity === "error");
    if (issues.length > 0) {
      throw new ApiError(
        422,
        "SIMULATION_INVALID",
        "The scenario has validation errors and cannot be simulated.",
        { issues },
      );
    }

    let engine;
    try {
      engine = new SimulationEngine(scenario);
    } catch (error) {
      throw new ApiError(
        422,
        "SIMULATION_INVALID",
        error instanceof Error ? error.message : "Invalid scenario",
      );
    }

    const now = new Date().toISOString();
    const runId = `run-${randomUUID()}`;
    engine.start();
    let firstFrame = null;
    try {
      firstFrame = engine.step();
    } catch (error) {
      throw new ApiError(
        422,
        "SIMULATION_INVALID",
        error instanceof Error ? error.message : "Invalid scenario",
      );
    }

    const run = {
      runId,
      scenarioId,
      scenarioName: scenarioName ?? "Unsaved scenario",
      scenario,
      speed: effectiveSpeed,
      status: "running",
      engine,
      firstFrame,
      createdAt: now,
      updatedAt: now,
      lastTickAt: Date.now(),
      accumulatorMs: 0,
      lastBroadcastAt: Date.now(),
      eventCursor: 0,
    };
    this.runs.set(runId, run);
    this.flushEvents(run);
    this.emit("frame", { runId, frame: firstFrame, activeFailures: engine.getActiveFailures() });
    this.emitState(run);

    const timer = setInterval(() => this.tick(runId), this.tickMs);
    timer.unref?.();
    this.timers.set(runId, timer);
    if (engine.getStatus() === "completed") this.finish(run);

    return { runId, info: this.getInfo(runId), frame: firstFrame, events: engine.getEvents() };
  }

  tick(runId) {
    const run = this.runs.get(runId);
    if (!run || run.status !== "running") return;
    try {
      const now = Date.now();
      const elapsed = Math.min(1000, Math.max(0, now - run.lastTickAt));
      run.lastTickAt = now;
      const stepMs = run.scenario.simulation.stepMs;
      run.accumulatorMs += elapsed * run.speed;
      let latestFrame = null;
      let stepped = 0;
      while (run.accumulatorMs >= stepMs && stepped < 1000) {
        run.accumulatorMs -= stepMs;
        latestFrame = run.engine.step();
        stepped += 1;
        this.flushEvents(run);
        if (run.engine.getStatus() !== "running") break;
      }

      if (stepped > 0 && latestFrame) {
        run.updatedAt = new Date().toISOString();
        const completed = run.engine.getStatus() === "completed";
        if (completed || now - run.lastBroadcastAt >= this.broadcastMs) {
          run.lastBroadcastAt = now;
          this.emit("frame", { runId, frame: latestFrame, activeFailures: run.engine.getActiveFailures() });
          this.emitState(run);
        }
      }

      if (run.engine.getStatus() === "completed") this.finish(run);
    } catch (error) {
      this.logger?.error({ err: error, runId }, "simulation tick failed");
      run.status = "failed";
      this.clearTimer(runId);
      run.updatedAt = new Date().toISOString();
      this.emit("run-error", {
        runId,
        code: "SIMULATION_TICK_FAILED",
        message: "The simulation stopped because an internal step failed.",
      });
      this.emitState(run);
    }
  }

  pause(runId) {
    const run = this.requireRun(runId);
    if (run.status !== "running")
      throw conflict("RUN_NOT_RUNNING", "Only a running simulation can be paused.");
    run.engine.pause();
    run.status = "paused";
    run.updatedAt = new Date().toISOString();
    this.emitState(run);
    return this.getInfo(runId);
  }

  resume(runId) {
    const run = this.requireRun(runId);
    if (run.status !== "paused") throw conflict("RUN_NOT_PAUSED", "Only a paused simulation can be resumed.");
    run.engine.resume();
    run.status = "running";
    run.lastTickAt = Date.now();
    run.accumulatorMs = 0;
    run.updatedAt = new Date().toISOString();
    this.emitState(run);
    return this.getInfo(runId);
  }

  stop(runId) {
    const run = this.requireRun(runId);
    if (TERMINAL.has(run.status)) {
      throw conflict("RUN_ALREADY_FINISHED", "The simulation has already finished.");
    }
    run.engine.stop();
    run.status = "stopped";
    run.updatedAt = new Date().toISOString();
    this.clearTimer(runId);
    const frame = run.engine.getFrame();
    if (frame) this.emit("frame", { runId, frame, activeFailures: run.engine.getActiveFailures() });
    this.emitState(run);
    return this.getInfo(runId);
  }

  injectFailure(runId, input) {
    const run = this.requireRun(runId);
    if (!["running", "paused"].includes(run.status)) {
      throw conflict("RUN_NOT_ACTIVE", "Failures can only be injected into a running or paused simulation.");
    }
    let failure;
    try {
      failure = run.engine.injectFailure(input);
    } catch (error) {
      throw new ApiError(400, "INVALID_FAILURE", error instanceof Error ? error.message : "Invalid failure");
    }
    run.updatedAt = new Date().toISOString();
    this.flushEvents(run);
    this.emitState(run);
    return { failure, info: this.getInfo(runId), activeFailures: run.engine.getActiveFailures() };
  }

  clearFailure(runId, failureId) {
    const run = this.requireRun(runId);
    if (!run.engine.clearFailure(failureId)) {
      throw notFound(`Failure ${failureId} is not active`);
    }
    run.updatedAt = new Date().toISOString();
    this.flushEvents(run);
    this.emitState(run);
    return { ...this.getInfo(runId), activeFailures: run.engine.getActiveFailures() };
  }

  getInfo(runId) {
    const run = this.requireRun(runId);
    return {
      runId: run.runId,
      scenarioId: run.scenarioId,
      scenarioName: run.scenarioName,
      status: run.status,
      speed: run.speed,
      simTimeMs: run.engine.getSimTimeMs(),
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
    };
  }

  getSnapshot(runId) {
    const run = this.requireRun(runId);
    return {
      runId,
      info: this.getInfo(runId),
      frame: run.engine.getFrame(),
      events: run.engine.getEvents(),
      summary: run.engine.getSummary(),
    };
  }

  list({ limit = 50, offset = 0 } = {}) {
    const all = [...this.runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      items: all.slice(offset, offset + limit).map((run) => this.getInfo(run.runId)),
      total: all.length,
      limit,
      offset,
    };
  }

  activeCount() {
    return [...this.runs.values()].filter((run) => !TERMINAL.has(run.status)).length;
  }

  shutdown() {
    for (const timer of this.timers.values()) clearInterval(timer);
    this.timers.clear();
  }

  finish(run) {
    this.clearTimer(run.runId);
    run.status = "completed";
    run.updatedAt = new Date().toISOString();
    const frame = run.engine.getFrame();
    if (frame)
      this.emit("frame", { runId: run.runId, frame, activeFailures: run.engine.getActiveFailures() });
    this.emitState(run);
    this.emit("finished", { runId: run.runId, info: this.getInfo(run.runId) });
  }

  requireRun(runId) {
    const run = this.runs.get(runId);
    if (!run) throw notFound(`Simulation run ${runId} was not found`);
    return run;
  }

  flushEvents(run) {
    const events = run.engine.getEvents();
    if (run.eventCursor >= events.length) return;
    const pending = events.slice(run.eventCursor);
    run.eventCursor = events.length;
    for (const event of pending) this.emit("event", { runId: run.runId, event });
  }

  emitState(run) {
    this.emit("state", { runId: run.runId, info: this.getInfo(run.runId) });
  }

  clearTimer(runId) {
    const timer = this.timers.get(runId);
    if (timer) clearInterval(timer);
    this.timers.delete(runId);
  }

  cleanup() {
    const cutoff = Date.now() - RUN_TTL_MS;
    const finished = [...this.runs.values()].filter((run) => TERMINAL.has(run.status));
    for (const run of finished) {
      if (new Date(run.updatedAt).getTime() < cutoff) this.runs.delete(run.runId);
    }
    if (this.runs.size > MAX_RETAINED_RUNS) {
      const removable = [...this.runs.values()]
        .filter((run) => TERMINAL.has(run.status))
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
      while (this.runs.size > MAX_RETAINED_RUNS && removable.length > 0) {
        this.runs.delete(removable.shift().runId);
      }
    }
  }
}
