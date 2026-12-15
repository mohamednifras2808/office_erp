import { AppShell } from "@/components/AppShell";
import { AdvancesView } from "@/components/AdvancesView";
import { requirePageContext } from "@/server/page-context";
import { listEmployees } from "@/server/services/employees";

export const dynamic = "force-dynamic";

export default async function AdvancesPage() {
  const { user, branding } = await requirePageContext();
  const empRes = await listEmployees({ page: 1, pageSize: 100, actor: user });
  return (
    <AppShell user={user} initialBranding={branding}>
      <AdvancesView employees={empRes.items} />
    </AppShell>
  );
}
