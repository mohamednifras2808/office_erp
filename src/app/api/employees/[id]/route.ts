import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { deleteEmployee, getEmployeeById, updateEmployee } from "@/server/services/employees";
import { reasonRequiredSchema, updateEmployeeSchema } from "@/lib/validation";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireUser();
    const { id } = await context.params;
    const employee = await getEmployeeById(id, actor);
    return jsonNoStore({ employee });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateEmployeeSchema.parse(body);
    const employee = await updateEmployee(id, parsed, actor, getClientIp(req));
    return jsonNoStore({ employee });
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
    const result = await deleteEmployee(id, reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
