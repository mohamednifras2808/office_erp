import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { lockPayrollRun } from "@/server/services/payroll";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const idempotencyKey =
      (typeof body.idempotencyKey === "string" && body.idempotencyKey) ||
      req.headers.get("x-idempotency-key") ||
      null;
    const run = await lockPayrollRun(id, idempotencyKey, actor, getClientIp(req));
    return jsonNoStore({ run });
  } catch (err) {
    return errorResponse(err);
  }
}
