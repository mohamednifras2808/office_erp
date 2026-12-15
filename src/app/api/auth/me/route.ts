import { getCurrentUser } from "@/server/auth";
import { errorResponse, jsonNoStore } from "@/server/errors";
import { getWorkspaceSettings } from "@/server/services/workspace";

export async function GET() {
  try {
    const user = await getCurrentUser();
    const settings = await getWorkspaceSettings();
    return jsonNoStore({ user, settings });
  } catch (err) {
    return errorResponse(err);
  }
}
