import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { decryptSecret } from "@/lib/crypto";

const postSchema = z.object({ revealToken: z.string().uuid() });

/**
 * One-time whsec_ reveal: consumes the reveal token and returns the decrypted
 * secret exactly once. Raw values are never logged and never re-served.
 */
export async function POST(request: Request, { params }: { params: { batchId: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const body = postSchema.parse(await request.json());

    const reveal = await supabase.from("secret_reveals").select("*").eq("id", body.revealToken).eq("batch_id", params.batchId).single();
    if (reveal.error || !reveal.data || reveal.data.user_id !== userId) throw new Error("forbidden: reveal not found");
    if (reveal.data.revealed_at || reveal.data.consumed) throw new Error("Secret already revealed once; rotate the webhook endpoint instead");

    const plaintext = decryptSecret(reveal.data.encrypted_payload);
    await supabase.from("secret_reveals").update({ revealed_at: new Date().toISOString(), consumed: true }).eq("id", body.revealToken);

    return ok({ label: reveal.data.label, secret: plaintext });
  } catch (err) {
    return failFrom(err);
  }
}
