import type { ScenarioConfig, SimulationEvent } from "@signalforge/shared";
import { SimulationEngine } from "./engine.js";
import type { RunSimulationOptions, SimulationResult } from "./types.js";

/** Run a scenario to completion without timers. Frames are sampled every N steps. */
export function runSimulation(
  scenario: ScenarioConfig,
  options: RunSimulationOptions = {},
): SimulationResult {
  const engine = new SimulationEngine(scenario);
  const frames = [];
  const events: SimulationEvent[] = [];
  let eventCursor = 0;
  const flushEvents = (): void => {
    const all = engine.getEvents();
    for (let i = eventCursor; i < all.length; i++) {
      const event = all[i];
      if (event) {
        events.push(event);
        options.onEvent?.(event);
      }
    }
    eventCursor = all.length;
  };

  const frameEvery = options.frameEveryNSteps ?? 10;
  const maxSteps = options.maxSteps ?? 1_000_000;

  engine.start();
  flushEvents();
  let steps = 0;
  while (engine.getStatus() === "running" && steps < maxSteps) {
    const frame = engine.step();
    flushEvents();
    options.onFrame?.(frame);
    if (frameEvery > 0 && frame.seq % frameEvery === 0) frames.push(frame);
    steps += 1;
  }
  flushEvents();
  const finalFrame = engine.getFrame();
  if (!finalFrame) throw new Error("Simulation produced no telemetry");
  if (frameEvery > 0 && frames[frames.length - 1]?.seq !== finalFrame.seq) frames.push(finalFrame);
  return { frames, events, summary: engine.getSummary(), finalFrame };
}
