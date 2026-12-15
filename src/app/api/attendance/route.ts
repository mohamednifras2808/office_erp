import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { getAttendanceGrid, saveAttendanceGrid } from "@/server/services/attendance";
import { periodMonthSchema, saveAttendanceSchema } from "@/lib/validation";
import { currentPeriodMonthIST } from "@/lib/dates";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const sp = req.nextUrl.searchParams;
    const periodMonth = periodMonthSchema.parse(sp.get("periodMonth") || currentPeriodMonthIST());
    const siteId = sp.get("siteId");
    if (!siteId) {
      throw new AppError("VALIDATION_ERROR", "siteId query parameter is required", 400);
    }
    const grid = await getAttendanceGrid({ periodMonth, siteId });
    return jsonNoStore(grid);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["ATTENDANCE", "PAYROLL", "APPROVER"]);
    const body = await req.json();
    const parsed = saveAttendanceSchema.parse(body);
    const result = await saveAttendanceGrid(parsed, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
