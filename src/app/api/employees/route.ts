import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { createEmployee, listEmployees } from "@/server/services/employees";
import { createEmployeeSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireUser();
    const sp = req.nextUrl.searchParams;
    const result = await listEmployees({
      search: sp.get("search") ?? undefined,
      status: sp.get("status") ?? undefined,
      classification: sp.get("classification") ?? undefined,
      siteId: sp.get("siteId") ?? undefined,
      page: sp.get("page") ? Number(sp.get("page")) : 1,
      pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 25,
      actor,
    });
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["PAYROLL", "APPROVER"]);
    const body = await req.json();
    const parsed = createEmployeeSchema.parse(body);
    const created = await createEmployee(parsed, actor, getClientIp(req));
    return jsonNoStore({ employee: created }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
