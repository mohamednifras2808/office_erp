import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { createAdvance, listAdvances } from "@/server/services/advances";
import { createAdvanceSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const sp = req.nextUrl.searchParams;
    const result = await listAdvances({
      employeeId: sp.get("employeeId") ?? undefined,
      status: sp.get("status") ?? undefined,
      search: sp.get("search") ?? undefined,
      page: sp.get("page") ? Number(sp.get("page")) : 1,
      pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 25,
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
    const parsed = createAdvanceSchema.parse(body);
    const advance = await createAdvance(parsed, actor, getClientIp(req));
    return jsonNoStore({ advance }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
