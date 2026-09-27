import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ syncWeightDelta: vi.fn(), isConnected: vi.fn() }));
vi.mock("@/lib/fitbit", () => mocks);
vi.mock("@/lib/config", () => ({ config: { apiKey: "synthetic-test-key" } }));
import { POST } from "./route";

describe("bounded Fitbit catch-up", () => {
  beforeEach(() => {
    vi.stubEnv("COCKPIT_API_KEY", "synthetic-test-key"); vi.clearAllMocks();
    mocks.isConnected.mockReturnValue(true); mocks.syncWeightDelta.mockResolvedValue({ synced: 3, total: 3 });
  });
  afterEach(() => vi.unstubAllEnvs());
  const request = (query = "", authorized = true) => new NextRequest(`https://example.test/api/fitbit/sync${query}`, {
    method: "POST", headers: authorized ? { authorization: "Bearer synthetic-test-key" } : {},
  });
  it("rejects unauthenticated sync", async () => {
    expect((await POST(request("", false))).status).toBe(401);
    expect(mocks.syncWeightDelta).not.toHaveBeenCalled();
  });
  it("keeps the default seven-day cron contract", async () => {
    expect((await POST(request())).status).toBe(200);
    expect(mocks.syncWeightDelta).toHaveBeenCalledWith(7);
  });
  it("allows a thirty-day catch-up", async () => {
    expect((await POST(request("?days=30"))).status).toBe(200);
    expect(mocks.syncWeightDelta).toHaveBeenCalledWith(30);
  });
  it.each(["0", "-1", "31", "1.5", "oops", ""])("rejects invalid day range %s", async (days) => {
    expect((await POST(request(`?days=${days}`))).status).toBe(400);
    expect(mocks.syncWeightDelta).not.toHaveBeenCalled();
  });
  it("reports provider failure rather than a successful empty sync", async () => {
    mocks.syncWeightDelta.mockRejectedValue(new Error("Fitbit rate limit reached"));
    expect((await POST(request())).status).toBe(500);
  });
});
