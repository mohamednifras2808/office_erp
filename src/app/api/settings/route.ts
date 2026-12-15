import { NextRequest } from "next/server";
import { requireRole, requireUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getClientIp } from "@/server/http";
import { getWorkspaceSettings, updateWorkspaceSettings } from "@/server/services/workspace";
import { workspaceSettingsSchema } from "@/lib/validation";

export async function GET() {
  try {
    await requireUser();
    const settings = await getWorkspaceSettings();
    return jsonNoStore({ settings });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await requireRole(["APPROVER"]);
    const body = await req.json();
    const parsed = workspaceSettingsSchema.parse(body);
    const settings = await updateWorkspaceSettings(parsed, actor, getClientIp(req));
    return jsonNoStore({ settings });
  } catch (err) {
    return errorResponse(err);
  }
}
