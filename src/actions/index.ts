import type {
  Action,
  ActionResult,
  HandlerCallback,
  IAgentRuntime,
  Memory,
  State,
} from "@elizaos/core";
import {
  auditContract,
  extractChain,
  extractContract,
  formatAudit,
  normalizeChain,
  quarantineStatus,
  resolveConfig,
} from "../client.ts";

type Options = Record<string, unknown> | undefined;

function textOf(message: Memory): string {
  return typeof message?.content?.text === "string" ? message.content.text : "";
}

/** Contract/chain may come from action-chaining options or from the message text. */
function targetFrom(message: Memory, options: Options): { contract?: string; chain: string } {
  const text = textOf(message);
  const fromOptions =
    (typeof options?.contract === "string" && options.contract) ||
    (typeof options?.address === "string" && options.address) ||
    (typeof options?.token === "string" && options.token) ||
    undefined;
  return {
    contract: fromOptions ?? extractContract(text),
    chain: normalizeChain(options?.chain, text),
  };
}

async function runAudit(
  runtime: IAgentRuntime,
  message: Memory,
  options: Options,
  callback: HandlerCallback | undefined,
  focus: "audit" | "honeypot",
): Promise<ActionResult> {
  const { contract, chain } = targetFrom(message, options);
  if (!contract) {
    const text =
      "I need a contract address to run a Julie check (0x… for EVM, or a Solana mint with the word Solana). " +
      "Nothing was checked, so treat any token here as not verified — do not trade.";
    await callback?.({ text, actions: [focus === "honeypot" ? "CHECK_HONEYPOT" : "AUDIT_CONTRACT"] });
    return { success: false, text, data: { safeToSwap: false, error: "missing_contract" } };
  }

  const result = await auditContract(resolveConfig(runtime), contract, chain);
  const text = formatAudit(result, focus);
  await callback?.({
    text,
    actions: [focus === "honeypot" ? "CHECK_HONEYPOT" : "AUDIT_CONTRACT"],
  });
  return {
    // success = the check itself completed. Gate swaps on data.safeToSwap,
    // never on success alone: a completed BLOCK check is still a block.
    success: result.ok,
    text,
    data: {
      safeToSwap: result.safeToSwap,
      verdict: result.verdict,
      score: result.score,
      quarantined: result.quarantined,
      contract: result.contract,
      chain: result.chain,
      evidence: result.evidence,
      paymentRequired: result.paymentRequired,
      priceUsd: result.paymentRequired ? 0.01 : undefined,
      raw: result.raw,
    },
    error: result.ok ? undefined : result.error,
  };
}

const auditExamples = [
  [
    {
      name: "{{name1}}",
      content: { text: "Audit 0x0000000000000000000000000000000000000001 on base before I buy" },
    },
    {
      name: "{{name2}}",
      content: {
        text: "Julie audit: WARN, score 35/100 — uncertified, skip by default. Do not trade without further verification.",
        actions: ["AUDIT_CONTRACT"],
      },
    },
  ],
  [
    {
      name: "{{name1}}",
      content: { text: "Is this token safe to swap: 0x0000000000000000000000000000000000000002 on arbitrum?" },
    },
    {
      name: "{{name2}}",
      content: {
        text: "Julie audit: BLOCK — do not trade this token.",
        actions: ["AUDIT_CONTRACT"],
      },
    },
  ],
];

export const auditContractAction: Action = {
  name: "AUDIT_CONTRACT",
  similes: ["JULIE_AUDIT", "CHECK_CONTRACT", "TOKEN_RISK_CHECK", "PRE_SWAP_CHECK", "IS_TOKEN_SAFE"],
  description:
    "Risk-audit one token contract with Julie Security Network (juliesecuritynetwork.com) before any swap: " +
    "score 0-100, verdict PROCEED/WARN/BLOCK, quarantined flag, evidence. Gate every swap on the result: " +
    "BLOCK = do not trade, WARN = uncertified, skip by default, only PROCEED may proceed. " +
    "10 free single checks per UTC day per caller, then $0.01 via x402 (this plugin never autopays and never holds a private key; on 402 it fails closed). " +
    "Covers 35 EVM chains + Solana. Needs a contract address in the message and optionally a chain name (default base).",
  validate: async (_runtime: IAgentRuntime, message: Memory) =>
    Boolean(extractContract(textOf(message))),
  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state?: State,
    options?: Options,
    callback?: HandlerCallback,
  ) => runAudit(runtime, message, options, callback, "audit"),
  examples: auditExamples,
};

export const checkHoneypotAction: Action = {
  name: "CHECK_HONEYPOT",
  similes: ["HONEYPOT_CHECK", "JULIE_HONEYPOT", "IS_HONEYPOT", "RUG_CHECK", "SCAM_TOKEN_CHECK"],
  description:
    "Honeypot / scam-token check for one token via Julie Security Network (juliesecuritynetwork.com): " +
    "quarantine-registry verdict (PROCEED/WARN/BLOCK), score, quarantined flag and evidence. " +
    "Use before buying an unknown token. BLOCK or quarantined = do not trade; WARN = uncertified, skip by default. " +
    "10 free single checks per UTC day per caller, then $0.01 via x402 (no autopay, no private keys; fails closed on 402 or any error). " +
    "Needs a contract address in the message and optionally a chain name (default base).",
  validate: async (_runtime: IAgentRuntime, message: Memory) => {
    const text = textOf(message);
    return Boolean(extractContract(text)) && /honeypot|rug|scam|safe|buy|swap|trade/i.test(text);
  },
  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state?: State,
    options?: Options,
    callback?: HandlerCallback,
  ) => runAudit(runtime, message, options, callback, "honeypot"),
  examples: [
    [
      {
        name: "{{name1}}",
        content: { text: "Honeypot check 0x0000000000000000000000000000000000000003 on bsc" },
      },
      {
        name: "{{name2}}",
        content: {
          text: "Julie honeypot check: BLOCK, quarantined by Julie — do not trade this token.",
          actions: ["CHECK_HONEYPOT"],
        },
      },
    ],
  ],
};

export const quarantineStatusAction: Action = {
  name: "QUARANTINE_STATUS",
  similes: ["JULIE_QUARANTINE", "QUARANTINE_COUNT", "JULIE_STATUS"],
  description:
    "Get the live Julie Security Network quarantine total (tokens quarantined as honeypots/scams/uncertified) " +
    "from juliesecuritynetwork.com. Free endpoint. Use to report Julie's current coverage before trusting a new token.",
  validate: async (_runtime: IAgentRuntime, message: Memory) =>
    /quarantine|julie/i.test(textOf(message)),
  handler: async (
    runtime: IAgentRuntime,
    _message: Memory,
    _state?: State,
    _options?: Options,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    const result = await quarantineStatus(resolveConfig(runtime));
    const text = result.ok
      ? `Julie Security Network quarantine: ${
          result.total !== undefined ? result.total.toLocaleString("en-US") : "count unavailable in response"
        } tokens currently quarantined (35 EVM chains + Solana, 23 quarantine feeds). Source: juliesecuritynetwork.com`
      : `Could not fetch Julie quarantine status. ${result.error ?? ""}`.trim();
    await callback?.({ text, actions: ["QUARANTINE_STATUS"] });
    return {
      success: result.ok,
      text,
      data: { total: result.total, raw: result.raw },
      error: result.ok ? undefined : result.error,
    };
  },
  examples: [
    [
      { name: "{{name1}}", content: { text: "How many tokens has Julie quarantined?" } },
      {
        name: "{{name2}}",
        content: {
          text: "Julie Security Network quarantine: tokens currently quarantined across 35 EVM chains + Solana.",
          actions: ["QUARANTINE_STATUS"],
        },
      },
    ],
  ],
};

export { extractChain };
