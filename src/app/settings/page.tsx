import { AppShell } from "@/components/AppShell";
import { SettingsView } from "@/components/SettingsView";
import { requirePageContext } from "@/server/page-context";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { user, branding } = await requirePageContext();
  const sheetsConfigured = Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY &&
      process.env.GOOGLE_SPREADSHEET_ID
  );

  return (
    <AppShell user={user} initialBranding={branding}>
      <SettingsView sheetsConfigured={sheetsConfigured} />
    </AppShell>
  );
}
