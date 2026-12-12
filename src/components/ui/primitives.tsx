import type { ReactNode } from "react";

export function Badge({
  children,
  tone = "silver",
  className = "",
}: {
  children: ReactNode;
  tone?: "silver" | "royal" | "cyan" | "crimson" | "emerald";
  className?: string;
}) {
  const tones: Record<string, string> = {
    silver: "border-slate-600/60 text-slate-300",
    royal: "border-blue-600/70 text-blue-300 bg-blue-600/10",
    cyan: "border-cyan-400/60 text-cyan-300 bg-cyan-400/10",
    crimson: "border-rose-500/70 text-rose-300 bg-rose-500/10",
    emerald: "border-emerald-500/60 text-emerald-300 bg-emerald-500/10",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function ModeBadge({ livemode }: { livemode: boolean }) {
  return livemode ? (
    <Badge tone="crimson">● LIVE MODE</Badge>
  ) : (
    <Badge tone="cyan">● TEST MODE</Badge>
  );
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const variants: Record<string, string> = {
    primary: "bg-blue-600 hover:bg-blue-500 text-white border border-blue-400/40 shadow-[0_0_20px_rgba(37,99,235,0.35)]",
    secondary: "bg-transparent hover:bg-white/5 text-slate-200 border border-slate-600/70",
    ghost: "bg-transparent hover:bg-white/5 text-slate-400 border border-transparent",
    danger: "bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/40",
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Panel({ children, className = "", active = false }: { children: ReactNode; className?: string; active?: boolean }) {
  return <div className={`panel ${active ? "panel-active" : ""} ${className}`}>{children}</div>;
}

export function Chip({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-full border px-3.5 py-1.5 text-sm transition-all duration-150 ${
        selected
          ? "border-blue-500 bg-blue-600/20 text-blue-200 shadow-[0_0_14px_rgba(37,99,235,0.35)]"
          : "border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white"
      }`}
    >
      {label}
    </button>
  );
}

export function Stat({ label, value, tone = "white" }: { label: string; value: ReactNode; tone?: "white" | "cyan" | "silver" }) {
  const colors = { white: "text-white", cyan: "text-cyan-300", silver: "text-slate-300" };
  return (
    <div>
      <div className={`mono text-lg font-semibold ${colors[tone]}`}>{value}</div>
      <div className="text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
    </div>
  );
}
