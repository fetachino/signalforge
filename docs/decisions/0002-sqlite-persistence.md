# ADR-002: SQLite instead of PostgreSQL/Prisma

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

SignalForge stores user-authored scenarios. The project is a single-tenant local tool with one API process, no accounts and no collaboration. The original brief allowed PostgreSQL/Prisma only if they were needed. Adding either would impose a database service, migrations and credentials on every user for a small JSON-shaped workload.

## Decision

Use Node's built-in `node:sqlite` with a small repository layer (`apps/server/src/db`). Store each scenario as validated JSON in a `scenarios` table, with schema migrations tracked in `schema_migrations`. Set WAL mode and a busy timeout. Default the file to `data/signalforge.db`; tests use `:memory:`.

Bundled examples are generated from shared TypeScript and are deliberately not persisted, so they cannot be modified and stay current after upgrades.

## Alternatives considered

- **PostgreSQL + Prisma.** Better for multi-user concurrency, managed backups and relational querying; overkill for one process and one small table. It would add infrastructure to the quick start.
- **JSON files.** Simple, but no transactions, migrations or safe concurrent writes; SQLite is a better fit with almost the same operational cost.
- **Browser localStorage.** Fine for a demo, but it cannot back the server API or demonstrate persistence across clients.

## Consequences

- Node >=22.13 is required for `node:sqlite`; this is documented in `engines`.
- The API is designed for one process. Do not scale it horizontally with a shared SQLite file as a multi-writer database.
- A future multi-user deployment would replace the repository with PostgreSQL; the route and validation layers are already separated from storage.
- Docker Compose mounts `/app/data` as a named volume so the database survives container replacement.
