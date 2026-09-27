import { canAccess } from "@/lib/session";
import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { isMachineAuthorized, unauthorizedResponse } from "@/lib/api-auth";
import { ensureHealthWeightTable, type WeightReading } from "@/lib/health-weight";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!canAccess(request)) return unauthorizedResponse();

  const db = getDb();
  ensureHealthWeightTable(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS health_sobriety (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_date TEXT NOT NULL,
      label TEXT DEFAULT '',
      created_at DATETIME DEFAULT (datetime('now'))
    );
  `);

  const sobriety = db.prepare("SELECT * FROM health_sobriety ORDER BY id DESC LIMIT 1").get() as {
    id: number; start_date: string; label: string;
  } | undefined;

  // Weight: support ?period=2m, 6m, 1y, 2y, 5y (default 2m)
  const period = request.nextUrl.searchParams.get("period") || "2m";
  const periodDays: Record<string, number> = {
    "2m": 60, "6m": 180, "1y": 365, "2y": 730, "5y": 1825,
  };
  const days = periodDays[period] || 60;

  const weights = db.prepare(`
    SELECT weight_kg, body_fat_percent, source, recorded_at
    FROM health_weight
    WHERE recorded_at > datetime('now', ?)
    ORDER BY recorded_at ASC
  `).all(`-${days} days`) as WeightReading[];

  // Also get today's latest for the big number
  const todayWeight = db.prepare(`
    SELECT weight_kg, body_fat_percent, recorded_at
    FROM health_weight
    WHERE date(recorded_at) = date('now')
    ORDER BY recorded_at DESC LIMIT 1
  `).get() as { weight_kg: number; recorded_at: string } | undefined;

  // Total count for stats
  const totalCount = (db.prepare("SELECT COUNT(*) as c FROM health_weight").get() as { c: number }).c;

  const latestWeight = db.prepare(`SELECT weight_kg, body_fat_percent, source, recorded_at
    FROM health_weight ORDER BY recorded_at DESC LIMIT 1`).get() as WeightReading | undefined;
  const latestBodyFat = db.prepare(`SELECT body_fat_percent, source, recorded_at
    FROM health_weight WHERE body_fat_percent > 0 AND body_fat_percent < 100
    ORDER BY recorded_at DESC LIMIT 1`).get();

  return Response.json({ sobriety, weights, todayWeight, latestWeight, latestBodyFat, totalCount, period }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: NextRequest) {
  if (!isMachineAuthorized(request)) return unauthorizedResponse();

  const db = getDb();
  ensureHealthWeightTable(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS health_sobriety (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_date TEXT NOT NULL,
      label TEXT DEFAULT '',
      created_at DATETIME DEFAULT (datetime('now'))
    );
  `);

  const body = await request.json();

  if (body.type === "sobriety") {
    db.prepare("INSERT INTO health_sobriety (start_date, label) VALUES (?, ?)").run(
      body.start_date, body.label || ""
    );
    return Response.json({ ok: true });
  }

  if (body.type === "weight") {
    db.prepare(
      "INSERT OR IGNORE INTO health_weight (weight_kg, source, recorded_at) VALUES (?, 'manual', datetime('now'))"
    ).run(body.weight_kg);
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown type" }, { status: 400 });
}
