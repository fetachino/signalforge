export function runLocalComparison(scenario, { signal } = {}) {
  if (typeof Worker === "undefined") {
    return Promise.reject(new Error("Web Workers are not available in this environment."));
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./compare-worker.js", import.meta.url), { type: "module" });
    let settled = false;

    function finish(callback, value) {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      callback(value);
    }

    function onAbort() {
      finish(reject, new DOMException("Comparison cancelled", "AbortError"));
    }

    worker.onmessage = (event) => {
      if (event.data?.type === "result") finish(resolve, event.data.result);
      else if (event.data?.type === "error") finish(reject, new Error(event.data.message));
    };
    worker.onerror = (event) => {
      finish(reject, new Error(event.message || "The comparison worker failed."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.postMessage({ type: "compare", scenario });
  });
}
