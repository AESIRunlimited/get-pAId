/**
 * Patch bundle generation and GitHub PR creation for code_change steps.
 * The bundle is markdown: fenced diffs per action item, ready to download
 * or attach to a PR body.
 */
export function generatePatchBundle(
  projectId: string,
  contributions: { title: string; detail: Record<string, unknown>; kind: string }[]
): string {
  const parts: string[] = [
    `# GET pAId Patch Bundle — project ${projectId}`,
    "",
    "Generated deterministic code changes for the approved plan items below.",
    "",
  ];
  contributions.forEach((c, i) => {
    const target = String(c.detail.file ?? c.detail.api ?? c.detail.table ?? "server/billing");
    parts.push(`## ${i + 1}. ${c.title}`, "", "```diff", ...diffFor(c), "```", "");
  });
  return parts.join("\n");
}

function diffFor(c: { title: string; detail: Record<string, unknown> }): string[] {
  const api = String(c.detail.api ?? "");
  if (api.includes("constructEvent")) {
    return [
      "+ const signature = request.headers.get('stripe-signature');",
      "+ if (!signature) return new Response('Missing stripe-signature header', { status: 400 });",
      "+ const event = stripe.webhooks.constructEvent(await request.text(), signature, webhookSecret);",
      "+ const { error: seenError } = await db.from('stripe_webhook_events').insert({ id: event.id, type: event.type, payload: event });",
      "+ if (seenError?.code === '23505') return new Response('Duplicate event', { status: 200 });",
    ];
  }
  if (api.includes("billingPortal")) {
    return [
      "+ const session = await stripe.billingPortal.sessions.create({",
      "+   customer,",
      "+   return_url: `${process.env.APP_URL}/settings/billing`,",
      "+ });",
      "+ return Response.redirect(session.url, 303);",
    ];
  }
  if (api.includes("idempotencyKey") || c.title.includes("idempotency")) {
    return [
      "+ const idempotencyKey = `getpaid_${sha256(userId + ':' + resourceKey).slice(0, 32)}`;",
      "- await stripe.products.create({ name });",
      "+ await stripe.products.create({ name }, { idempotencyKey });",
    ];
  }
  if (api.includes("activeEntitlements")) {
    return [
      "+ const entitlements = await stripe.entitlements.activeEntitlements.list({ customer });",
      "+ const hasPro = entitlements.data.some((e) => e.lookup_key === 'pro');",
      "+ if (!hasPro) return new Response('Upgrade required', { status: 402 });",
    ];
  }
  if (c.title.includes("Stripe SDK")) {
    return [
      "+ import Stripe from 'stripe';",
      "+ export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {",
      "+   apiVersion: '2024-06-20',",
      "+ });",
    ];
  }
  return ["+ // Implement: " + c.title];
}

/** Create a GitHub PR with the patch bundle as body. Requires GITHUB_TOKEN with repo scope. */
export async function createPullRequest(repo: string, patchMarkdown: string, title: string): Promise<string> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN not configured");
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const branch = `getpaid/auto-plan-${Date.now()}`;

  const repoMeta = await fetch(`https://api.github.com/repos/${repo}`, { headers });
  if (!repoMeta.ok) throw new Error(`GitHub repo fetch failed: ${repoMeta.status}`);
  const { default_branch, owner, name } = (await repoMeta.json()) as {
    default_branch: string;
    owner: { login: string };
    name: string;
  };

  const baseRef = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/${default_branch}`, { headers });
  if (!baseRef.ok) throw new Error("Failed to read base branch");
  const baseSha = ((await baseRef.json()) as { object: { sha: string } }).object.sha;

  const content = Buffer.from(patchMarkdown, "utf8").toString("base64");
  const blob = await fetch(`https://api.github.com/repos/${repo}/git/blobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ content, encoding: "base64" }),
  });
  if (!blob.ok) throw new Error("Failed to create blob");
  const blobSha = ((await blob.json()) as { sha: string }).sha;

  const tree = await fetch(`https://api.github.com/repos/${repo}/git/trees`, {
    method: "POST",
    headers,
    body: JSON.stringify({ base_tree: baseSha, tree: [{ path: `getpaid/patch-${Date.now()}.md`, mode: "100644", type: "blob", sha: blobSha }] }),
  });
  if (!tree.ok) throw new Error("Failed to create tree");
  const treeSha = ((await tree.json()) as { sha: string }).sha;

  const commit = await fetch(`https://api.github.com/repos/${repo}/git/commits`, {
    method: "POST",
    headers,
    body: JSON.stringify({ message: title, tree: treeSha, parents: [baseSha] }),
  });
  if (!commit.ok) throw new Error("Failed to create commit");
  const commitSha = ((await commit.json()) as { sha: string }).sha;

  const ref = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commitSha }),
  });
  if (!ref.ok) throw new Error("Failed to create branch");

  const pr = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
    method: "POST",
    headers,
    body: JSON.stringify({ title, head: branch, base: default_branch, body: patchMarkdown }),
  });
  if (!pr.ok) throw new Error("Failed to open PR");
  const prJson = (await pr.json()) as { html_url: string };
  return prJson.html_url;
}
