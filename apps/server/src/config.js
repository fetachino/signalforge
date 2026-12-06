import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = path.resolve(SERVER_ROOT, "../..");

function readInt(value, fallback, min, max, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function readNumber(value, fallback, min, max, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}`);
  }
  return parsed;
}

function readBoolean(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

export function loadConfig(env = process.env) {
  const dbSetting = env.SIGNALFORGE_DB;
  const dbPath = !dbSetting
    ? path.join(REPO_ROOT, "data", "signalforge.db")
    : dbSetting === ":memory:"
      ? ":memory:"
      : path.resolve(REPO_ROOT, dbSetting);

  return {
    env: env.NODE_ENV ?? "development",
    host: env.HOST ?? "127.0.0.1",
    port: readInt(env.PORT, 3001, 1, 65535, "PORT"),
    logLevel: env.LOG_LEVEL ?? "info",
    webOrigin: env.WEB_ORIGIN ?? "http://localhost:5173",
    dbPath,
    tickMs: readInt(env.SIM_TICK_MS, 100, 10, 2000, "SIM_TICK_MS"),
    broadcastMs: readInt(env.SIM_BROADCAST_MS, 100, 50, 2000, "SIM_BROADCAST_MS"),
    defaultSpeed: readNumber(env.SIM_SPEED, 1, 0.25, 8, "SIM_SPEED"),
    serveWeb: readBoolean(env.SERVE_WEB, false),
    webDist: path.resolve(SERVER_ROOT, env.WEB_DIST ?? "../web/dist"),
    isProduction: env.NODE_ENV === "production",
    serverRoot: SERVER_ROOT,
    repoRoot: REPO_ROOT,
  };
}
