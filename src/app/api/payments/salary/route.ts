import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import { listSalaryPayables, recordSalaryPayment } from "@/server/services/payments";
import { createPaymentSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const sp = req.nextUrl.searchParams;
    const items = await listSalaryPayables({
      periodMonth: sp.get("periodMonth") ?? undefined,
      status: sp.get("status") ?? undefined,
      search: sp.get("search") ?? undefined,
    });
    return jsonNoStore({ items });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    enforceRateLimit(`payment:salary:${actor.id}`, RATE_LIMITS.payment);

    const body = await req.json();
    if (!body.payrollLineId || typeof body.payrollLineId !== "string") {
      throw new AppError("VALIDATION_ERROR", "payrollLineId is required", 400);
    }
    const parsed = createPaymentSchema.parse(body);
    if (parsed.isCorrection && actor.role !== "APPROVER") {
      throw new AppError("FORBIDDEN", "Only approvers can record financial corrections or reversals", 403);
    }

    const result = await recordSalaryPayment(
      body.payrollLineId,
      {
        ...parsed,
        idempotencyKey: parsed.idempotencyKey ?? req.headers.get("x-idempotency-key") ?? null,
      },
      actor,
      getClientIp(req)
    );
    return jsonNoStore(result, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
