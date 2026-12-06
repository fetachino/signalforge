const integerFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimalFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function formatNumber(value, digits = 0) {
  if (!Number.isFinite(Number(value))) return "—";
  return digits > 0 ? oneDecimalFormatter.format(Number(value)) : integerFormatter.format(Number(value));
}

export function formatCompact(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    Number(value),
  );
}

export function formatPercent(value, digits = 1) {
  if (!Number.isFinite(Number(value))) return "—";
  return `${(Number(value) * 100).toFixed(digits)}%`;
}

export function formatMs(value) {
  if (!Number.isFinite(Number(value))) return "—";
  const ms = Number(value);
  if (ms >= 1000) return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)} s`;
  return `${ms.toFixed(ms < 10 ? 1 : 0)} ms`;
}

export function formatDuration(milliseconds) {
  if (!Number.isFinite(Number(milliseconds))) return "00:00";
  const totalSeconds = Math.max(0, Math.floor(Number(milliseconds) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatSimTime(milliseconds) {
  if (!Number.isFinite(Number(milliseconds))) return "0.0s";
  return `${(Number(milliseconds) / 1000).toFixed(1)}s`;
}

export function formatRps(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return `${formatNumber(value, Number(value) < 100 ? 1 : 0)} req/s`;
}

export function parseTags(value) {
  return [
    ...new Set(
      String(value)
        .split(",")
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].slice(0, 12);
}

export function titleCase(value) {
  return String(value ?? "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function relativeTime(iso) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hr ago`;
  return `${Math.round(seconds / 86400)} d ago`;
}
