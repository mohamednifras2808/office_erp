import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import {
  listBackupManifests,
  restoreFromGoogleSheets,
  syncToGoogleSheets,
  verifyGoogleSheetsBackup,
} from "@/server/services/backup";

export async function GET(req: NextRequest) {
  try {
    await requireRole(["APPROVER"]);
    const action = req.nextUrl.searchParams.get("action");
    if (action === "verify") {
      const verification = await verifyGoogleSheetsBackup();
      return jsonNoStore(verification);
    }
    const manifests = await listBackupManifests();
    const configured = Boolean(
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
        process.env.GOOGLE_PRIVATE_KEY &&
        process.env.GOOGLE_SPREADSHEET_ID
    );
    return jsonNoStore({ manifests, configured });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const body = await req.json();
    const action = body.action;

    if (action === "sync") {
      enforceRateLimit(`backup:sheets:sync:${actor.id}`, RATE_LIMITS.exportData);
      const result = await syncToGoogleSheets(actor, getClientIp(req));
      return jsonNoStore(result);
    }

    if (action === "restore") {
      enforceRateLimit(`backup:sheets:restore:${actor.id}`, RATE_LIMITS.restoreData);
      if (!body.confirmed) {
        throw new AppError("VALIDATION_ERROR", "Explicit confirmation is required for restore", 400);
      }
      const reason =
        typeof body.reason === "string" && body.reason.trim().length >= 3
          ? body.reason.trim()
          : "Google Sheets backup restore";
      const result = await restoreFromGoogleSheets(reason, actor, getClientIp(req));
      return jsonNoStore(result);
    }

    throw new AppError("VALIDATION_ERROR", "Invalid action. Expected 'sync' or 'restore'", 400);
  } catch (err) {
    return errorResponse(err);
  }
}
