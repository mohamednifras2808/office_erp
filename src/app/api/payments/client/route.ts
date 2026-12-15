import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { AppError, errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/server/rate-limit";
import {
  createClientInvoice,
  deleteClientInvoice,
  listClientInvoices,
  recordClientPayment,
  updateClientInvoice,
} from "@/server/services/payments";
import {
  createClientInvoiceSchema,
  createPaymentSchema,
  reasonRequiredSchema,
  updateClientInvoiceSchema,
} from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const sp = req.nextUrl.searchParams;
    const items = await listClientInvoices({
      periodMonth: sp.get("periodMonth") ?? undefined,
      status: sp.get("status") ?? undefined,
      clientId: sp.get("clientId") ?? undefined,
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
    enforceRateLimit(`payment:client:${actor.id}`, RATE_LIMITS.payment);

    const body = await req.json();
    if (body.action === "CREATE_INVOICE") {
      const parsed = createClientInvoiceSchema.parse(body);
      const invoice = await createClientInvoice(parsed, actor, getClientIp(req));
      return jsonNoStore({ invoice }, 201);
    }

    if (!body.clientInvoiceId || typeof body.clientInvoiceId !== "string") {
      throw new AppError("VALIDATION_ERROR", "clientInvoiceId is required", 400);
    }
    const parsed = createPaymentSchema.parse(body);
    if (parsed.isCorrection && actor.role !== "APPROVER") {
      throw new AppError("FORBIDDEN", "Only approvers can record financial corrections or reversals", 403);
    }

    const result = await recordClientPayment(
      body.clientInvoiceId,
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

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const body = await req.json();
    if (body.action !== "UPDATE_INVOICE" || typeof body.invoiceId !== "string") {
      throw new AppError("VALIDATION_ERROR", "invoiceId and action=UPDATE_INVOICE are required", 400);
    }
    const parsed = updateClientInvoiceSchema.parse(body);
    const { reason, ...input } = parsed;
    const invoice = await updateClientInvoice(body.invoiceId, { ...input, reason }, actor, getClientIp(req));
    return jsonNoStore({ invoice });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const body = await req.json();
    if (body.action !== "DELETE_INVOICE" || typeof body.invoiceId !== "string") {
      throw new AppError("VALIDATION_ERROR", "invoiceId and action=DELETE_INVOICE are required", 400);
    }
    const { reason } = reasonRequiredSchema.parse(body);
    const result = await deleteClientInvoice(body.invoiceId, reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
