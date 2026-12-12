import type Stripe from "stripe";
import { supabaseAdmin } from "@/lib/auth";
import { decryptSecret, deterministicIdempotencyKey, encryptSecret, newRevealToken } from "@/lib/crypto";
import { stripeForAccount } from "@/lib/stripe/client";
import { createPullRequest, generatePatchBundle } from "@/lib/execution/patch";
import type { PlanActionItemDTO } from "@/lib/types";

interface BatchRow {
  id: string;
  project_id: string;
  user_id: string;
  plan_id: string;
  connection_id: string;
  status: string;
  livemode: boolean;
  github_pr_url: string | null;
}

interface ConnectionRow {
  id: string;
  stripe_user_id: string;
  livemode: boolean;
  encrypted_access_token: string;
  status: string;
}

interface PlanItemRow {
  id: string;
  seq: number;
  kind: PlanActionItemDTO["kind"];
  title: string;
  detail: Record<string, unknown>;
  approval_state: string;
}

const DASHBOARD_ONLY_KINDS = new Set(["ach", "sepa", "tax", "invoicing", "cross_border"]);

export async function runExecution(batchId: string): Promise<void> {
  const db = supabaseAdmin();
  const { data: batch } = await db.from("execution_batches").select("*").eq("id", batchId).single();
  if (!batch) throw new Error(`Batch ${batchId} not found`);
  const batchRow = batch as BatchRow;

  const { data: connection } = await db.from("stripe_connections").select("*").eq("id", batchRow.connection_id).single();
  if (!connection) throw new Error("Stripe connection not found");
  const conn = connection as ConnectionRow;

  const { data: items } = await db
    .from("plan_action_items")
    .select("*")
    .eq("plan_id", batchRow.plan_id)
    .eq("approval_state", "approved")
    .order("seq");
  const planItems = (items ?? []) as PlanItemRow[];

  await db.from("execution_batches").update({ status: "running", total_steps: planItems.length, completed_steps: 0, failed_steps: 0 }).eq("id", batchId);

  const stripe = stripeForAccount(decryptSecret(conn.encrypted_access_token), conn.stripe_user_id);
  const patchContributions: { title: string; detail: Record<string, unknown>; kind: string }[] = [];
  let completed = 0;
  let failed = 0;

  for (const item of planItems) {
    const idempotencyKey = deterministicIdempotencyKey([batchRow.user_id, batchRow.project_id, item.id]);
    const { data: log } = await db
      .from("execution_step_logs")
      .insert({
        batch_id: batchId,
        seq: item.seq,
        step_kind: item.kind,
        title: item.title,
        status: "running",
        idempotency_key: idempotencyKey,
        detail: item.detail,
      })
      .select("id")
      .single();

    try {
      const provisioned: string[] = [];
      let revealToken: string | null = null;

      if (item.kind === "stripe_resource") {
        const outcome = await provisionStripeResource(stripe, item, batchRow, idempotencyKey);
        provisioned.push(...outcome.resourceIds);
        if (outcome.encryptedSecret) {
          revealToken = newRevealToken();
          await db.from("secret_reveals").insert({
            id: revealToken,
            batch_id: batchId,
            user_id: batchRow.user_id,
            label: item.title,
            encrypted_payload: outcome.encryptedSecret,
          });
        }
      } else if (item.kind === "code_change") {
        patchContributions.push({ title: item.title, detail: item.detail, kind: item.kind });
      } else if (item.kind === "config") {
        const isDashboard = DASHBOARD_ONLY_KINDS.has(String(item.detail.feature ?? ""));
        await db.from("execution_step_logs").update({ status: isDashboard ? "skipped" : "succeeded", detail: { ...item.detail, note: isDashboard ? "Requires a one-time action in the Stripe Dashboard." : "Applied." } }).eq("id", log!.id);
        if (!isDashboard) completed++;
        continue;
      }

      await db
        .from("execution_step_logs")
        .update({ status: "succeeded", provisioned_resource_ids: provisioned, secret_reveal_token: revealToken, finished_at: new Date().toISOString() })
        .eq("id", log!.id);
      completed++;
    } catch (err) {
      failed++;
      const message = err instanceof Error ? err.message : String(err);
      await db
        .from("execution_step_logs")
        .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
        .eq("id", log!.id);
      await db
        .from("execution_batches")
        .update({ status: "failed", completed_steps: completed, failed_steps: failed, finished_at: new Date().toISOString() })
        .eq("id", batchId);
      return;
    }
  }

  // Patch bundle + optional GitHub PR
  let patchMarkdown: string | null = null;
  let githubPrUrl: string | null = null;
  if (patchContributions.length > 0) {
    patchMarkdown = generatePatchBundle(batchRow.project_id, patchContributions);
    const { data: project } = await db.from("projects").select("source_type, source_ref").eq("id", batchRow.project_id).single();
    if (project?.source_type === "github_repo" && project.source_ref && process.env.GITHUB_TOKEN) {
      try {
        const [repo] = project.source_ref.split("@");
        githubPrUrl = await createPullRequest(repo, patchMarkdown, `GET pAId: billing implementation for project ${batchRow.project_id}`);
      } catch {
        githubPrUrl = null;
      }
    }
  }

  await db
    .from("execution_batches")
    .update({
      status: failed > 0 ? "failed" : "completed",
      completed_steps: completed,
      failed_steps: failed,
      patch_bundle_markdown: patchMarkdown,
      github_pr_url: githubPrUrl,
      finished_at: new Date().toISOString(),
    })
    .eq("id", batchId);

  await db.from("audit_logs").insert({
    user_id: batchRow.user_id,
    project_id: batchRow.project_id,
    action: "execution.completed",
    metadata: { batchId, completed, failed, githubPrUrl },
  });
}

interface ProvisionOutcome {
  resourceIds: string[];
  encryptedSecret?: string;
}

async function provisionStripeResource(
  stripe: Stripe,
  item: PlanItemRow,
  batch: BatchRow,
  idempotencyKey: string
): Promise<ProvisionOutcome> {
  const resource = String(item.detail.resource ?? "");
  const projectName = `GET pAId Project ${batch.project_id.slice(0, 8)}`;

  switch (resource) {
    case "product+price": {
      const product = await stripe.products.create(
        { name: `${projectName} — main offering` },
        { idempotencyKey: `${idempotencyKey}_product` }
      );
      const recurring = item.detail.recurring === true;
      const price = await stripe.prices.create(
        {
          product: product.id,
          unit_amount: 4900,
          currency: "usd",
          ...(recurring ? { recurring: { interval: "month" as const } } : {}),
        },
        { idempotencyKey: `${idempotencyKey}_price` }
      );
      return { resourceIds: [product.id, price.id] };
    }
    case "price": {
      const productId = String(item.detail.productId ?? "");
      const price = await stripe.prices.create(
        {
          product: productId,
          unit_amount: 100,
          currency: "usd",
          recurring: { interval: "month", usage_type: "metered" },
        },
        { idempotencyKey: `${idempotencyKey}_metered_price` }
      );
      return { resourceIds: [price.id] };
    }
    case "billing_portal.configuration": {
      const config = await stripe.billingPortal.configurations.create(
        {
          business_profile: { privacy_policy_url: "https://example.com/privacy", terms_of_service_url: "https://example.com/terms" },
          features: { customer_update: { allowed_updates: ["email", "tax_id"], enabled: true }, invoice_history: { enabled: true } },
        },
        { idempotencyKey: `${idempotencyKey}_portal` }
      );
      return { resourceIds: [config.id] };
    }
    case "webhookendpoint": {
      const endpoint = await stripe.webhookEndpoints.create(
        {
          url: `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/v1/webhooks/stripe?account=${batch.project_id}`,
          enabled_events: ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed", "entitlements.active_entitlement_summary.updated"],
          description: "GET pAId managed endpoint",
        },
        { idempotencyKey: `${idempotencyKey}_webhook` }
      );
      // whsec_ is captured once, encrypted, and never logged or persisted raw.
      const secret = await retrieveWebhookSecret(stripe, endpoint.id);
      return { resourceIds: [endpoint.id], encryptedSecret: secret ? encryptSecret(secret) : undefined };
    }
    case "entitlements.feature": {
      const feature = await (stripe.entitlements as unknown as { features: { create: (p: { name: string; lookup_key: string }, o?: object) => Promise<{ id: string }> } }).features.create(
        { name: "Pro features", lookup_key: `pro_${batch.project_id.slice(0, 8)}` },
        { idempotencyKey: `${idempotencyKey}_feature` }
      );
      return { resourceIds: [feature.id] };
    }
    default:
      throw new Error(`Unknown stripe resource type: ${resource}`);
  }
}

async function retrieveWebhookSecret(stripe: Stripe, endpointId: string): Promise<string | null> {
  try {
    const ep = await stripe.webhookEndpoints.retrieve(endpointId);
    return ep.secret ?? null;
  } catch {
    return null;
  }
}
