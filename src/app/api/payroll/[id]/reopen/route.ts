import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { reopenPayrollRun } from "@/server/services/payroll";
import { reasonRequiredSchema } from "@/lib/validation";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const { id } = await context.params;
    const body = await req.json();
    const { reason } = reasonRequiredSchema.parse(body);
    const run = await reopenPayrollRun(id, reason, actor, getClientIp(req));
    return jsonNoStore({ run });
  } catch (err) {
    return errorResponse(err);
  }
}
