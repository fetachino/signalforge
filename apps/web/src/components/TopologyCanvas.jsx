import { useCallback, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { NODE_KIND_META } from "@signalforge/shared";
import { validateScenario } from "@signalforge/simulation";
import { useScenarioStore } from "../store/scenario-store.js";
import { useSimulationStore } from "../store/simulation-store.js";
import { useUiStore } from "../store/ui-store.js";
import { Icon, KIND_ACCENT, KIND_ICON } from "../lib/icons.jsx";
import { formatMs, formatPercent, formatRps } from "../lib/format.js";
import { useMediaQuery } from "../lib/use-media-query.js";
import { Button, IconButton } from "./ui.jsx";

const nodeTypes = { component: ComponentNode };

function ComponentNode({ data, selected }) {
  const { node, metrics, hasFrame, issueCount } = data;
  const meta = NODE_KIND_META[node.kind];
  const accent = KIND_ACCENT[node.kind] ?? "blue";
  const status = metrics?.status ?? "healthy";
  const utilization = metrics?.utilization ?? 0;
  const hasFailure = Boolean(metrics?.directlyFailed);
  return (
    <div
      className={[
        "component-node",
        `accent-${accent}`,
        `node-${status}`,
        selected ? "is-selected" : "",
        hasFailure ? "has-failure" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Handle type="target" position={Position.Left} className="flow-handle" />
      <div className="node-top">
        <span className="node-icon" aria-hidden="true">
          <Icon name={KIND_ICON[node.kind]} size={17} />
        </span>
        <div className="node-copy">
          <div className="node-title-row">
            <span className="node-name" title={node.name}>
              {node.name || "Unnamed component"}
            </span>
            {issueCount > 0 ? (
              <span
                className="node-warning"
                title={`${issueCount} validation issue${issueCount === 1 ? "" : "s"}`}
              >
                <Icon name="warning" size={12} />
              </span>
            ) : null}
          </div>
          <p className="node-kind">
            {meta.label}
            {node.instances > 1 ? ` · ${node.instances} instances` : ""}
          </p>
        </div>
        <span
          className={`node-led led-${status}`}
          title={hasFailure ? "Directly failing" : `Status: ${status}`}
        />
      </div>

      {hasFrame ? (
        <div className="node-live">
          <span>{formatRps(metrics?.callsPerSec ?? 0)}</span>
          <span className={(metrics?.errorRate ?? 0) > 0 ? "is-bad" : ""}>
            {formatPercent(metrics?.errorRate ?? 0, 0)} err
          </span>
          <span>{formatMs(metrics?.latencyP95Ms ?? 0)}</span>
        </div>
      ) : (
        <div className="node-facts">
          <span>{formatRps(node.capacity * node.instances)} capacity</span>
          <span>queue {node.maxQueue}</span>
        </div>
      )}

      {hasFrame ? (
        <span className="node-load-track" aria-hidden="true">
          <span
            className={["node-load", utilization > 0.9 ? "is-hot" : utilization > 0.7 ? "is-warm" : ""]
              .filter(Boolean)
              .join(" ")}
            style={{ width: `${Math.min(100, utilization * 100)}%` }}
          />
        </span>
      ) : null}
      <Handle type="source" position={Position.Right} className="flow-handle" />
    </div>
  );
}

function CanvasControls() {
  const { fitView } = useReactFlow();
  const autoLayout = useScenarioStore((state) => state.autoLayout);
  const scenario = useScenarioStore((state) => state.scenario);
  const validation = useMemo(() => validateScenario(scenario), [scenario]);
  const openPalette = useUiStore((state) => state.openPalette);
  const openInspector = useUiStore((state) => state.openInspector);
  const setInspectorTab = useScenarioStore((state) => state.setInspectorTab);
  const clearSelection = useScenarioStore((state) => state.clearSelection);
  const errors = validation.filter((issue) => issue.severity === "error");
  const warnings = validation.filter((issue) => issue.severity === "warning");

  function arrange() {
    autoLayout();
    requestAnimationFrame(() => fitView({ padding: 0.18, duration: 350 }));
  }

  function showIssues() {
    clearSelection();
    setInspectorTab("properties");
    openInspector();
  }

  return (
    <>
      <Panel position="top-left" className="canvas-panel canvas-panel-status">
        <button type="button" className="validation-chip" onClick={showIssues}>
          {errors.length > 0 ? (
            <span className="chip-error">
              <Icon name="warning" size={13} /> {errors.length} blocking issue{errors.length === 1 ? "" : "s"}
            </span>
          ) : (
            <span className="chip-ok">
              <Icon name="check" size={13} /> Ready to run
            </span>
          )}
          {warnings.length > 0 ? (
            <span className="chip-warn">
              {warnings.length} warning{warnings.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </button>
      </Panel>
      <Panel position="top-right" className="canvas-panel canvas-panel-tools">
        <button type="button" className="tool-button tool-add" onClick={openPalette}>
          <Icon name="plus" size={15} />
          <span>Add component</span>
        </button>
        <button
          type="button"
          className="tool-button"
          onClick={arrange}
          title="Arrange components in dependency layers"
        >
          <Icon name="layout" size={15} />
          <span>Auto layout</span>
        </button>
        <IconButton
          icon="refresh"
          label="Fit topology to view"
          onClick={() => fitView({ padding: 0.2, duration: 300 })}
        />
      </Panel>
    </>
  );
}

function EmptyCanvas() {
  const addNode = useScenarioStore((state) => state.addNode);
  const openPalette = useUiStore((state) => state.openPalette);
  return (
    <div className="canvas-empty">
      <span className="canvas-empty-orbit" aria-hidden="true">
        <Icon name="spark" size={22} />
      </span>
      <h2>Design your first system</h2>
      <p>
        Drag components from the palette, then connect callers to the services and data stores they depend on.
      </p>
      <div className="canvas-empty-actions">
        <Button variant="primary" icon="gateway" onClick={() => addNode("gateway", { x: 320, y: 220 })}>
          Add a gateway
        </Button>
        <Button icon="service" onClick={() => addNode("service", { x: 320, y: 220 })}>
          Add a service
        </Button>
        <Button variant="ghost" onClick={openPalette}>
          Browse components
        </Button>
      </div>
    </div>
  );
}

function TopologyFlow() {
  const scenario = useScenarioStore((state) => state.scenario);
  const selection = useScenarioStore((state) => state.selection);
  const setSelection = useScenarioStore((state) => state.setSelection);
  const clearSelection = useScenarioStore((state) => state.clearSelection);
  const setPositions = useScenarioStore((state) => state.setPositions);
  const addNode = useScenarioStore((state) => state.addNode);
  const connectNodes = useScenarioStore((state) => state.connectNodes);
  const frame = useSimulationStore((state) => state.frame);
  const status = useSimulationStore((state) => state.status);
  const showToast = useUiStore((state) => state.showToast);
  const openInspector = useUiStore((state) => state.openInspector);
  const { screenToFlowPosition } = useReactFlow();
  const narrow = useMediaQuery("(max-width: 720px)");
  const running = status === "running" || status === "paused" || status === "starting";

  const issues = useMemo(() => validateScenario(scenario), [scenario]);
  const issueCounts = useMemo(() => {
    const counts = new Map();
    for (const issue of issues) {
      if (!issue.nodeId) continue;
      counts.set(issue.nodeId, (counts.get(issue.nodeId) ?? 0) + 1);
    }
    return counts;
  }, [issues]);

  const nodes = useMemo(
    () =>
      scenario.topology.nodes.map((node) => ({
        id: node.id,
        type: "component",
        position: node.position,
        draggable: !running,
        data: {
          node,
          metrics: frame?.nodes[node.id],
          hasFrame: Boolean(frame),
          issueCount: issueCounts.get(node.id) ?? 0,
        },
        selected: selection.kind === "node" && selection.id === node.id,
        "aria-label": `${node.name}, ${NODE_KIND_META[node.kind].label}`,
      })),
    [scenario, frame, issueCounts, selection, running],
  );

  const edges = useMemo(
    () =>
      scenario.topology.edges.map((edge) => {
        const metrics = frame?.edges[edge.id];
        const open = metrics?.breakerState === "open";
        const color = open ? "#ff6b81" : metrics && metrics.errorRate > 0.05 ? "#ffb35c" : "#4a5d79";
        const calls = edge.callsPerRequest > 1 ? ` · ×${edge.callsPerRequest}` : "";
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          type: "smoothstep",
          label: `${edge.latencyMs} ms${calls}`,
          animated: running && !open,
          selected: selection.kind === "edge" && selection.id === edge.id,
          style: { stroke: color, strokeWidth: open ? 2 : 1.4 },
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
          labelStyle: { fill: open ? "#ffadb8" : "#a9bad1", fontSize: 10, fontWeight: 600 },
          labelBgStyle: { fill: "#0b111d", fillOpacity: 0.92, stroke: "#223149" },
          labelBgPadding: [5, 3],
          labelBgBorderRadius: 4,
        };
      }),
    [scenario, frame, selection, running],
  );

  const handleNodesChange = useCallback(
    (changes) => {
      const positions = changes
        .filter((change) => change.type === "position" && change.position)
        .map((change) => ({
          id: change.id,
          position: change.position,
        }));
      if (positions.length > 0) setPositions(positions);
    },
    [setPositions],
  );

  const handleConnect = useCallback(
    (connection) => {
      const result = connectNodes(connection.source, connection.target);
      if (!result.ok) showToast(result.message, "warning");
    },
    [connectNodes, showToast],
  );

  const handleDrop = useCallback(
    (event) => {
      event.preventDefault();
      const kind = event.dataTransfer.getData("application/signalforge-kind");
      if (!kind) return;
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode(kind, { x: point.x - 104, y: point.y - 46 });
    },
    [addNode, screenToFlowPosition],
  );

  return (
    <div className="canvas-wrap" aria-label="Topology editor">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onNodeClick={(_, node) => {
          setSelection("node", node.id);
          openInspector();
        }}
        onEdgeClick={(_, edge) => {
          setSelection("edge", edge.id);
          openInspector();
        }}
        onPaneClick={clearSelection}
        onConnect={handleConnect}
        onDrop={handleDrop}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        fitView
        fitViewOptions={{ padding: 0.22, maxZoom: 1.1, minZoom: narrow ? 0.72 : 0.25 }}
        minZoom={0.25}
        maxZoom={1.7}
        nodesConnectable={!running}
        edgesReconnectable={false}
        elementsSelectable
        deleteKeyCode={null}
        onlyRenderVisibleElements={scenario.topology.nodes.length > 140}
        defaultEdgeOptions={{ type: "smoothstep" }}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#1d2a40" />
        <Controls showInteractive={false} position="bottom-left" />
        <CanvasControls />
      </ReactFlow>
      {scenario.topology.nodes.length === 0 ? <EmptyCanvas /> : null}
    </div>
  );
}

export default function TopologyCanvas() {
  return (
    <ReactFlowProvider>
      <TopologyFlow />
    </ReactFlowProvider>
  );
}

export { ComponentNode };
