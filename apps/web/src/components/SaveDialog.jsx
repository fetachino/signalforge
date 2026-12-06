import { useEffect, useState } from "react";
import { validateScenario } from "@signalforge/simulation";
import { useScenarioStore } from "../store/scenario-store.js";
import { useUiStore } from "../store/ui-store.js";
import { api } from "../lib/api.js";
import { Dialog, Button, Field, TextArea, TextInput } from "./ui.jsx";

export default function SaveDialog({ apiOnline }) {
  const open = useUiStore((state) => state.saveOpen);
  const closeSave = useUiStore((state) => state.closeSave);
  const showToast = useUiStore((state) => state.showToast);
  const scenario = useScenarioStore((state) => state.scenario);
  const scenarioId = useScenarioStore((state) => state.scenarioId);
  const scenarioName = useScenarioStore((state) => state.scenarioName);
  const builtin = useScenarioStore((state) => state.builtin);
  const description = useScenarioStore((state) => state.description);
  const tags = useScenarioStore((state) => state.tags);
  const markSaved = useScenarioStore((state) => state.markSaved);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [tagText, setTagText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [nameError, setNameError] = useState(null);

  const createsCopy = !scenarioId || builtin;

  useEffect(() => {
    if (!open) return;
    setName(createsCopy ? `${scenarioName} copy`.slice(0, 80) : scenarioName);
    setSummary(description);
    setTagText(tags.join(", "));
    setError(null);
    setNameError(null);
    setSaving(false);
  }, [open, createsCopy, scenarioName, description, tags]);

  async function save(event) {
    event?.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Give the scenario a name before saving.");
      return;
    }
    if (!apiOnline) {
      setError("The API is offline. Start the server to persist this scenario.");
      return;
    }
    setSaving(true);
    setError(null);
    const parsedTags = [
      ...new Set(
        tagText
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    ].slice(0, 12);
    const body = {
      name: trimmed,
      description: summary.trim(),
      tags: parsedTags,
      scenario,
    };
    try {
      const saved = createsCopy ? await api.createScenario(body) : await api.updateScenario(scenarioId, body);
      markSaved(saved);
      closeSave();
      showToast(createsCopy ? "Scenario saved as a new copy" : "Scenario saved", "success");
    } catch (err) {
      setError(err.message ?? "Could not save the scenario");
    } finally {
      setSaving(false);
    }
  }

  const issues = validateScenario(scenario);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");

  return (
    <Dialog
      open={open}
      onClose={closeSave}
      title={createsCopy ? "Save scenario" : "Save changes"}
      eyebrow={createsCopy ? "Create a private copy" : "Update your scenario"}
      footer={
        <>
          <span className="dialog-foot-note">
            Saved to your local SQLite database. No account or cloud sync.
          </span>
          <Button variant="ghost" onClick={closeSave} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" icon="save" type="submit" form="save-scenario-form" disabled={saving}>
            {saving ? "Saving…" : createsCopy ? "Save copy" : "Save changes"}
          </Button>
        </>
      }
    >
      <form id="save-scenario-form" onSubmit={save} className="stack">
        {createsCopy ? (
          <div className="inline-notice">
            <span>
              {builtin
                ? "Bundled examples are read-only. Saving creates an editable copy."
                : "This draft has not been saved yet. Saving creates a new scenario record."}
            </span>
          </div>
        ) : null}
        {!apiOnline ? (
          <div className="readiness is-error">
            <span>API offline. Start the server or keep working; browser simulations still run.</span>
          </div>
        ) : null}
        <Field label="Scenario name" error={nameError}>
          <TextInput
            value={name}
            maxLength={80}
            autoFocus
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError(null);
            }}
            aria-invalid={Boolean(nameError)}
          />
        </Field>
        <Field label="Description" hint="What failure mode or experiment does this capture?">
          <TextArea
            value={summary}
            rows={3}
            maxLength={2000}
            onChange={(event) => setSummary(event.target.value)}
          />
        </Field>
        <Field label="Tags" hint="Comma separated, up to 12">
          <TextInput value={tagText} onChange={(event) => setTagText(event.target.value)} />
        </Field>
        {errors.length > 0 ? (
          <div className="readiness is-warn">
            <strong>
              {errors.length} validation issue{errors.length === 1 ? "" : "s"} will be saved.
            </strong>
            <span>The scenario can be edited later, but it will not run until the structure is fixed.</span>
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <p className="field-hint">
            {warnings.length} warning{warnings.length === 1 ? "" : "s"} — saved without blocking.
          </p>
        ) : null}
        {error ? (
          <div className="readiness is-error" role="alert">
            <span>{error}</span>
          </div>
        ) : null}
        <p className="save-stats">
          {scenario.topology.nodes.length} components · {scenario.topology.edges.length} dependencies ·{" "}
          {scenario.simulation.stepMs} ms step ·{" "}
          {Math.ceil(scenario.traffic.durationMs / scenario.simulation.stepMs).toLocaleString()} steps
        </p>
      </form>
    </Dialog>
  );
}
