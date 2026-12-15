import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import { exportFullJsonBackup } from "@/server/services/backup";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    enforceRateLimit(`backup:export:${actor.id}`, RATE_LIMITS.exportData);
    const bundle = await exportFullJsonBackup(actor, getClientIp(req));
    return jsonNoStore(bundle);
  } catch (err) {
    return errorResponse(err);
  }
}
