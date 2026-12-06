import { randomUUID } from "node:crypto";

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toSummary(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tags: parseJson(row.tags, []),
    builtin: false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRecord(row) {
  return { ...toSummary(row), scenario: parseJson(row.config, null) };
}

export class ScenarioRepository {
  constructor(db) {
    this.db = db;
  }

  list({ limit = 100, offset = 0 } = {}) {
    const rows = this.db
      .prepare("SELECT * FROM scenarios ORDER BY updated_at DESC, name ASC LIMIT ? OFFSET ?")
      .all(limit, offset);
    return rows.map(toRecord);
  }

  count() {
    return this.db.prepare("SELECT COUNT(*) AS count FROM scenarios").get().count;
  }

  get(id) {
    const row = this.db.prepare("SELECT * FROM scenarios WHERE id = ?").get(id);
    return row ? toRecord(row) : null;
  }

  create({ name, description, tags, scenario }) {
    const now = new Date().toISOString();
    const id = `scn-${randomUUID()}`;
    this.db
      .prepare(
        "INSERT INTO scenarios (id, name, description, tags, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, name, description, JSON.stringify(tags), JSON.stringify(scenario), now, now);
    return this.get(id);
  }

  update(id, { name, description, tags, scenario }) {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "UPDATE scenarios SET name = ?, description = ?, tags = ?, config = ?, updated_at = ? WHERE id = ?",
      )
      .run(name, description, JSON.stringify(tags), JSON.stringify(scenario), now, id);
    return result.changes > 0 ? this.get(id) : null;
  }

  remove(id) {
    const result = this.db.prepare("DELETE FROM scenarios WHERE id = ?").run(id);
    return result.changes > 0;
  }
}
