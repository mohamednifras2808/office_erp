import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { deleteAdvance, updateAdvance } from "@/server/services/advances";
import { reasonRequiredSchema, updateAdvanceSchema } from "@/lib/validation";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateAdvanceSchema.parse(body);
    const advance = await updateAdvance(id, parsed, actor, getClientIp(req));
    return jsonNoStore({ advance });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const { id } = await context.params;
    const { reason } = reasonRequiredSchema.parse(await req.json());
    const result = await deleteAdvance(id, reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
