import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";

const postSchema = z.object({
  decisions: z.array(
    z.object({
      itemId: z.string().uuid(),
      approve: z.boolean(),
      platform: z.enum(["web", "android"]),
    })
  ).min(1).max(100),
});

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    const plan = (await supabase.from("unified_plans").select("*").eq("project_id", params.id).order("created_at", { ascending: false }).limit(1)).data?.[0] ?? null;
    const items = plan ? (await supabase.from("plan_action_items").select("*").eq("plan_id", plan.id).order("seq")).data ?? [] : [];
    return ok({
      plan: plan
        ? {
            id: plan.id,
            summary: plan.summary,
            conflicts: plan.conflicts,
            warnings: plan.warnings,
            feeBreakdown: plan.fee_breakdown,
            estimatedMinutes: plan.estimated_minutes,
          }
        : null,
      items,
    });
  } catch (err) {
    return failFrom(err);
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    const body = postSchema.parse(await request.json());
    for (const d of body.decisions) {
      const item = await supabase.from("plan_action_items").select("id, project_id").eq("id", d.itemId).single();
      if (item.error || !item.data || item.data.project_id !== params.id) throw new Error(`Item ${d.itemId} not in this project`);
      await supabase
        .from("plan_action_items")
        .update({
          approval_state: d.approve ? "approved" : "rejected",
          approved_platform: d.approve ? d.platform : null,
          approved_at: d.approve ? new Date().toISOString() : null,
        })
        .eq("id", d.itemId);
    }

    await supabase.from("audit_logs").insert({
      user_id: userId,
      project_id: params.id,
      action: "approvals.submitted",
      actor_platform: body.decisions[0].platform,
      metadata: { count: body.decisions.length },
    });

    return ok({ updated: body.decisions.length });
  } catch (err) {
    return failFrom(err);
  }
}
