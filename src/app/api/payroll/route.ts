import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { calculatePayrollDraft, getLatestPayrollRun } from "@/server/services/payroll";
import { currentPeriodMonthIST } from "@/lib/dates";
import { periodMonthSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const rawMonth = req.nextUrl.searchParams.get("periodMonth") || currentPeriodMonthIST();
    const periodMonth = periodMonthSchema.parse(rawMonth);
    const data = await getLatestPayrollRun(periodMonth);
    return jsonNoStore(data);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const body = await req.json();
    const periodMonth = periodMonthSchema.parse(body.periodMonth || currentPeriodMonthIST());
    const run = await calculatePayrollDraft(periodMonth, actor, getClientIp(req));
    return jsonNoStore({ run });
  } catch (err) {
    return errorResponse(err);
  }
}
