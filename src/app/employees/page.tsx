import { AppShell } from "@/components/AppShell";
import { EmployeesView } from "@/components/EmployeesView";
import { requirePageContext } from "@/server/page-context";
import { listSites } from "@/server/services/clients";

export const dynamic = "force-dynamic";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { user, branding } = await requirePageContext();
  const sp = await searchParams;
  const sitesRes = await listSites({ page: 1, pageSize: 100 });

  return (
    <AppShell user={user} initialBranding={branding}>
      <EmployeesView initialStatus={sp.status ?? "ALL"} sites={sitesRes.items} />
    </AppShell>
  );
}
