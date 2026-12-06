const API_BASE = String(import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, { status = 0, code = "NETWORK_ERROR", details } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers:
        body === undefined
          ? { Accept: "application/json" }
          : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("Cannot reach the SignalForge API. Is the server running?", {
      code: "NETWORK_ERROR",
    });
  }

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json") ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    const envelope = payload?.error;
    throw new ApiError(envelope?.message ?? `Request failed with status ${response.status}`, {
      status: response.status,
      code: envelope?.code ?? "REQUEST_FAILED",
      details: envelope?.details,
    });
  }
  return payload;
}

export const api = {
  health: (options) => request("/api/health", options),
  listScenarios: ({ limit = 50, offset = 0 } = {}, options = {}) => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return request(`/api/scenarios?${query}`, options);
  },
  getScenario: (id, options) => request(`/api/scenarios/${encodeURIComponent(id)}`, options),
  createScenario: (body, options) => request("/api/scenarios", { ...options, method: "POST", body }),
  updateScenario: (id, body, options) =>
    request(`/api/scenarios/${encodeURIComponent(id)}`, { ...options, method: "PUT", body }),
  deleteScenario: (id, options) =>
    request(`/api/scenarios/${encodeURIComponent(id)}`, { ...options, method: "DELETE" }),
  duplicateScenario: (id, body = {}, options) =>
    request(`/api/scenarios/${encodeURIComponent(id)}/duplicate`, { ...options, method: "POST", body }),
  validateScenario: (body, options) =>
    request("/api/scenarios/validate", { ...options, method: "POST", body }),
  startSimulation: (body, options) => request("/api/simulations", { ...options, method: "POST", body }),
  listSimulations: (options) => request("/api/simulations", options),
  getSnapshot: (runId) => request(`/api/simulations/${encodeURIComponent(runId)}`),
  pauseSimulation: (runId) =>
    request(`/api/simulations/${encodeURIComponent(runId)}/pause`, { method: "POST" }),
  resumeSimulation: (runId) =>
    request(`/api/simulations/${encodeURIComponent(runId)}/resume`, { method: "POST" }),
  stopSimulation: (runId) =>
    request(`/api/simulations/${encodeURIComponent(runId)}/stop`, { method: "POST" }),
  injectFailure: (runId, body) =>
    request(`/api/simulations/${encodeURIComponent(runId)}/failures`, { method: "POST", body }),
  clearFailure: (runId, failureId) =>
    request(`/api/simulations/${encodeURIComponent(runId)}/failures/${encodeURIComponent(failureId)}`, {
      method: "DELETE",
    }),
  compare: (body, options) => request("/api/simulations/compare", { ...options, method: "POST", body }),
};

export function apiOrigin() {
  if (API_BASE) return new URL(API_BASE, window.location.origin).origin;
  return window.location.origin;
}

export function apiBase() {
  return API_BASE;
}
