# plugin-julie-security

Pre-swap honeypot / quarantine gate for [elizaOS](https://docs.elizaos.ai) agents, powered by [Julie Security Network](https://juliesecuritynetwork.com).

Your agent checks a token contract **before** it trades: score 0–100, verdict **PROCEED / WARN / BLOCK**, quarantined flag, and evidence. Coverage: 35 EVM chains + Solana, 23 quarantine feeds.

> **Disclosure:** This plugin is published by Julie Security Network (founder Demetrius James), the operator of the API it calls. It is not an independent third-party integration.

## Actions

| Action | What it does |
| --- | --- |
| `AUDIT_CONTRACT` | Risk-audit one contract before a swap. Needs a contract address in the message, chain name optional (default `base`). |
| `CHECK_HONEYPOT` | Honeypot / scam-token focused check for one token (same Julie audit endpoint, honeypot framing). |
| `QUARANTINE_STATUS` | Live total of tokens Julie currently has quarantined. Free endpoint. |

Plus a static provider, `JULIE_SECURITY_CONTEXT`, that teaches the agent the gate rule. It makes **no network call**, so it never burns free checks during state composition.

## Gate rule (fail closed)

- Only verdict **PROCEED** may proceed (`data.safeToSwap === true`).
- **BLOCK** = do not trade. **WARN** = uncertified/unknown, skip by default.
- Any error, timeout, unexpected response, or unpaid check = **not verified — do not trade**.
- `success` on the action result only means the check completed. Always gate swaps on `data.safeToSwap`, never on `success` alone: a completed BLOCK check is still a block.

## Pricing — no autopay, no private keys

- **10 free single checks per UTC day per caller** (bot/web/MCP, shared quota), then **$0.01 per check via x402**.
- The downloaded Julie app has a separate 1 free scan total.
- This plugin **never holds, asks for, or sends a wallet private key or seed phrase**, and it **never autopays**. When the free tier is used up, Julie returns HTTP 402 and the plugin reports the $0.01 price and fails closed instead of paying.
- Optional: if you bought a Julie pass, set `JULIE_SESSION_KEY` (an `X-Session-Key`, not a wallet key) and checks beyond the free tier use it. It is sent only to the Julie API and never logged.

No API key or account is required for the free tier.

## Install

```bash
bun add plugin-julie-security
# or, once listed in the registry:
elizaos plugins add plugin-julie-security
```

Register it in your character/agent config:

```ts
import { julieSecurityPlugin } from "plugin-julie-security";

export const character = {
  // ... your character configuration
  plugins: [julieSecurityPlugin],
};
```

## Configuration

All optional. Set via elizaOS runtime settings or environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `JULIE_API_BASE_URL` | `https://juliesecuritynetwork.com` | Julie API base URL |
| `JULIE_SESSION_KEY` | — | Optional paid-pass session key (sensitive; not a wallet key) |
| `JULIE_API_TIMEOUT_MS` | `10000` | Request timeout; on timeout the check fails closed |

## Examples

- “Audit `0x…` on base before I buy”
- “Honeypot check `0x…` on bsc”
- “Is this token safe to swap: `0x…` on arbitrum?”
- “How many tokens has Julie quarantined?”

Solana: include the word “Solana” with the mint address, e.g. “Check this Solana mint: `…`”.

Programmatic use (no elizaOS runtime needed):

```ts
import { auditContract, resolveConfig } from "plugin-julie-security";

const result = await auditContract(resolveConfig(), "0x…", "base");
if (!result.safeToSwap) {
  // BLOCK, WARN, quarantined, unpaid (402), or unverified — do not trade.
  console.log(result.verdict, result.error ?? result.evidence);
}
```

## API used

- `GET https://juliesecuritynetwork.com/api/audit?contract={address}&chain={chain}` — 10 free/day per caller, then $0.01 x402
- `GET https://juliesecuritynetwork.com/api/quarantine/count` — free
- MCP server (15 tools): `https://juliesecuritynetwork.com/mcp`
- Node/Python SDK: `npm install julie-guard`

## Development

Zero runtime dependencies. `@elizaos/core` is a peer dependency used for types only.

```bash
npm test          # node:test, mocked fetch — no live API calls, no free checks burned
bun run build:js-only   # bundle dist/index.js with Bun (no install needed)
npm install && npm run build   # full build: Bun bundle + TypeScript declarations
npm run typecheck # needs devDependencies installed
```

## License

MIT. The license covers this plugin client code only, not the Julie Security Network service or its data.
