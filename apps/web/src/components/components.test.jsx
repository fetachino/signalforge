import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Header from "./Header.jsx";
import Palette from "./Palette.jsx";
import LibraryDialog from "./LibraryDialog.jsx";
import { Dialog } from "./ui.jsx";
import { useScenarioStore } from "../store/scenario-store.js";
import { useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";

function resetStores() {
  useScenarioStore.getState().loadExample("example-three-service");
  useSimulationStore.setState({
    status: "idle",
    mode: "local",
    speed: 1,
    connection: "worker",
    frame: null,
    frames: [],
    events: [],
    activeFailures: [],
    summary: null,
    error: null,
    hasRun: false,
  });
  useUiStore.setState({ libraryOpen: false, saveOpen: false, compareOpen: false, toast: null });
}

describe("editor components", () => {
  beforeEach(resetStores);

  it("renders the scenario header and starts a run from the primary action", async () => {
    useScenarioStore.setState({
      scenarioName: "Checkout under load",
      tags: ["queue", "timeout"],
      dirty: true,
    });
    const onRun = vi.fn();
    render(
      <Header
        onRun={onRun}
        onStop={vi.fn()}
        apiOnline
        apiChecked
        onOpenLibrary={vi.fn()}
        onOpenSave={vi.fn()}
        onOpenCompare={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Checkout under load" })).toBeInTheDocument();
    expect(screen.getByLabelText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByText("queue · timeout")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it("switches transport only while idle", async () => {
    render(
      <Header
        onRun={vi.fn()}
        onStop={vi.fn()}
        apiOnline
        apiChecked
        onOpenLibrary={vi.fn()}
        onOpenSave={vi.fn()}
        onOpenCompare={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Server" }));
    expect(useSimulationStore.getState().mode).toBe("server");
    act(() => useSimulationStore.setState({ status: "running" }));
    await userEvent.click(screen.getByRole("button", { name: "Local" }));
    expect(useSimulationStore.getState().mode).toBe("server");
  });

  it("adds a component from the palette and marks the editor dirty", async () => {
    const before = useScenarioStore.getState().scenario.topology.nodes.length;
    render(<Palette />);
    await userEvent.click(screen.getByRole("button", { name: "Add Cache" }));
    expect(useScenarioStore.getState().scenario.topology.nodes).toHaveLength(before + 1);
    expect(useScenarioStore.getState().dirty).toBe(true);
  });

  it("closes a dialog with Escape", async () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Scenario library">
        <p>Body</p>
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Scenario library" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("scenario library", () => {
  beforeEach(resetStores);

  it("opens a bundled example and closes the library", async () => {
    useUiStore.setState({ libraryOpen: true });
    render(<LibraryDialog apiOnline={false} apiChecked />);
    const card = (await screen.findByText("Queue Saturation")).closest("article");
    await userEvent.click(within(card).getByRole("button", { name: "Open" }));
    expect(useScenarioStore.getState().scenarioName).toBe("Queue Saturation");
    expect(useScenarioStore.getState().dirty).toBe(false);
    expect(useUiStore.getState().libraryOpen).toBe(false);
  });

  it("creates a dirty local draft when duplicating offline", async () => {
    useUiStore.setState({ libraryOpen: true });
    render(<LibraryDialog apiOnline={false} apiChecked />);
    await screen.findByText("Queue Saturation");
    await userEvent.click(screen.getByRole("button", { name: "Duplicate Queue Saturation" }));
    expect(useScenarioStore.getState().scenarioName).toBe("Queue Saturation (copy)");
    expect(useScenarioStore.getState().scenarioId).toBe(null);
    expect(useScenarioStore.getState().dirty).toBe(true);
  });
});
