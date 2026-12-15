import { NextRequest } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getOverviewMetrics } from "@/server/services/overview";
import { currentPeriodMonthIST } from "@/lib/dates";
import { periodMonthSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const rawMonth = req.nextUrl.searchParams.get("periodMonth") || currentPeriodMonthIST();
    const periodMonth = periodMonthSchema.parse(rawMonth);
    const metrics = await getOverviewMetrics(periodMonth);
    return jsonNoStore(metrics);
  } catch (err) {
    return errorResponse(err);
  }
}
