import { NextRequest } from "next/server";
import { requireRole } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { clearDemoData } from "@/server/services/workspace";
import { reasonRequiredSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const body = await req.json();
    const { reason } = reasonRequiredSchema.parse(body);
    const result = await clearDemoData(reason, actor, getClientIp(req));
    return jsonNoStore(result);
  } catch (err) {
    return errorResponse(err);
  }
}
