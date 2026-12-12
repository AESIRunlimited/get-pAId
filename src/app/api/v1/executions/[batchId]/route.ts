import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";

export async function GET(request: Request, { params }: { params: { batchId: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const batch = await supabase.from("execution_batches").select("user_id, *").eq("id", params.batchId).single();
    if (batch.error || !batch.data || batch.data.user_id !== userId) throw new Error("forbidden");
    const { data: steps } = await supabase.from("execution_step_logs").select("*").eq("batch_id", params.batchId).order("seq");
    return ok({ batch: batch.data, steps: steps ?? [] });
  } catch (err) {
    return failFrom(err);
  }
}
