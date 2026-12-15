import { AppShell } from "@/components/AppShell";
import { ClientsSitesView } from "@/components/ClientsSitesView";
import { requirePageContext } from "@/server/page-context";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const { user, branding } = await requirePageContext();
  return (
    <AppShell user={user} initialBranding={branding}>
      <ClientsSitesView />
    </AppShell>
  );
}
