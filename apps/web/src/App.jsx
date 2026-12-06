import { useCallback, useEffect, useRef, useState } from "react";
import { validateScenario } from "@signalforge/simulation";
import Header from "./components/Header.jsx";
import Palette from "./components/Palette.jsx";
import TopologyCanvas from "./components/TopologyCanvas.jsx";
import Inspector from "./components/Inspector.jsx";
import TelemetryDock from "./components/TelemetryDock.jsx";
import LibraryDialog from "./components/LibraryDialog.jsx";
import SaveDialog from "./components/SaveDialog.jsx";
import CompareDialog from "./components/CompareDialog.jsx";
import ToastRegion from "./components/ToastRegion.jsx";
import { Icon } from "./lib/icons.jsx";
import { api } from "./lib/api.js";
import { useMediaQuery } from "./lib/use-media-query.js";
import { useScenarioStore } from "./store/scenario-store.js";
import { simulationIsActive, useSimulationStore } from "./store/simulation-store.js";
import { useUiStore } from "./store/ui-store.js";

const HEALTH_INTERVAL_MS = 20000;

function Drawer({ side, label, onClose, children }) {
  return (
    <div
      className={`drawer-backdrop is-${side}`}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="drawer-panel" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

export default function App() {
  const scenario = useScenarioStore((state) => state.scenario);
  const scenarioName = useScenarioStore((state) => state.scenarioName);
  const dirty = useScenarioStore((state) => state.dirty);
  const setInspectorTab = useScenarioStore((state) => state.setInspectorTab);
  const status = useSimulationStore((state) => state.status);
  const summary = useSimulationStore((state) => state.summary);
  const error = useSimulationStore((state) => state.error);
  const setMode = useSimulationStore((state) => state.setMode);
  const start = useSimulationStore((state) => state.start);
  const stop = useSimulationStore((state) => state.stop);
  const clearError = useSimulationStore((state) => state.clearError);

  const showToast = useUiStore((state) => state.showToast);
  const openInspector = useUiStore((state) => state.openInspector);
  const expandDock = useUiStore((state) => state.expandDock);
  const paletteOpen = useUiStore((state) => state.paletteOpen);
  const inspectorOpen = useUiStore((state) => state.inspectorOpen);
  const closePalette = useUiStore((state) => state.closePalette);
  const closeInspector = useUiStore((state) => state.closeInspector);
  const closeDrawers = useUiStore((state) => state.closeDrawers);
  const openLibrary = useUiStore((state) => state.openLibrary);
  const openSave = useUiStore((state) => state.openSave);
  const openCompare = useUiStore((state) => state.openCompare);

  const isCompact = useMediaQuery("(max-width: 1180px)");
  const [apiState, setApiState] = useState({ checked: false, online: false });
  const apiOnlineRef = useRef(false);
  const previousStatus = useRef(status);
  const [stopBusy, setStopBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let timer = null;
    const controller = new AbortController();

    async function check() {
      let online = false;
      try {
        await api.health({ signal: controller.signal });
        online = true;
      } catch (err) {
        if (err?.name === "AbortError") return;
        online = false;
      }
      if (!active) return;
      const wasOnline = apiOnlineRef.current;
      apiOnlineRef.current = online;
      setApiState({ checked: true, online });

      if (!online && wasOnline) {
        const sim = useSimulationStore.getState();
        if (sim.mode === "server" && !simulationIsActive(sim.status)) {
          setMode("local");
          showToast("Server lost — switched to the browser engine", "warning");
        }
      } else if (!online && !wasOnline && useSimulationStore.getState().mode === "server") {
        setMode("local");
        showToast("Server unavailable — the browser engine is ready", "info");
      }
      timer = window.setTimeout(check, HEALTH_INTERVAL_MS);
    }

    check();
    return () => {
      active = false;
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [setMode, showToast]);

  useEffect(() => {
    if (!isCompact) closeDrawers();
  }, [isCompact, closeDrawers]);

  useEffect(() => {
    const previous = previousStatus.current;
    previousStatus.current = status;
    if (status === "completed" && previous !== "completed") {
      expandDock();
      if (summary)
        showToast(`Run complete — ${summary.totalRequests.toLocaleString()} requests simulated`, "success");
    }
    if (status === "failed" && previous !== "failed") {
      showToast("The simulation stopped because of an error", "danger");
    }
  }, [status, summary, expandDock, showToast]);

  useEffect(() => {
    document.title = `${scenarioName || "Untitled scenario"} · SignalForge`;
  }, [scenarioName]);

  useEffect(() => {
    function onBeforeUnload(event) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    function onKeyDown(event) {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.matches("input, textarea, select") || target.isContentEditable);
      if (event.key === "Escape" && !document.querySelector(".dialog-backdrop")) {
        if (useUiStore.getState().paletteOpen || useUiStore.getState().inspectorOpen) {
          useUiStore.getState().closeDrawers();
        }
        return;
      }
      if (typing || (event.key !== "Delete" && event.key !== "Backspace")) return;
      if (document.querySelector(".dialog-backdrop")) return;
      const sim = useSimulationStore.getState();
      if (simulationIsActive(sim.status)) return;
      const store = useScenarioStore.getState();
      if (!store.selection.kind) return;
      event.preventDefault();
      store.deleteSelection();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleRun = useCallback(async () => {
    const sim = useSimulationStore.getState();
    if (simulationIsActive(sim.status)) return;
    const issues = validateScenario(scenario).filter((issue) => issue.severity === "error");
    if (issues.length > 0) {
      setInspectorTab("scenario");
      openInspector();
      showToast(issues[0].message, "danger");
      return;
    }

    let targetMode = sim.mode;
    if (targetMode === "server" && apiState.checked && !apiState.online) {
      targetMode = "local";
      setMode("local");
      showToast("Server offline — running in the browser engine", "warning");
    }
    expandDock();
    const ok = await start(scenario, { mode: targetMode, speed: sim.speed });
    if (!ok) {
      showToast(useSimulationStore.getState().error ?? "Could not start the simulation", "danger");
    }
  }, [
    scenario,
    apiState.checked,
    apiState.online,
    setMode,
    setInspectorTab,
    openInspector,
    showToast,
    expandDock,
    start,
  ]);

  const handleStop = useCallback(async () => {
    if (stopBusy) return;
    setStopBusy(true);
    const ok = await stop();
    setStopBusy(false);
    if (ok) showToast("Simulation stopped", "info");
    else showToast(useSimulationStore.getState().error ?? "Could not stop the simulation", "danger");
  }, [stop, stopBusy, showToast]);

  return (
    <div className="app-shell">
      <Header
        onRun={handleRun}
        onStop={handleStop}
        apiOnline={apiState.online}
        apiChecked={apiState.checked}
        onOpenLibrary={openLibrary}
        onOpenSave={openSave}
        onOpenCompare={openCompare}
      />

      {error ? (
        <div className="app-banner" role="alert">
          <Icon name="warning" size={14} />
          <span>{error}</span>
          <button type="button" onClick={clearError} aria-label="Dismiss error">
            <Icon name="close" size={13} />
          </button>
        </div>
      ) : null}

      <div className="workspace">
        <Palette />
        <main className="workspace-canvas">
          <TopologyCanvas />
        </main>
        <Inspector onRun={handleRun} />
      </div>

      <TelemetryDock onRun={handleRun} />

      <LibraryDialog apiOnline={apiState.online} apiChecked={apiState.checked} />
      <SaveDialog apiOnline={apiState.online} />
      <CompareDialog apiOnline={apiState.online} />

      {isCompact && paletteOpen ? (
        <Drawer side="left" label="Component palette" onClose={closePalette}>
          <button
            type="button"
            className="icon-btn drawer-close"
            onClick={closePalette}
            aria-label="Close palette"
          >
            <Icon name="close" size={15} />
          </button>
          <Palette inDrawer />
        </Drawer>
      ) : null}

      {isCompact && inspectorOpen ? (
        <Drawer side="right" label="Inspector" onClose={closeInspector}>
          <div className="drawer-panel-inspector">
            <Inspector onRun={handleRun} />
          </div>
        </Drawer>
      ) : null}

      <ToastRegion />
    </div>
  );
}
