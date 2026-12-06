import { compareResilience } from "@signalforge/simulation";

self.onmessage = (event) => {
  if (event.data?.type !== "compare") return;
  try {
    const result = compareResilience(event.data.scenario);
    self.postMessage({ type: "result", result });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Comparison failed",
    });
  }
};
