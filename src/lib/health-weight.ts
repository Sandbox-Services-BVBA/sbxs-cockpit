import type Database from "better-sqlite3";

export interface WeightReading {
  weight_kg: number;
  body_fat_percent: number | null;
  source: string;
  recorded_at: string;
}

export interface FitbitWeightEntry {
  date: string;
  time?: string;
  weight: number;
  fat?: number;
}

/** Additive migration: older measurements have unknown, not zero, body fat. */
export function ensureHealthWeightTable(db: Database.Database) {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS health_weight (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      weight_kg REAL NOT NULL,
      body_fat_percent REAL,
      source TEXT DEFAULT 'manual',
      recorded_at DATETIME NOT NULL UNIQUE
    )`);
    const columns = db.pragma("table_info(health_weight)") as { name: string }[];
    if (!columns.some((column) => column.name === "body_fat_percent")) {
      db.exec("ALTER TABLE health_weight ADD COLUMN body_fat_percent REAL");
    }
  }).immediate();
}

export function validBodyFat(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 100;
}

export function upsertFitbitWeights(db: Database.Database, entries: FitbitWeightEntry[]) {
  ensureHealthWeightTable(db);
  const statement = db.prepare(`
    INSERT INTO health_weight (weight_kg, body_fat_percent, source, recorded_at)
    VALUES (?, ?, 'fitbit', ?)
    ON CONFLICT(recorded_at) DO UPDATE SET
      weight_kg = excluded.weight_kg,
      body_fat_percent = COALESCE(excluded.body_fat_percent, health_weight.body_fat_percent),
      source = 'fitbit'
  `);
  return db.transaction(() => {
    let synced = 0;
    for (const entry of entries) {
      const time = entry.time || "00:00:00";
      if (typeof entry.weight !== "number" || !Number.isFinite(entry.weight) || entry.weight <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !/^\d{2}:\d{2}:\d{2}$/.test(time)) continue;
      const recordedAt = `${entry.date}T${time}`;
      if (!Number.isFinite(Date.parse(recordedAt))) continue;
      statement.run(entry.weight, validBodyFat(entry.fat) ? entry.fat : null, recordedAt);
      synced++;
    }
    return synced;
  })();
}
