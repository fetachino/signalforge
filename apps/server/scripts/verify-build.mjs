import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const required = ["@signalforge/shared", "@signalforge/simulation"];
for (const specifier of required) {
  const module = await import(specifier);
  assert.ok(module, `${specifier} did not load`);
}

const appModule = await import("../src/app.js");
assert.equal(typeof appModule.buildApp, "function");

const distRoot = new URL("../../web/dist/index.html", import.meta.url);
if (process.argv.includes("--require-web")) {
  assert.ok(
    existsSync(distRoot),
    "apps/web/dist/index.html is missing; run npm run build -w @signalforge/web first",
  );
}

console.log("server build check passed: modules resolve and app factory is exported");
