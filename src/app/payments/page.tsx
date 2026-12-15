import { AppShell } from "@/components/AppShell";
import { PaymentsView } from "@/components/PaymentsView";
import { requirePageContext } from "@/server/page-context";
import { listClients } from "@/server/services/clients";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; status?: string; month?: string }>;
}) {
  const { user, branding } = await requirePageContext();
  const sp = await searchParams;
  const clientsRes = await listClients({ page: 1, pageSize: 100 });

  return (
    <AppShell user={user} initialBranding={branding}>
      <PaymentsView
        initialTab={sp.tab}
        initialStatus={sp.status ?? "ALL"}
        initialMonth={sp.month ?? ""}
        clients={clientsRes.items}
      />
    </AppShell>
  );
}
