import { useCallback, useEffect, useMemo, useState } from "react";
import { useScenarioStore } from "../store/scenario-store.js";
import { useUiStore } from "../store/ui-store.js";
import { api } from "../lib/api.js";
import { draftFromBuiltin, EXAMPLE_RECORDS } from "../lib/examples.js";
import { formatDuration, relativeTime } from "../lib/format.js";
import { Icon } from "../lib/icons.jsx";
import { Badge, Button, Dialog, EmptyState, IconButton, Spinner, TextInput } from "./ui.jsx";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "examples", label: "Examples" },
  { id: "mine", label: "My scenarios" },
];

function ScenarioCard({
  record,
  example = false,
  busy,
  deleting,
  onOpen,
  onDuplicate,
  onDelete,
  canPersist,
}) {
  const nodeCount = record.scenario?.topology?.nodes?.length ?? record.nodeCount ?? 0;
  const edgeCount = record.scenario?.topology?.edges?.length ?? record.edgeCount ?? 0;
  const durationMs = record.scenario?.traffic?.durationMs ?? record.durationMs;
  return (
    <article className={`scenario-card${example ? " is-example" : ""}`}>
      <div className="scenario-card-top">
        <Badge tone={example ? "accent" : "info"}>{example ? "Example" : "Saved"}</Badge>
        {example ? (
          <span className="scenario-age">Bundled seed</span>
        ) : record.updatedAt ? (
          <span className="scenario-age">{relativeTime(record.updatedAt)}</span>
        ) : null}
      </div>
      <h3>{record.name}</h3>
      <p className="scenario-desc">{record.description || "No description yet."}</p>
      <div className="scenario-tags">
        {record.tags.slice(0, 4).map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
      </div>
      <dl className="scenario-meta">
        <div>
          <dt>Components</dt>
          <dd>{nodeCount}</dd>
        </div>
        <div>
          <dt>Dependencies</dt>
          <dd>{edgeCount}</dd>
        </div>
        <div>
          <dt>Run length</dt>
          <dd>{formatDuration(durationMs ?? 0)}</dd>
        </div>
      </dl>
      <div className="scenario-actions">
        <Button variant="secondary" size="sm" icon="arrowRight" onClick={onOpen} disabled={busy}>
          Open
        </Button>
        <IconButton
          icon="copy"
          label={`Duplicate ${record.name}`}
          onClick={onDuplicate}
          disabled={busy || (!canPersist && !example)}
          title={
            !canPersist && !example ? "Connect the API to duplicate saved scenarios" : "Duplicate scenario"
          }
        />
        {deleting ? (
          <div className="confirm-inline">
            <span>Delete?</span>
            <Button variant="danger" size="sm" onClick={() => onDelete(false)} disabled={busy}>
              Yes
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onDelete(true)} disabled={busy}>
              No
            </Button>
          </div>
        ) : !example ? (
          <IconButton
            icon="trash"
            label={`Delete ${record.name}`}
            onClick={() => onDelete(false)}
            disabled={busy}
            title="Delete scenario"
          />
        ) : null}
      </div>
    </article>
  );
}

export default function LibraryDialog({ apiOnline, apiChecked }) {
  const open = useUiStore((state) => state.libraryOpen);
  const closeLibrary = useUiStore((state) => state.closeLibrary);
  const showToast = useUiStore((state) => state.showToast);
  const loadExample = useScenarioStore((state) => state.loadExample);
  const loadRecord = useScenarioStore((state) => state.loadRecord);
  const markDirty = useScenarioStore((state) => state.markDirty);
  const newScenario = useScenarioStore((state) => state.newScenario);
  const dirty = useScenarioStore((state) => state.dirty);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [deleteId, setDeleteId] = useState(null);

  const refresh = useCallback(
    async (signal) => {
      if (!apiOnline) {
        setRecords([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const payload = await api.listScenarios({ limit: 100 }, { signal });
        setRecords(payload.items.filter((item) => !item.builtin));
      } catch (err) {
        if (err?.name !== "AbortError") setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [apiOnline],
  );

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [open, refresh]);

  useEffect(() => {
    if (!open) setDeleteId(null);
  }, [open]);

  const normalizedSearch = search.trim().toLowerCase();
  const examples = useMemo(
    () =>
      EXAMPLE_RECORDS.filter((record) =>
        [record.name, record.description, ...record.tags].join(" ").toLowerCase().includes(normalizedSearch),
      ),
    [normalizedSearch],
  );
  const mine = useMemo(
    () =>
      records.filter((record) =>
        [record.name, record.description, ...(record.tags ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(normalizedSearch),
      ),
    [records, normalizedSearch],
  );

  function guardDiscard() {
    if (!dirty) return true;
    return window.confirm("You have unsaved changes. Discard them and open this scenario?");
  }

  function openExample(record) {
    if (!guardDiscard()) return;
    loadExample(record.id);
    closeLibrary();
    showToast(`${record.name} loaded`, "info");
  }

  function openSaved(record) {
    if (!guardDiscard()) return;
    loadRecord(record);
    closeLibrary();
    showToast(`${record.name} loaded`, "info");
  }

  async function duplicate(record, example) {
    if (!guardDiscard()) return;
    setBusyId(record.id);
    try {
      if (!apiOnline || (example && !record.scenario)) {
        const draft = draftFromBuiltin(record.id);
        if (!draft) throw new Error("Example not found");
        loadRecord({ ...draft, id: null });
        markDirty();
        showToast("Example copied to a local draft. Connect the API to save it.", "info");
      } else {
        const copy = await api.duplicateScenario(record.id);
        loadRecord(copy);
        showToast(`Created ${copy.name}`, "success");
      }
      closeLibrary();
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(record, cancel = false) {
    if (cancel) {
      setDeleteId(null);
      return;
    }
    if (deleteId !== record.id) {
      setDeleteId(record.id);
      return;
    }
    setBusyId(record.id);
    try {
      await api.deleteScenario(record.id);
      setDeleteId(null);
      setRecords((current) => current.filter((item) => item.id !== record.id));
      showToast(`${record.name} deleted`, "info");
    } catch (err) {
      showToast(err.message, "danger");
    } finally {
      setBusyId(null);
    }
  }

  function startBlank() {
    if (!guardDiscard()) return;
    newScenario();
    closeLibrary();
  }

  const showExamples = filter !== "mine";
  const showMine = filter !== "examples";

  return (
    <Dialog
      open={open}
      onClose={closeLibrary}
      title="Scenario library"
      eyebrow="Start from a known failure mode"
      wide
      footer={
        <>
          <span className="dialog-foot-note">
            {apiOnline
              ? "Saved scenarios sync with the local SignalForge API."
              : "API offline — examples still run in your browser."}
          </span>
          <Button variant="secondary" icon="plus" onClick={startBlank}>
            New blank scenario
          </Button>
        </>
      }
    >
      <div className="library-toolbar">
        <div className="search-wrap">
          <Icon name="search" size={15} />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search scenarios and tags"
            aria-label="Search scenarios"
          />
        </div>
        <div className="filter-pills" role="group" aria-label="Filter scenarios">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              className={filter === item.id ? "is-active" : ""}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {!apiOnline && apiChecked ? (
        <div className="inline-notice">
          <Icon name="server" size={15} />
          <span>
            Server features are offline. Open examples, build a draft, and save it once the API is running.
          </span>
        </div>
      ) : null}

      {showExamples ? (
        <section className="library-section">
          <div className="library-section-head">
            <div>
              <p className="eyebrow">Bundled</p>
              <h3>Failure scenarios</h3>
            </div>
            <span className="library-count">{examples.length}</span>
          </div>
          {examples.length === 0 ? (
            <p className="empty-inline">No examples match “{search}”.</p>
          ) : (
            <div className="scenario-grid">
              {examples.map((record) => (
                <ScenarioCard
                  key={record.id}
                  record={record}
                  example
                  canPersist={apiOnline}
                  busy={busyId === record.id}
                  onOpen={() => openExample(record)}
                  onDuplicate={() => duplicate(record, true)}
                  onDelete={() => {}}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {showMine ? (
        <section className="library-section">
          <div className="library-section-head">
            <div>
              <p className="eyebrow">Your workspace</p>
              <h3>Saved scenarios</h3>
            </div>
            {loading ? (
              <Spinner label="Loading scenarios" />
            ) : (
              <span className="library-count">{mine.length}</span>
            )}
          </div>
          {error ? (
            <div className="readiness is-error">
              <Icon name="warning" size={15} />
              <div>
                <strong>Could not load saved scenarios</strong>
                <p>{error}</p>
                <Button size="sm" variant="secondary" onClick={() => refresh()}>
                  Retry
                </Button>
              </div>
            </div>
          ) : mine.length === 0 && !loading ? (
            <EmptyState
              icon="save"
              title={normalizedSearch ? "No saved scenarios match" : "Nothing saved yet"}
              description={
                normalizedSearch
                  ? "Try a different search or open one of the bundled examples."
                  : apiOnline
                    ? "Build a topology and save it from the header to keep a private copy on your machine."
                    : "Start the API server to persist scenarios in SQLite."
              }
            />
          ) : (
            <div className="scenario-grid">
              {mine.map((record) => (
                <ScenarioCard
                  key={record.id}
                  record={record}
                  canPersist={apiOnline}
                  busy={busyId === record.id}
                  deleting={deleteId === record.id}
                  onOpen={() => openSaved(record)}
                  onDuplicate={() => duplicate(record, false)}
                  onDelete={(cancel) => remove(record, cancel)}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </Dialog>
  );
}
