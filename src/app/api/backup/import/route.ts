import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import { importFullJsonBackup } from "@/server/services/backup";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    enforceRateLimit(`backup:import:${actor.id}`, RATE_LIMITS.importData);

    const body = await req.json();
    if (!body.confirmed) {
      throw new AppError("VALIDATION_ERROR", "Explicit confirmation is required to import backup data", 400);
    }
    const reason =
      typeof body.reason === "string" && body.reason.trim().length >= 3
        ? body.reason.trim()
        : "Full JSON backup restore";

    const result = await importFullJsonBackup(body.bundle, reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
