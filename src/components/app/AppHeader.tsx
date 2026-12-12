"use client";

import Link from "next/link";
import { ModeBadge } from "@/components/ui/primitives";

export function AppHeader({
  projectName,
  stripeUserId,
  livemode,
  actions,
}: {
  projectName?: string | null;
  stripeUserId?: string | null;
  livemode: boolean;
  actions?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-black/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-6">
        <Link href="/dashboard" className="mono text-sm font-semibold tracking-wide text-white">
          GET <span className="text-blue-400">pAId</span>
        </Link>
        <div className="h-5 w-px bg-slate-800" />
        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
          <span className="shrink-0 text-slate-600">Project</span>
          <span className="truncate text-slate-200">{projectName ?? "—"}</span>
        </div>
        <div className="hidden h-5 w-px bg-slate-800 sm:block" />
        <div className="mono hidden items-center gap-1 text-xs sm:flex">
          <span className="text-slate-600">acct</span>
          <span className="text-slate-400">{stripeUserId ?? "not connected"}</span>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {actions}
          <ModeBadge livemode={livemode} />
        </div>
      </div>
    </header>
  );
}
