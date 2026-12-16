"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CalendarCheck,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { WorkspaceIcon } from "./WorkspaceIcon";
import type { AuthUser } from "@/server/auth";
import { AIAssistant } from "./AIAssistant";

export interface WorkspaceBranding {
  workspaceName: string;
  workspaceIcon: string;
  operatorName: string;
  demoMode: boolean;
}

interface WorkspaceContextValue {
  branding: WorkspaceBranding;
  setBranding: (next: WorkspaceBranding) => void;
  user: AuthUser;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside AppShell");
  }
  return ctx;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/employees", label: "Employees", icon: Users },
  { href: "/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/advances", label: "Advances", icon: Wallet },
  { href: "/payroll", label: "Payroll", icon: FileSpreadsheet },
  { href: "/payments", label: "Payments", icon: CreditCard },
  { href: "/clients", label: "Clients & sites", icon: Building2 },
] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "OP";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function AppShell({
  user,
  initialBranding,
  children,
}: {
  user: AuthUser;
  initialBranding: WorkspaceBranding;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [branding, setBranding] = useState<WorkspaceBranding>(initialBranding);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setBranding(initialBranding);
  }, [initialBranding]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = branding.workspaceName;
    }
  }, [branding.workspaceName]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const accessLabel = branding.demoMode
    ? "Sample data"
    : user.role === "APPROVER"
      ? "Approver access"
      : user.role === "PAYROLL"
        ? "Payroll access"
        : "Attendance access";

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-slate-200 bg-slate-50/80">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2.5 border-b border-slate-200 bg-white px-4 py-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0f4c5c] text-white">
            <WorkspaceIcon icon={branding.workspaceIcon} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p
              data-testid="sidebar-workspace-name"
              title={branding.workspaceName}
              className="truncate text-sm font-semibold text-slate-900"
            >
              {branding.workspaceName}
            </p>
            <p className="text-[11px] text-slate-500">Agency Operations</p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex flex-1 flex-col px-2.5 py-3">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Workspace
          </p>
          <div className="flex flex-1 flex-col justify-around gap-1 pb-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#0f4c5c]/10 text-[#0f4c5c] ring-1 ring-inset ring-[#0f4c5c]/10"
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      <div className="space-y-1 border-t border-slate-200 bg-white p-2">
        <Link
          href="/settings"
          data-testid="profile-settings-link"
          aria-label="Open Settings"
          onClick={() => setMobileOpen(false)}
          className={`flex items-center gap-2.5 rounded-md p-1.5 text-left transition-colors ${
            pathname === "/settings"
              ? "bg-[#0f4c5c]/10 ring-1 ring-[#0f4c5c]/30"
              : "hover:bg-slate-100"
          }`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">
            {getInitials(branding.operatorName)}
          </div>
          <div className="min-w-0 flex-1">
            <p
              data-testid="sidebar-operator-name"
              className="truncate text-sm font-medium text-slate-900"
            >
              {branding.operatorName}
            </p>
            <p className="truncate text-xs text-slate-500">{accessLabel}</p>
          </div>
        </Link>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <WorkspaceContext.Provider value={{ branding, setBranding, user }}>
      <div className="flex min-h-screen">
        <aside className="hidden w-60 shrink-0 lg:block">{sidebarContent}</aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 h-full w-72 max-w-[85vw] shadow-2xl">
              {sidebarContent}
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 lg:hidden">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0f4c5c] text-white">
                <WorkspaceIcon icon={branding.workspaceIcon} className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold text-slate-900 truncate max-w-[200px]">
                {branding.workspaceName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
          </header>

          <main className="app-main flex-1 px-4 py-4 sm:px-5 lg:px-6">
            {children}
          </main>
          <AIAssistant />
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}
