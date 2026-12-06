import { useScenarioStore } from "../store/scenario-store.js";
import { simulationIsActive, useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";
import { Icon } from "../lib/icons.jsx";
import { Badge, Button, IconButton, Spinner } from "./ui.jsx";

const STATUS_LABEL = {
  idle: "Idle",
  starting: "Starting",
  running: "Running",
  paused: "Paused",
  completed: "Complete",
  stopped: "Stopped",
  failed: "Failed",
};

const STATUS_TONE = {
  idle: "neutral",
  starting: "info",
  running: "success",
  paused: "warning",
  completed: "info",
  stopped: "neutral",
  failed: "danger",
};

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

function Logo() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" width="30" height="30" fill="none">
        <path
          d="M6 22V10l10 12V10"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M21 22V10h5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="26" cy="10" r="2.2" fill="currentColor" />
      </svg>
    </span>
  );
}

export default function Header({
  onRun,
  onStop,
  apiOnline,
  apiChecked,
  onOpenLibrary,
  onOpenSave,
  onOpenCompare,
}) {
  const scenarioName = useScenarioStore((state) => state.scenarioName);
  const dirty = useScenarioStore((state) => state.dirty);
  const tags = useScenarioStore((state) => state.tags);
  const status = useSimulationStore((state) => state.status);
  const mode = useSimulationStore((state) => state.mode);
  const setMode = useSimulationStore((state) => state.setMode);
  const speed = useSimulationStore((state) => state.speed);
  const setSpeed = useSimulationStore((state) => state.setSpeed);
  const pause = useSimulationStore((state) => state.pause);
  const resume = useSimulationStore((state) => state.resume);
  const step = useSimulationStore((state) => state.step);
  const running = status === "running";
  const paused = status === "paused";
  const starting = status === "starting";
  const active = simulationIsActive(status);
  const canStep = paused && mode === "local";
  const showToast = useUiStore((state) => state.showToast);
  const toggleDock = useUiStore((state) => state.toggleDock);

  async function togglePause() {
    if (running) {
      const ok = await pause();
      if (!ok) showToast("Could not pause the run", "danger");
    } else if (paused) {
      const ok = await resume();
      if (!ok) showToast("Could not resume the run", "danger");
    }
  }

  return (
    <header className="app-header">
      <div className="brand">
        <Logo />
        <div className="brand-copy">
          <div className="brand-line">
            <span className="brand-name">SignalForge</span>
            <span className="brand-tag">reliability lab</span>
          </div>
          <span className="brand-sub">Design failure before production does.</span>
        </div>
      </div>

      <div className="scenario-title">
        <div className="scenario-title-line">
          <h1 title={scenarioName}>{scenarioName || "Untitled scenario"}</h1>
          {dirty ? <span className="dirty-dot" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
          <Badge tone={STATUS_TONE[status]} dot className="header-status">
            {STATUS_LABEL[status] ?? status}
          </Badge>
        </div>
        <div className="scenario-subline">
          {tags.length > 0 ? <span>{tags.slice(0, 3).join(" · ")}</span> : <span>Untagged scenario</span>}
          <span className="subline-dot" />
          <span>{mode === "local" ? "Browser engine" : "Server engine"}</span>
        </div>
      </div>

      <div className="header-actions">
        <div className="header-nav">
          <button
            type="button"
            className="nav-button"
            aria-label="Scenarios"
            title="Open the scenario library"
            onClick={onOpenLibrary}
          >
            <Icon name="library" size={15} />
            <span>Scenarios</span>
          </button>
          <button
            type="button"
            className="nav-button"
            aria-label="Compare"
            title="Compare baseline and resilient runs"
            onClick={onOpenCompare}
          >
            <Icon name="compare" size={15} />
            <span>Compare</span>
          </button>
          <a
            className="nav-button nav-icon-only"
            href="https://github.com/fetachino/signalforge"
            target="_blank"
            rel="noreferrer"
            aria-label="Open SignalForge on GitHub"
            title="GitHub repository"
          >
            <Icon name="github" size={16} />
          </a>
        </div>

        <div className="engine-control">
          <div className="mode-switch" role="group" aria-label="Simulation engine">
            <button
              type="button"
              className={mode === "local" ? "is-active" : ""}
              aria-pressed={mode === "local"}
              onClick={() => setMode("local")}
              disabled={active || starting}
              title="Run the engine in a Web Worker inside this tab"
            >
              <Icon name="browser" size={14} /> <span>Local</span>
            </button>
            <button
              type="button"
              className={mode === "server" ? "is-active" : ""}
              aria-pressed={mode === "server"}
              onClick={() => setMode("server")}
              disabled={active || starting || (apiChecked && !apiOnline)}
              title={
                apiChecked && !apiOnline
                  ? "Start the API server to use server-side simulation"
                  : "Run the engine on the Fastify server over WebSockets"
              }
            >
              <Icon name="server" size={14} /> <span>Server</span>
            </button>
          </div>
          {apiChecked && !apiOnline ? (
            <span className="offline-tag" title="API unavailable; browser mode still works">
              offline
            </span>
          ) : null}
        </div>

        <div className="run-controls">
          <label className="speed-control">
            <span>Speed</span>
            <select
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
              aria-label="Simulation speed"
              disabled={running && mode === "server"}
            >
              {SPEEDS.map((option) => (
                <option key={option} value={option}>
                  {option}×
                </option>
              ))}
            </select>
          </label>

          {active ? (
            <>
              <Button
                variant={paused ? "primary" : "secondary"}
                icon={paused ? "play" : starting ? "clock" : "pause"}
                onClick={togglePause}
                disabled={starting}
              >
                {paused ? "Resume" : starting ? "Starting" : "Pause"}
              </Button>
              {canStep ? (
                <Button
                  variant="secondary"
                  icon="step"
                  onClick={step}
                  title="Advance one fixed simulation step"
                >
                  Step
                </Button>
              ) : null}
              <Button variant="danger-ghost" icon="stop" onClick={onStop}>
                Stop
              </Button>
            </>
          ) : (
            <Button variant="primary" icon={starting ? "clock" : "play"} onClick={onRun}>
              {status === "failed" ? "Retry run" : status === "completed" ? "Run again" : "Run simulation"}
            </Button>
          )}
          {starting ? <Spinner label="Starting simulation" /> : null}
        </div>

        <div className="header-secondary-actions">
          <IconButton
            icon="library"
            label="Open scenario library"
            className="mobile-only"
            onClick={onOpenLibrary}
          />
          <IconButton
            icon="compare"
            label="Compare resilience"
            className="mobile-only"
            onClick={onOpenCompare}
          />
          <IconButton
            icon="save"
            label={apiOnline ? "Save scenario" : "Save requires the API server"}
            onClick={onOpenSave}
            disabled={!apiOnline}
          />
          <IconButton icon="panelBottom" label="Toggle telemetry dock" onClick={toggleDock} />
        </div>
      </div>
    </header>
  );
}
