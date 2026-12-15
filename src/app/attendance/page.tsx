import { AppShell } from "@/components/AppShell";
import { AttendanceView } from "@/components/AttendanceView";
import { requirePageContext } from "@/server/page-context";
import { listSites } from "@/server/services/clients";
import { currentPeriodMonthIST } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  const { user, branding } = await requirePageContext();
  const sitesRes = await listSites({ page: 1, pageSize: 100 });
  return (
    <AppShell user={user} initialBranding={branding}>
      <AttendanceView initialMonth={currentPeriodMonthIST()} sites={sitesRes.items} />
    </AppShell>
  );
}
