import ts from "typescript";
import type { CapabilityGap, CodeScanSignals, ScanFile, ScanFinding, ScanResult } from "@/lib/types";

// ---------------------------------------------------------------------------
// Deterministic scanner: TypeScript compiler AST for TS/JS + regex/manifest
// checks for Python and dependency manifests. No LLM involved.
// ---------------------------------------------------------------------------

const CODE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const PYTHON_EXTENSIONS = [".py"];
const SKIP_DIRS = ["node_modules/", ".git/", "dist/", "build/", ".next/", "coverage/"];

function isScannable(path: string): boolean {
  if (SKIP_DIRS.some((d) => path.includes(d))) return false;
  return [...CODE_EXTENSIONS, ...PYTHON_EXTENSIONS].some((ext) => path.endsWith(ext));
}

function ext(path: string): string {
  const i = path.lastIndexOf(".");
  return i === -1 ? "" : path.slice(i);
}

interface SignalContext {
  signals: CodeScanSignals;
  findings: ScanFinding[];
  stripeSdkVersion: string | null;
  stripeApiVersion: string | null;
  stripeFiles: string[];
  portalFiles: string[];
  entitlementFiles: string[];
  webhookFiles: string[];
}

function blankSignals(): CodeScanSignals {
  return {
    hasStripeSdk: false,
    hasWebhookSignatureCheck: false,
    hasWebhookDeduplication: false,
    hasIdempotencyKeys: false,
    hasCustomerPortalRoute: false,
    hasEntitlementsCheck: false,
    hasCheckoutSession: false,
    hasPaymentElement: false,
    hasSubscriptions: false,
  };
}

// ---- AST pass over TS/JS ----
function scanTsFile(path: string, source: string, ctx: SignalContext): void {
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  const visit = (node: ts.Node): void => {
    // import Stripe from 'stripe' / require('stripe')
    if (ts.isImportDeclaration(node) && node.moduleSpecifier.getText().includes("stripe")) {
      ctx.signals.hasStripeSdk = true;
      ctx.stripeFiles.push(path);
    }
    if (ts.isCallExpression(node) && node.expression.getText().includes("require") && node.arguments.some((a) => a.getText().includes("stripe"))) {
      ctx.signals.hasStripeSdk = true;
      ctx.stripeFiles.push(path);
    }

    // stripe.webhooks.constructEvent(...)
    if (ts.isPropertyAccessExpression(node)) {
      const text = node.getText();
      if (text.includes("constructEvent")) {
        if (ts.isCallExpression(node.parent)) {
          ctx.signals.hasWebhookSignatureCheck = true;
          ctx.webhookFiles.push(path);
        }
      }
      if (text.includes("billingPortal.sessions.create") || text.includes("billingPortal")) {
        ctx.signals.hasCustomerPortalRoute = true;
        ctx.portalFiles.push(path);
      }
      if (text.includes("checkout.sessions.create")) ctx.signals.hasCheckoutSession = true;
      if (text.includes("paymentIntents.create")) ctx.signals.hasPaymentElement = true;
      if (text.includes("subscriptions.create") || text.includes("subscriptions.update")) ctx.signals.hasSubscriptions = true;
      if (text.includes("activeEntitlements") || text.includes("entitlements")) {
        ctx.signals.hasEntitlementsCheck = true;
        ctx.entitlementFiles.push(path);
      }
      if (text.includes("idempotencyKey")) ctx.signals.hasIdempotencyKeys = true;
    }

    // new Stripe(key, { apiVersion: '...' })
    if (ts.isNewExpression(node) && node.expression.getText().endsWith("Stripe")) {
      ctx.signals.hasStripeSdk = true;
      if (!ctx.stripeFiles.includes(path)) ctx.stripeFiles.push(path);
      const options = node.arguments?.find((a) => ts.isObjectLiteralExpression(a));
      if (options && ts.isObjectLiteralExpression(options)) {
        for (const prop of options.properties) {
          if (ts.isPropertyAssignment(prop) && prop.name.getText() === "apiVersion") {
            ctx.stripeApiVersion = prop.initializer.getText().replace(/['"`]/g, "");
          }
        }
      }
    }

    // object literal keys: idempotencyKey, apiVersion
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
      if (node.name.text === "idempotencyKey") ctx.signals.hasIdempotencyKeys = true;
      if (node.name.text === "apiVersion") {
        const value = node.initializer.getText().replace(/['"`]/g, "");
        if (value.includes(".")) ctx.stripeApiVersion = value;
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  if (source.includes("stripe")) {
    const versionMatch = /['"]stripe['"]\s*:\s*['"]\^?(\d+[^'"]*)['"]/.exec(source);
    if (versionMatch) ctx.stripeSdkVersion = versionMatch[1];
  }
}

// ---- regex pass over Python ----
const PY_RULES: { rule: string; test: RegExp; signal?: keyof CodeScanSignals; severity: ScanFinding["severity"]; message: string }[] = [
  { rule: "py_stripe_import", test: /import\s+stripe|from\s+stripe\s+import/, signal: "hasStripeSdk", severity: "info", message: "Python Stripe SDK import detected" },
  { rule: "py_webhook_construct", test: /stripe\.Webhook\.construct_event/, signal: "hasWebhookSignatureCheck", severity: "info", message: "Webhook signature verification found" },
  { rule: "py_portal", test: /stripe\.billing_portal\.Session\.create/, signal: "hasCustomerPortalRoute", severity: "info", message: "Customer Portal session creation found" },
  { rule: "py_idempotency", test: /idempotency_key/, signal: "hasIdempotencyKeys", severity: "info", message: "Idempotency key usage found" },
  { rule: "py_checkout", test: /stripe\.checkout\.Session\.create/, signal: "hasCheckoutSession", severity: "info", message: "Checkout Session creation found" },
];

function scanPythonFile(path: string, source: string, ctx: SignalContext): void {
  for (const r of PY_RULES) {
    if (r.test.test(source)) {
      if (r.signal) ctx.signals[r.signal] = true;
      ctx.findings.push({ path, line: null, rule: r.rule, severity: r.severity, message: r.message });
    }
  }
}

// ---- manifest checks ----
function scanManifest(path: string, source: string, ctx: SignalContext): void {
  if (path.endsWith("package.json")) {
    try {
      const pkg = JSON.parse(source) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps["stripe"]) ctx.stripeSdkVersion = deps["stripe"];
      for (const [dep] of Object.entries(deps)) {
        if (dep === "stripe") ctx.signals.hasStripeSdk = true;
      }
    } catch {
      ctx.findings.push({ path, line: null, rule: "manifest_parse", severity: "warning", message: "package.json could not be parsed" });
    }
  }
  if (path.endsWith("requirements.txt") && /(^|\n)stripe[=<>~]/.test(source)) {
    ctx.signals.hasStripeSdk = true;
    const m = /stripe[=<>~]+\s*([\w.]+)/.exec(source);
    if (m) ctx.stripeSdkVersion = m[1];
  }
}

// ---- dedup heuristics (event id storage / processed set) ----
const DEDUP_PATTERNS = [
  /processed[_-]?events/i,
  /event\.id\b.*(?:insert|store|set|cache|redis|seen)/i,
  /(?:insert|store|set|cache|redis|seen).*event\.id/i,
  /stripe_webhook_events/i,
  /webhook.?dedup/i,
];

export function scanFiles(files: ScanFile[], detectedFrameworks: string[]): ScanResult {
  const ctx: SignalContext = {
    signals: blankSignals(),
    findings: [],
    stripeSdkVersion: null,
    stripeApiVersion: null,
    stripeFiles: [],
    portalFiles: [],
    entitlementFiles: [],
    webhookFiles: [],
  };
  const scannedPaths: string[] = [];

  for (const file of files) {
    if (!isScannable(file.path)) continue;
    scannedPaths.push(file.path);
    const e = ext(file.path);
    if (CODE_EXTENSIONS.includes(e)) scanTsFile(file.path, file.content, ctx);
    else if (PYTHON_EXTENSIONS.includes(e)) scanPythonFile(file.path, file.content, ctx);
    else scanManifest(file.path, file.content, ctx);
  }

  // Dedup check over all webhook-touching files
  const dedupCandidates = files.filter((f) => scannedPaths.includes(f.path));
  for (const f of dedupCandidates) {
    if (DEDUP_PATTERNS.some((p) => p.test(f.content))) {
      ctx.signals.hasWebhookDeduplication = true;
      break;
    }
  }

  // Findings from signals
  const pushFinding = (condition: boolean, rule: string, severity: ScanFinding["severity"], message: string, paths: string[]) => {
    if (condition) ctx.findings.push({ path: paths[0] ?? "(none)", line: null, rule, severity, message });
  };

  pushFinding(ctx.signals.hasStripeSdk, "stripe_sdk_detected", "info", "Stripe SDK usage detected", ctx.stripeFiles);
  pushFinding(!ctx.signals.hasWebhookSignatureCheck && ctx.signals.hasStripeSdk, "missing_webhook_signature", "critical", "No stripe.webhooks.constructEvent signature verification found", ctx.webhookFiles);
  pushFinding(!ctx.signals.hasWebhookDeduplication, "missing_webhook_dedup", "critical", "No webhook event deduplication detected; events may be processed twice", []);
  pushFinding(!ctx.signals.hasIdempotencyKeys && ctx.signals.hasStripeSdk, "missing_idempotency_keys", "warning", "No idempotencyKey usage found in Stripe create calls", ctx.stripeFiles);
  pushFinding(!ctx.signals.hasCustomerPortalRoute && ctx.signals.hasStripeSdk, "missing_customer_portal", "warning", "No Billing Portal session route found", ctx.portalFiles);
  pushFinding(!ctx.signals.hasEntitlementsCheck && ctx.signals.hasStripeSdk, "missing_entitlements", "warning", "No active entitlements check found", ctx.entitlementFiles);

  return {
    fileCount: scannedPaths.length,
    scannedPaths,
    stripeSdkVersion: ctx.stripeSdkVersion,
    stripeApiVersion: ctx.stripeApiVersion,
    signals: ctx.signals,
    gaps: deriveGaps(ctx.signals),
    findings: ctx.findings,
    detectedFrameworks,
  };
}

export function deriveGaps(signals: CodeScanSignals): CapabilityGap[] {
  const gaps: CapabilityGap[] = [];
  const add = (
    id: string,
    capability: string,
    priority: CapabilityGap["priority"],
    title: string,
    description: string,
    suggestedFix: string
  ) => {
    if (signals[capability as keyof CodeScanSignals] === false) {
      gaps.push({ id, capability, priority, title, description, suggestedFix, evidencePaths: [] });
    }
  };

  if (signals.hasStripeSdk) {
    if (!signals.hasWebhookSignatureCheck) {
      gaps.push({
        id: "gap_webhook_signature",
        capability: "hasWebhookSignatureCheck",
        priority: "critical",
        title: "Verify webhook signatures",
        description: "Stripe webhooks are not verifying signatures with constructEvent; unsigned payloads can trigger state changes.",
        suggestedFix: "Read stripe-signature header and call stripe.webhooks.constructEvent(payload, sig, whsec_...) in every webhook route.",
        evidencePaths: [],
      });
    }
    if (!signals.hasWebhookDeduplication) {
      gaps.push({
        id: "gap_webhook_dedup",
        capability: "hasWebhookDeduplication",
        priority: "critical",
        title: "Deduplicate webhook events",
        description: "Stripe retries deliveries; without dedup, customers can be double-provisioned.",
        suggestedFix: "Persist event IDs (e.g. stripe_webhook_events table) and short-circuit already-processed events.",
        evidencePaths: [],
      });
    }
    if (!signals.hasIdempotencyKeys) {
      gaps.push({
        id: "gap_idempotency",
        capability: "hasIdempotencyKeys",
        priority: "high",
        title: "Send idempotency keys on create calls",
        description: "Create calls without idempotency keys can produce duplicate products, prices, or charges on retries.",
        suggestedFix: "Pass a deterministic idempotencyKey option to every products.create / prices.create / subscriptions.create call.",
        evidencePaths: [],
      });
    }
    if (!signals.hasCustomerPortalRoute) {
      gaps.push({
        id: "gap_customer_portal",
        capability: "hasCustomerPortalRoute",
        priority: "medium",
        title: "Expose Customer Portal",
        description: "No billing portal session route found; customers cannot self-serve subscriptions.",
        suggestedFix: "Add a route creating stripe.billingPortal.sessions.create({ customer, return_url }).",
        evidencePaths: [],
      });
    }
    if (!signals.hasEntitlementsCheck) {
      gaps.push({
        id: "gap_entitlements",
        capability: "hasEntitlementsCheck",
        priority: "medium",
        title: "Gate features with Entitlements",
        description: "No active entitlements lookup found; paid features are not enforced from Stripe state.",
        suggestedFix: "Check the customer's active entitlements before serving gated features, reconciled via entitlements.activeEntitlements.list.",
        evidencePaths: [],
      });
    }
  } else {
    gaps.push({
      id: "gap_stripe_sdk",
      capability: "hasStripeSdk",
      priority: "high",
      title: "Install and initialize Stripe SDK",
      description: "No Stripe SDK usage detected in the scanned sources.",
      suggestedFix: "Add the stripe package and initialize with the account's secret key in a shared server module.",
      evidencePaths: [],
    });
  }
  return gaps;
}

export function detectFrameworks(files: ScanFile[]): string[] {
  const paths = files.map((f) => f.path.toLowerCase());
  const frameworks = new Set<string>();
  if (paths.some((p) => p.endsWith("package.json"))) {
    frameworks.add("node");
    if (paths.some((p) => p.includes("next.config"))) frameworks.add("next.js");
    if (paths.some((p) => p.includes("app/") || p.includes("pages/"))) frameworks.add("react/next");
  }
  if (paths.some((p) => p === "requirements.txt" || p === "pyproject.toml")) frameworks.add("python");
  if (paths.some((p) => p === "dockerfile")) frameworks.add("docker");
  if (paths.some((p) => p.endsWith("go.mod"))) frameworks.add("go");
  if (paths.some((p) => p.startsWith("src/") && p.endsWith(".py"))) frameworks.add("python");
  return [...frameworks];
}

/** Fetch source files from a public GitHub repo (or with GITHUB_TOKEN) for scanning. */
export async function fetchGithubRepoFiles(
  repo: string,
  branch: string | undefined
): Promise<{ files: ScanFile[]; branch: string }> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const ref = branch ?? (await fetchDefaultBranch(repo, headers));
  const treeRes = await fetch(`https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`, { headers });
  if (!treeRes.ok) throw new Error(`GitHub tree fetch failed (${treeRes.status}) for ${repo}`);
  const tree = (await treeRes.json()) as { tree: { path: string; type: string; size?: number }[] };

  const candidates = tree.tree
    .filter((n) => n.type === "blob" && isScannable(n.path) && (n.size ?? 0) < 400_000)
    .slice(0, 400);

  const files: ScanFile[] = [];
  const CHUNK = 12;
  for (let i = 0; i < candidates.length; i += CHUNK) {
    const batch = candidates.slice(i, i + CHUNK);
    const results = await Promise.all(
      batch.map(async (n) => {
        const res = await fetch(`https://raw.githubusercontent.com/${repo}/${ref}/${n.path}`, { headers });
        if (!res.ok) return null;
        return { path: n.path, content: await res.text() } satisfies ScanFile;
      })
    );
    for (const r of results) if (r) files.push(r);
  }
  return { files, branch: ref };
}

async function fetchDefaultBranch(repo: string, headers: Record<string, string>): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${repo}`, { headers });
  if (!res.ok) throw new Error(`GitHub repo fetch failed (${res.status}) for ${repo}`);
  const meta = (await res.json()) as { default_branch: string };
  return meta.default_branch;
}
