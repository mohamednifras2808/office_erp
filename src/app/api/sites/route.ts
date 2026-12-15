import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { createSite, listSites } from "@/server/services/clients";
import { createSiteSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireUser();
    const sp = req.nextUrl.searchParams;
    const result = await listSites({
      search: sp.get("search") ?? undefined,
      clientId: sp.get("clientId") ?? undefined,
      status: sp.get("status") ?? undefined,
      page: sp.get("page") ? Number(sp.get("page")) : 1,
      pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 50,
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
    const parsed = createSiteSchema.parse(body);
    const site = await createSite(parsed, actor, getClientIp(req));
    return jsonNoStore({ site }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}
