import Database from "better-sqlite3";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureHealthWeightTable, upsertFitbitWeights } from "@/lib/health-weight";
import { issueSessionCookie } from "@/lib/session";

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb }));
vi.mock("@/lib/config", () => ({ config: { apiKey: "synthetic-test-key" } }));
import { GET, POST } from "./route";

describe("private health readings API", () => {
  let db: Database.Database;
  beforeEach(() => {
    db = new Database(":memory:"); getDb.mockReturnValue(db); getDb.mockClear();
    vi.stubEnv("COCKPIT_API_KEY", "synthetic-test-key");
    vi.stubEnv("COCKPIT_PASSWORD", "synthetic-test-password");
  });
  afterEach(() => { db.close(); vi.unstubAllEnvs(); });

  it("rejects anonymous reads before opening the database", async () => {
    expect((await GET(new NextRequest("https://example.test/api/health"))).status).toBe(401);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns null gaps, independent latest dates and private no-store headers for a browser session", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    upsertFitbitWeights(db, [{ date: yesterday, weight: 80, fat: 20 }, { date: today, weight: 81 }]);
    const result = await GET(new NextRequest("https://example.test/api/health", {
      headers: { cookie: issueSessionCookie().split(";")[0] },
    }));
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    const data = await result.json();
    expect(data.weights.map((w: { body_fat_percent: number | null }) => w.body_fat_percent)).toEqual([20, null]);
    expect(data.latestWeight.recorded_at).toContain(today);
    expect(data.latestBodyFat.recorded_at).toContain(yesterday);
    expect(data.totalCount).toBe(2);
  });

  it("retains bearer access and handles a migrated empty database", async () => {
    const result = await GET(new NextRequest("https://example.test/api/health", {
      headers: { authorization: "Bearer synthetic-test-key" },
    }));
    expect(result.status).toBe(200);
    expect((await result.json()).weights).toEqual([]);
  });

  it("does not allow a browser session to use the machine-only manual write", async () => {
    ensureHealthWeightTable(db);
    expect((await POST(new NextRequest("https://example.test/api/health", {
      method: "POST", headers: { cookie: issueSessionCookie().split(";")[0] },
      body: JSON.stringify({ type: "weight", weight_kg: 80 }),
    }))).status).toBe(401);
    expect((db.prepare("SELECT COUNT(*) AS count FROM health_weight").get() as { count: number }).count).toBe(0);
  });
});
