import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";

export async function GET(request: Request, { params }: { params: { batchId: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const batch = await supabase.from("execution_batches").select("user_id, patch_bundle_markdown").eq("id", params.batchId).single();
    if (batch.error || !batch.data || batch.data.user_id !== userId) throw new Error("forbidden");
    if (!batch.data.patch_bundle_markdown) throw new Error("No patch bundle generated for this batch");
    return ok({ patch: batch.data.patch_bundle_markdown });
  } catch (err) {
    return failFrom(err);
  }
}
