import { AppShell } from "@/components/AppShell";
import { PayrollView } from "@/components/PayrollView";
import { requirePageContext } from "@/server/page-context";
import { currentPeriodMonthIST } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function PayrollPage() {
  const { user, branding } = await requirePageContext();
  return (
    <AppShell user={user} initialBranding={branding}>
      <PayrollView initialMonth={currentPeriodMonthIST()} />
    </AppShell>
  );
}
