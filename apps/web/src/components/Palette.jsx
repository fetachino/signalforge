import { NODE_KIND_META } from "@signalforge/shared";
import { useScenarioStore } from "../store/scenario-store.js";
import { useUiStore } from "../store/ui-store.js";
import { Icon, KIND_ACCENT, KIND_ICON } from "../lib/icons.jsx";

const KINDS = ["gateway", "service", "database", "cache", "queue", "loadbalancer", "external"];

const SHORT = {
  gateway: "Traffic entry point and edge router",
  service: "Stateless application instances",
  database: "Primary storage and write bottleneck",
  cache: "Low-latency read-through tier",
  queue: "Buffer work between producers and consumers",
  loadbalancer: "Spread requests across replicas",
  external: "Third-party dependency outside your control",
};

export default function Palette({ inDrawer = false }) {
  const addNode = useScenarioStore((state) => state.addNode);
  const nodes = useScenarioStore((state) => state.scenario.topology.nodes);
  const showToast = useUiStore((state) => state.showToast);
  const closePalette = useUiStore((state) => state.closePalette);

  function add(kind) {
    const index = nodes.length;
    const result = addNode(kind, {
      x: 160 + (index % 3) * 260,
      y: 130 + Math.floor((index % 6) / 3) * 150,
    });
    if (!result.ok) showToast(result.message, "warning");
    else if (inDrawer) closePalette();
  }

  return (
    <aside
      className={["palette", inDrawer ? "palette-drawer" : ""].filter(Boolean).join(" ")}
      aria-label="Component palette"
    >
      <div className="palette-head">
        <div>
          <p className="eyebrow">Build</p>
          <h2>Components</h2>
        </div>
        <span className="palette-count">{nodes.length}</span>
      </div>
      <p className="palette-hint">Drag onto the canvas or click to add.</p>
      <div className="palette-list">
        {KINDS.map((kind) => {
          const meta = NODE_KIND_META[kind];
          return (
            <button
              key={kind}
              type="button"
              className="palette-item"
              draggable
              onClick={() => add(kind)}
              onDragStart={(event) => {
                event.dataTransfer.setData("application/signalforge-kind", kind);
                event.dataTransfer.effectAllowed = "copy";
              }}
              aria-label={`Add ${meta.label}`}
            >
              <span className={`palette-icon accent-${KIND_ACCENT[kind]}`}>
                <Icon name={KIND_ICON[kind]} size={17} />
              </span>
              <span className="palette-copy">
                <span className="palette-name">{meta.label}</span>
                <span className="palette-desc">{SHORT[kind]}</span>
              </span>
              <span className="palette-grip" aria-hidden="true">
                <Icon name="plus" size={13} />
              </span>
            </button>
          );
        })}
      </div>
      <div className="palette-foot">
        <span className="shortcut-dot" />
        <span>Connections carry latency and error rate. Click a component to tune it.</span>
      </div>
    </aside>
  );
}
