import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureHealthWeightTable, upsertFitbitWeights, validBodyFat } from "./health-weight";

describe("weight and estimated body fat storage", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); });
  afterEach(() => db.close());

  it("migrates legacy readings without changing them or inventing fat values", () => {
    db.exec(`CREATE TABLE health_weight (id INTEGER PRIMARY KEY, weight_kg REAL NOT NULL,
      source TEXT, recorded_at TEXT UNIQUE);
      INSERT INTO health_weight VALUES (1, 80, 'manual', '2025-01-01T08:00:00');`);
    ensureHealthWeightTable(db);
    ensureHealthWeightTable(db);
    expect(db.prepare("SELECT * FROM health_weight").get()).toEqual({
      id: 1, weight_kg: 80, source: "manual", recorded_at: "2025-01-01T08:00:00", body_fat_percent: null,
    });
  });

  it("upserts a same-time reading, keeps raw precision and preserves an estimate if omitted later", () => {
    const reading = { date: "2025-01-02", time: "07:00:00", weight: 81, fat: 21.345 };
    expect(upsertFitbitWeights(db, [reading])).toBe(1);
    upsertFitbitWeights(db, [{ ...reading, weight: 80.9, fat: 21.123 }]);
    upsertFitbitWeights(db, [{ ...reading, weight: 80.8, fat: undefined }]);
    expect(db.prepare("SELECT weight_kg, body_fat_percent, source FROM health_weight").all())
      .toEqual([{ weight_kg: 80.8, body_fat_percent: 21.123, source: "fitbit" }]);
  });

  it.each([undefined, null, 0, -1, 100, 101, NaN, Infinity, "20"])("rejects invalid fat %s", (fat) => {
    expect(validBodyFat(fat)).toBe(false);
    upsertFitbitWeights(db, [{ date: "2025-01-03", weight: 80, fat: fat as number }]);
    expect(db.prepare("SELECT body_fat_percent FROM health_weight").get()).toEqual({ body_fat_percent: null });
  });

  it("does not propagate body fat to a different weigh-in", () => {
    upsertFitbitWeights(db, [
      { date: "2025-01-01", weight: 80, fat: 20 },
      { date: "2025-01-02", weight: 81 },
    ]);
    expect(db.prepare("SELECT body_fat_percent FROM health_weight ORDER BY recorded_at").all())
      .toEqual([{ body_fat_percent: 20 }, { body_fat_percent: null }]);
  });

  it("skips invalid weights and malformed timestamps", () => {
    expect(upsertFitbitWeights(db, [
      { date: "2025-01-01", weight: NaN }, { date: "2025-01-01", weight: 0 },
      { date: "not-a-date", weight: 80 }, { date: "2025-01-01", time: "99:99:99", weight: 80 },
    ])).toBe(0);
  });
});
