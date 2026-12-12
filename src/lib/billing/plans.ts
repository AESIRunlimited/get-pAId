import type { PlanTier } from "@/lib/types";

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  monthlyPrice: number;
  annualPrice: number;
  tagline: string;
  features: string[];
  entitlementKeys: string[];
}

export const PLANS: PlanDefinition[] = [
  {
    tier: "free",
    name: "Free",
    monthlyPrice: 0,
    annualPrice: 0,
    tagline: "Test-Mode scans to prove the pipeline",
    features: ["3 repo scans / month", "1 project", "1 execution / month", "Test Mode only", "Patch bundle download"],
    entitlementKeys: ["scan.test_mode", "patch_bundle"],
  },
  {
    tier: "pro",
    name: "Pro",
    monthlyPrice: 29,
    annualPrice: 290,
    tagline: "Full intake, live executions and PRs",
    features: ["50 scans / month", "10 projects", "25 executions / month", "Live Mode with approvals", "GitHub PR automation", "Conflict & fee telemetry"],
    entitlementKeys: ["scan.live_mode", "executions.live", "github_pr", "conflict_telemetry"],
  },
  {
    tier: "studio",
    name: "Studio",
    monthlyPrice: 99,
    annualPrice: 990,
    tagline: "For agencies running client Stripe estates",
    features: ["500 scans / month", "100 projects", "250 executions / month", "Multi-account Connect", "Priority execution queue", "Audit log exports"],
    entitlementKeys: ["multi_account", "priority_queue", "audit_exports"],
  },
];

export function planFor(tier: PlanTier): PlanDefinition {
  return PLANS.find((p) => p.tier === tier) ?? PLANS[0];
}

export function tierFromEntitlements(entitlementKeys: string[]): PlanTier {
  if (entitlementKeys.includes("multi_account")) return "studio";
  if (entitlementKeys.includes("scan.live_mode") || entitlementKeys.includes("github_pr")) return "pro";
  return "free";
}
