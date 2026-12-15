import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { deleteClient, updateClient } from "@/server/services/clients";
import { reasonRequiredSchema, updateClientSchema } from "@/lib/validation";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateClientSchema.parse(body);
    const client = await updateClient(id, parsed, actor, getClientIp(req));
    return jsonNoStore({ client });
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
    const body = await req.json();
    const { reason } = reasonRequiredSchema.parse(body);
    const result = await deleteClient(id, reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
