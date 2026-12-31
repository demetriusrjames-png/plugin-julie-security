import type { Plugin } from "@elizaos/core";
import {
  auditContractAction,
  checkHoneypotAction,
  quarantineStatusAction,
} from "./actions/index.ts";
import { julieSecurityProvider } from "./providers/index.ts";

export const julieSecurityPlugin: Plugin = {
  name: "plugin-julie-security",
  description:
    "Julie Security Network pre-swap honeypot/quarantine gate for elizaOS agents: audit a token contract " +
    "(PROCEED/WARN/BLOCK) before trading, check honeypots, and read the live quarantine total. " +
    "10 free single checks per UTC day per caller, then $0.01 via x402. No autopay, no private keys, fails closed. " +
    "juliesecuritynetwork.com",
  actions: [auditContractAction, checkHoneypotAction, quarantineStatusAction],
  providers: [julieSecurityProvider],
  evaluators: [],
  services: [],
};

export default julieSecurityPlugin;

export {
  auditContractAction,
  checkHoneypotAction,
  quarantineStatusAction,
} from "./actions/index.ts";
export { julieSecurityProvider } from "./providers/index.ts";
export {
  auditContract,
  quarantineStatus,
  resolveConfig,
  extractContract,
  extractChain,
  formatAudit,
  PRICING_COPY,
  DEFAULT_BASE_URL,
} from "./client.ts";
export type { AuditResult, QuarantineResult, JulieConfig, Verdict } from "./client.ts";
