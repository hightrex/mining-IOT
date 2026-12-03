/**
 * reset-db.ts
 * -----------
 * Clears readings, device state, and event logs from SQLite so the dashboard
 * starts clean with live hardware data.
 *
 * Usage:
 *   npm run db:reset              # clear all telemetry, devices, and events
 *   npm run db:reset -- --seed    # clear only simulated (sim-*) data
 */
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

function loadDatabasePath(): string {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf-8");
    for (const line of content.split("\n")) {
      const match = line.match(/^DATABASE_PATH=(.*)$/);
      if (match?.[1]) return match[1].trim();
    }
  }
  return process.env.DATABASE_PATH ?? "./data/readings.db";
}

const dbPath = loadDatabasePath();
if (!fs.existsSync(dbPath)) {
  console.log(`No database file found at ${dbPath} — nothing to reset.`);
  process.exit(0);
}

const seedOnly = process.argv.includes("--seed");
const db = new Database(dbPath);

if (seedOnly) {
  const r = db.prepare("DELETE FROM readings WHERE device_id LIKE 'sim-%'").run();
  const d = db.prepare("DELETE FROM devices WHERE device_id LIKE 'sim-%'").run();
  const e = db.prepare("DELETE FROM events WHERE device_id LIKE 'sim-%'").run();
  console.log(
    `Deleted simulated rows: ${r.changes} readings, ${d.changes} devices, ${e.changes} events.`
  );
} else {
  const r = db.prepare("DELETE FROM readings").run();
  const d = db.prepare("DELETE FROM devices").run();
  const e = db.prepare("DELETE FROM events").run();
  console.log(
    `Cleared ${r.changes} readings, ${d.changes} devices, and ${e.changes} events from ${dbPath}.`
  );
}
