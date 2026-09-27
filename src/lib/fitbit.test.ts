import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb }));
import { isConnected, syncWeightDelta } from "./fitbit";

describe("Fitbit delta import", () => {
  let db: Database.Database;
  const fetchMock = vi.fn();
  beforeEach(() => {
    db = new Database(":memory:"); getDb.mockReturnValue(db);
    isConnected();
    db.prepare("INSERT INTO fitbit_tokens (id, access_token, refresh_token, expires_at) VALUES (1, ?, ?, ?)")
      .run("synthetic-access", "synthetic-refresh", Date.now() + 3600000);
    fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => { db.close(); vi.unstubAllGlobals(); });

  it("retains weight and body fat on the existing metric request and is idempotent", async () => {
    fetchMock.mockImplementation(async () => Response.json({ weight: [
      { date: "2025-01-01", time: "08:00:00", weight: 80, fat: 22.456 },
    ] }));
    await syncWeightDelta(30); await syncWeightDelta(30);
    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers).toEqual({ Authorization: "Bearer synthetic-access" });
    expect(options.cache).toBe("no-store");
    expect(db.prepare("SELECT weight_kg, body_fat_percent FROM health_weight").all())
      .toEqual([{ weight_kg: 80, body_fat_percent: 22.456 }]);
  });
  it("does not report a rate-limited request as successful", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 429 }));
    await expect(syncWeightDelta()).rejects.toThrow("rate limit");
  });
  it("rejects malformed provider data without overwriting readings", async () => {
    fetchMock.mockResolvedValue(Response.json({ unexpected: [] }));
    await expect(syncWeightDelta()).rejects.toThrow("Invalid Fitbit weight response");
  });
  it("rejects an unbounded sync before calling Fitbit", async () => {
    await expect(syncWeightDelta(31)).rejects.toThrow("between 1 and 30");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
