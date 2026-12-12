import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { runExecution } from "@/lib/execution/engine";

const postSchema = z.object({
  planId: z.string().uuid(),
  connectionId: z.string().uuid(),
  confirmLivemode: z.boolean().optional(),
});

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");

    const body = postSchema.parse(await request.json());
    const connection = (await supabase.from("stripe_connections").select("*").eq("id", body.connectionId).eq("project_id", params.id).eq("status", "active").single()).data;
    if (!connection) throw new Error("No active Stripe connection for this project; complete OAuth first");

    if (connection.livemode && !body.confirmLivemode) {
      return failFrom(new Error("Live Mode execution requires explicit confirmLivemode=true"));
    }

    const { data: approved } = await supabase.from("plan_action_items").select("id").eq("plan_id", body.planId).eq("approval_state", "approved");
    if (!approved || approved.length === 0) throw new Error("No approved action items for this plan");

    const { data: batch, error } = await supabase
      .from("execution_batches")
      .insert({
        project_id: params.id,
        user_id: userId,
        plan_id: body.planId,
        connection_id: body.connectionId,
        livemode: connection.livemode,
        total_steps: approved.length,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await supabase.from("audit_logs").insert({
      user_id: userId,
      project_id: params.id,
      action: "execution.started",
      metadata: { batchId: batch.id, livemode: connection.livemode },
    });

    void runExecution(batch.id).catch(async (err) => {
      await supabase.from("execution_batches").update({ status: "failed", finished_at: new Date().toISOString() }).eq("id", batch.id);
      await supabase.from("audit_logs").insert({ user_id: userId, project_id: params.id, action: "execution.error", metadata: { batchId: batch.id, error: String(err) } });
    });

    return ok({ batch });
  } catch (err) {
    return failFrom(err);
  }
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const project = await supabase.from("projects").select("user_id").eq("id", params.id).single();
    if (project.error || !project.data || project.data.user_id !== userId) throw new Error("forbidden");
    const { data } = await supabase.from("execution_batches").select("*").eq("project_id", params.id).order("created_at", { ascending: false });
    return ok({ batches: data ?? [] });
  } catch (err) {
    return failFrom(err);
  }
}
