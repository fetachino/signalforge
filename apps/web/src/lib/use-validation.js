import { useMemo } from "react";
import { validateScenario } from "@signalforge/simulation";
import { useScenarioStore } from "../store/scenario-store.js";

export function useScenarioValidation() {
  const scenario = useScenarioStore((state) => state.scenario);
  return useMemo(() => validateScenario(scenario), [scenario]);
}

export function summarizeIssues(issues) {
  return {
    errors: issues.filter((issue) => issue.severity === "error"),
    warnings: issues.filter((issue) => issue.severity === "warning"),
  };
}
