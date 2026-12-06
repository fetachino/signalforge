import { createExampleScenario } from "@signalforge/shared";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db/database.js";
import { ScenarioRepository } from "../src/db/scenario-repository.js";

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = new ScenarioRepository(db);

const name = "My first simulation";
const existing = repo.list({ limit: 1000 }).find((item) => item.name === name);

if (existing) {
  console.log(`Seed skipped: "${name}" already exists (${existing.id}).`);
} else {
  const record = repo.create({
    name,
    description: "A three-tier checkout path you can break, tune and compare.",
    tags: ["starter", "demo"],
    scenario: createExampleScenario("example-three-service"),
  });
  console.log(`Seeded "${record.name}" as ${record.id} in ${config.dbPath}`);
}

db.close();
