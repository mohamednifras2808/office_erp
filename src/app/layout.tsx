import type { Metadata } from "next";
import "./globals.css";
import { getWorkspaceSettings } from "@/server/services/workspace";

export async function generateMetadata(): Promise<Metadata> {
  try {
    const settings = await getWorkspaceSettings();
    return {
      title: settings.workspaceName,
      description: "Security agency workforce, attendance, payroll, and collections management",
    };
  } catch {
    return {
      title: "Cordial Security Management & Services",
      description: "Security agency workforce, attendance, payroll, and collections management",
    };
  }
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
