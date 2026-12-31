/**
 * Thin, zero-dependency client for the Julie Security Network public API.
 *
 * Safety rules baked in:
 * - No private keys, ever. This plugin never holds, asks for, or sends a
 *   wallet private key or seed phrase.
 * - No autopay. On HTTP 402 (free tier used up) it fails closed and reports
 *   the $0.01 x402 price instead of paying.
 * - Fail closed. Any network error, timeout, or unexpected response is
 *   reported as "not verified — do not trade", never as safe.
 */

export const DEFAULT_BASE_URL = "https://juliesecuritynetwork.com";
export const DEFAULT_TIMEOUT_MS = 10_000;

/** Accurate pricing copy, used in every user-facing message. */
export const PRICING_COPY =
  "10 free single checks per UTC day per caller (bot/web/MCP), then $0.01 per check via x402. " +
  "The downloaded Julie app has a separate 1 free scan total.";

export interface JulieConfig {
  baseUrl: string;
  timeoutMs: number;
  /** Optional X-Session-Key from a paid Julie pass. Not a wallet key. */
  sessionKey?: string;
  fetchFn: typeof fetch;
}

export type Verdict = "PROCEED" | "WARN" | "BLOCK" | "UNKNOWN";

export interface AuditResult {
  ok: boolean;
  /** Only true when Julie returned verdict PROCEED. Everything else is false. */
  safeToSwap: boolean;
  verdict: Verdict;
  score?: number;
  quarantined?: boolean;
  contract: string;
  chain: string;
  evidence: string[];
  paymentRequired: boolean;
  /** Raw JSON from Julie, passed through for agent chaining. */
  raw?: unknown;
  error?: string;
}

export interface QuarantineResult {
  ok: boolean;
  total?: number;
  raw?: unknown;
  error?: string;
}

type RuntimeLike = {
  getSetting?: (key: string) => string | number | boolean | null | undefined;
} | null | undefined;

function setting(runtime: RuntimeLike, key: string): string | undefined {
  try {
    const fromRuntime = runtime?.getSetting?.(key);
    if (typeof fromRuntime === "string" && fromRuntime.trim()) return fromRuntime.trim();
  } catch {
    // A runtime without settings must not break the gate.
  }
  const fromEnv = typeof process !== "undefined" ? process.env?.[key] : undefined;
  return fromEnv?.trim() ? fromEnv.trim() : undefined;
}

/** Resolve config from elizaOS runtime settings, then environment. No secrets required. */
export function resolveConfig(
  runtime?: RuntimeLike,
  overrides: Partial<JulieConfig> = {},
): JulieConfig {
  const timeoutRaw = Number(setting(runtime, "JULIE_API_TIMEOUT_MS"));
  return {
    baseUrl: (overrides.baseUrl ?? setting(runtime, "JULIE_API_BASE_URL") ?? DEFAULT_BASE_URL)
      .replace(/\/+$/, ""),
    timeoutMs:
      overrides.timeoutMs ??
      (Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : DEFAULT_TIMEOUT_MS),
    sessionKey: overrides.sessionKey ?? setting(runtime, "JULIE_SESSION_KEY"),
    fetchFn: overrides.fetchFn ?? globalThis.fetch,
  };
}

const EVM_ADDRESS = /0x[0-9a-fA-F]{40}\b/;
// Solana mints are base58, 32-44 chars. Only trusted when the message
// mentions Solana, to avoid matching random words/hashes.
const SOLANA_ADDRESS = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;

const CHAIN_ALIASES: Record<string, string> = {
  eth: "ethereum",
  ethereum: "ethereum",
  arb: "arbitrum",
  arbitrum: "arbitrum",
  op: "optimism",
  optimism: "optimism",
  avax: "avalanche",
  avalanche: "avalanche",
  sol: "solana",
  solana: "solana",
  bnb: "bsc",
  bsc: "bsc",
  base: "base",
  polygon: "polygon",
  matic: "polygon",
  zora: "zora",
  blast: "blast",
  linea: "linea",
  scroll: "scroll",
  mantle: "mantle",
  sei: "sei",
  sonic: "sonic",
  monad: "monad",
  unichain: "unichain",
  berachain: "berachain",
  zksync: "zksync",
  celo: "celo",
  gnosis: "gnosis",
  fantom: "fantom",
  cronos: "cronos",
};

/** Pull a contract address out of free text (EVM always; Solana if mentioned). */
export function extractContract(text: string): string | undefined {
  const evm = text.match(EVM_ADDRESS);
  if (evm) return evm[0];
  if (/\bsolana\b|\bsol\b/i.test(text)) {
    const sol = text.match(SOLANA_ADDRESS);
    if (sol) return sol[0];
  }
  return undefined;
}

/** Pull a chain name out of free text. Defaults to "base" (Julie's default). */
export function extractChain(text: string): string {
  const lower = ` ${text.toLowerCase()} `;
  // Longest alias first so "solana" wins over "sol", "ethereum" over "eth".
  for (const alias of Object.keys(CHAIN_ALIASES).sort((a, b) => b.length - a.length)) {
    if (new RegExp(`[^a-z]${alias}[^a-z]`).test(lower)) return CHAIN_ALIASES[alias];
  }
  return "base";
}

export function normalizeChain(chain: unknown, fallbackText = ""): string {
  if (typeof chain === "string" && chain.trim()) {
    const clean = chain.trim().toLowerCase();
    return CHAIN_ALIASES[clean] ?? clean.replace(/[^a-z0-9-]/g, "");
  }
  return extractChain(fallbackText);
}

function toEvidence(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean).slice(0, 10);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

async function fetchJson(
  config: JulieConfig,
  path: string,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    // Optional paid-pass session key. Sent only to the Julie API, never logged.
    if (config.sessionKey) headers["x-session-key"] = config.sessionKey;
    const res = await config.fetchFn(`${config.baseUrl}${path}`, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    let body: unknown = undefined;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Audit one contract: GET /api/audit?contract=&chain=
 * 10 free single checks per UTC day per caller, then HTTP 402 ($0.01 x402).
 */
export async function auditContract(
  config: JulieConfig,
  contract: string,
  chain: string,
): Promise<AuditResult> {
  const base: AuditResult = {
    ok: false,
    safeToSwap: false,
    verdict: "UNKNOWN",
    contract,
    chain,
    evidence: [],
    paymentRequired: false,
  };
  let status: number;
  let body: unknown;
  try {
    ({ status, body } = await fetchJson(
      config,
      `/api/audit?contract=${encodeURIComponent(contract)}&chain=${encodeURIComponent(chain)}`,
    ));
  } catch (err) {
    return {
      ...base,
      error: `Julie API unreachable (${err instanceof Error ? err.message : "network error"}). Not verified — do not trade.`,
    };
  }

  if (status === 402) {
    return {
      ...base,
      paymentRequired: true,
      raw: body,
      error:
        `Payment required: the free tier is used up (${PRICING_COPY}) ` +
        "This plugin does not autopay and never holds a private key, so no check was run. " +
        "Treat the token as not verified — do not trade — until a paid check is made " +
        "(x402 $0.01, or set JULIE_SESSION_KEY from a paid Julie pass).",
    };
  }
  if (status < 200 || status >= 300 || !body || typeof body !== "object") {
    return {
      ...base,
      raw: body,
      error: `Julie API returned HTTP ${status}. Not verified — do not trade.`,
    };
  }

  const data = body as Record<string, unknown>;
  const verdictRaw = String(data.verdict ?? "").toUpperCase();
  const verdict: Verdict =
    verdictRaw === "PROCEED" || verdictRaw === "WARN" || verdictRaw === "BLOCK"
      ? verdictRaw
      : "UNKNOWN";
  const score = typeof data.score === "number" ? data.score : undefined;
  const quarantined =
    typeof data.quarantined === "boolean" ? data.quarantined : undefined;

  return {
    ok: true,
    // Fail closed: only an explicit PROCEED is safe. WARN (uncertified),
    // BLOCK, quarantined, and anything unrecognised all mean do not swap.
    safeToSwap: verdict === "PROCEED" && quarantined !== true,
    verdict,
    score,
    quarantined,
    contract,
    chain: typeof data.chain === "string" ? data.chain : chain,
    evidence: toEvidence(data.evidence ?? data.reasons ?? data.flags),
    paymentRequired: false,
    raw: body,
  };
}

/** Live quarantine total: GET /api/quarantine/count (free). */
export async function quarantineStatus(config: JulieConfig): Promise<QuarantineResult> {
  try {
    const { status, body } = await fetchJson(config, "/api/quarantine/count");
    if (status < 200 || status >= 300 || !body || typeof body !== "object") {
      return { ok: false, raw: body, error: `Julie API returned HTTP ${status}.` };
    }
    const data = body as Record<string, unknown>;
    const candidates = [data.total, data.count, data.quarantined, data.quarantine_count, data.total_quarantined];
    const total = candidates.find((v) => typeof v === "number") as number | undefined;
    return { ok: true, total, raw: body };
  } catch (err) {
    return {
      ok: false,
      error: `Julie API unreachable (${err instanceof Error ? err.message : "network error"}).`,
    };
  }
}

/** One plain-English summary line an agent can relay or gate on. */
export function formatAudit(result: AuditResult, focus: "audit" | "honeypot" = "audit"): string {
  if (!result.ok) return result.error ?? "Julie check failed. Not verified — do not trade.";
  const score = result.score !== undefined ? `, score ${result.score}/100` : "";
  const quarantine = result.quarantined ? ", quarantined by Julie" : "";
  const evidence = result.evidence.length ? ` Evidence: ${result.evidence.join("; ")}.` : "";
  const label = focus === "honeypot" ? "Julie honeypot check" : "Julie audit";
  if (result.safeToSwap) {
    return `${label}: PROCEED${score} for ${result.contract} on ${result.chain}. No quarantine flag.${evidence} Source: juliesecuritynetwork.com`;
  }
  const why =
    result.verdict === "BLOCK"
      ? "BLOCK — do not trade this token."
      : result.verdict === "WARN"
        ? "WARN — uncertified/unknown, skip by default. Do not trade without further verification."
        : "No clear PROCEED verdict — treat as not verified and do not trade.";
  return `${label}: ${result.verdict}${score}${quarantine} for ${result.contract} on ${result.chain}. ${why}${evidence} Source: juliesecuritynetwork.com`;
}
