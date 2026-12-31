import type { IAgentRuntime, Memory, Provider, State } from "@elizaos/core";
import { PRICING_COPY } from "../client.ts";

/**
 * Static context provider. Deliberately makes no network call: providers run
 * during state composition, and a live fetch here would burn the caller's
 * free checks and slow every reply. Use QUARANTINE_STATUS for the live count.
 */
export const julieSecurityProvider: Provider = {
  name: "JULIE_SECURITY_CONTEXT",
  description:
    "Julie Security Network pre-swap gate rules: audit before trading, BLOCK/WARN means do not trade, pricing.",
  dynamic: false,
  get: async (_runtime: IAgentRuntime, _message: Memory, _state?: State) => ({
    text: [
      "Julie Security Network (juliesecuritynetwork.com) is available as a pre-swap honeypot/quarantine gate.",
      "Before buying or swapping any unknown token, run AUDIT_CONTRACT or CHECK_HONEYPOT with its contract address and chain.",
      "Gate rule: only verdict PROCEED may proceed. BLOCK = do not trade. WARN = uncertified, skip by default. A failed or unpaid check is not verified — do not trade.",
      `Pricing: ${PRICING_COPY} This plugin never autopays and never holds a private key.`,
      "Coverage: 35 EVM chains + Solana, 23 quarantine feeds. QUARANTINE_STATUS returns the live quarantine total.",
    ].join(" "),
    values: {
      julieGateRule: "only PROCEED may proceed; BLOCK/WARN/unverified = do not trade",
      juliePricing: PRICING_COPY,
    },
    data: { source: "https://juliesecuritynetwork.com" },
  }),
};
