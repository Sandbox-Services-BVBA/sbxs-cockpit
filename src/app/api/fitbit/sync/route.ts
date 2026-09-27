import { canAccess } from "@/lib/session";
import { NextRequest } from "next/server";
import { syncWeightDelta, isConnected } from "@/lib/fitbit";
import { isMachineAuthorized, unauthorizedResponse } from "@/lib/api-auth";

// Called by cron daily -- only syncs last 7 days (delta)
export async function POST(request: NextRequest) {
  if (!isMachineAuthorized(request)) return unauthorizedResponse();

  // A bounded one-off catch-up can recover estimates previously discarded by the importer.
  const days = Number(request.nextUrl.searchParams.get("days") ?? "7");
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    return Response.json({ error: "days must be an integer between 1 and 30" }, { status: 400 });
  }

  if (!isConnected()) {
    return Response.json({ error: "Fitbit not connected. Visit /api/fitbit/auth first." }, { status: 400 });
  }

  try {
    const result = await syncWeightDelta(days);
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  if (!canAccess(request)) return unauthorizedResponse();

  return Response.json({ error: "Use authenticated POST" }, { status: 405 });
}
