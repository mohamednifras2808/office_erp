import { redirect } from "next/navigation";
import { getCurrentUser, type AuthUser } from "./auth";
import { getWorkspaceSettings } from "./services/workspace";
import type { WorkspaceBranding } from "@/components/AppShell";

export async function requirePageContext(): Promise<{
  user: AuthUser;
  branding: WorkspaceBranding;
}> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  const settings = await getWorkspaceSettings();
  return {
    user,
    branding: {
      workspaceName: settings.workspaceName,
      workspaceIcon: settings.workspaceIcon,
      operatorName: settings.operatorName,
      demoMode: settings.demoMode,
    },
  };
}
