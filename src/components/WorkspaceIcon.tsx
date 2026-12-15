"use client";

import { BadgeCheck, Briefcase, Building2, Lock, Shield } from "lucide-react";

export function WorkspaceIcon({
  icon,
  className = "h-5 w-5",
}: {
  icon: string;
  className?: string;
}) {
  switch (icon) {
    case "building":
      return <Building2 className={className} aria-hidden="true" />;
    case "lock":
      return <Lock className={className} aria-hidden="true" />;
    case "briefcase":
      return <Briefcase className={className} aria-hidden="true" />;
    case "badge":
      return <BadgeCheck className={className} aria-hidden="true" />;
    case "shield":
    default:
      return <Shield className={className} aria-hidden="true" />;
  }
}
