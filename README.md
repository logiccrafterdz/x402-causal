# x402-causal

**Stateless, concurrency-safe X402 hooks for Autonomous Agents.**

[![NPM Version](https://img.shields.io/npm/v/x402-causal?color=blue)](https://www.npmjs.com/package/x402-causal)
[![License](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)

## 💡 Motivation: The "Nonce Race" Problem

Standard X402 client implementations often close over shared state (like nonces or internal counters) to handle the `402 Payment Required` → `Retry` flow. In **Autonomous Agentic Workflows**, where an LLM or Multi-Agent System might trigger dozens of parallel tool calls:

1.  **State Contamination**: Requests can leak data into each other's closure scopes.
2.  **Nonce Races**: Concurrent requests might attempt to use the same transaction nonce or local state ID.
3.  **Causal Blindness**: Resource servers receive payments but don't know *which* specific sub-task or agent intent triggered them.

`x402-causal` solves this via **pure, stateless hooks** and **isolated causal metadata**.

---

## 🚀 Key Features

-   **Zero Global State**: Every `wrapFetch` call is isolated. Safe for `Promise.all()`.
-   **Causal Metadata**: Embed agent IDs, task intent, and parent event IDs into the X402 `extensions` field.
-   **Causal Echo**: Get cryptographic acknowledgment from the server that your context was received.
-   **Protocol Compliant**: Strictly follows X402 spec. No modifications to cores or facilitators.

---

## 🤖 Built for AI Agents & MCP

In an Agentic environment (e.g., [MCP](https://modelcontextprotocol.io)), you can track a specific "Thought" through the payment layer:

```typescript
import { HttpxHooks } from 'x402-causal';

const agentFetch = HttpxHooks.wrapFetch(fetch, createPayment);

// Parallel execution with distinct intent
await Promise.all([
  agentFetch(URL_1, {}, { causalId: 'task-A', purpose: 'searching_vectors' }),
  agentFetch(URL_2, {}, { causalId: 'task-B', purpose: 'summarizing_text' })
]);
```

---

## 🛠️ Usage & Concurrency

### Parallel Requests (Demo)
`HttpxHooks` ensures that even with hundreds of parallel requests, each "Retry" flow is unique to the original request trigger.

```typescript
import { HttpxHooks } from 'x402-causal';

const fetchWithPayment = HttpxHooks.wrapFetch(window.fetch, async (requirements) => {
  return client.createPaymentPayload(requirements);
});

// Fire and forget - context is isolated
const results = await Promise.all(
  Array.from({ length: 10 }).map((_, i) => 
    fetchWithPayment('/api/data', {}, { causalId: `request-${i}` })
  )
);
```

```typescript
import { HttpxHooks } from 'x402-causal';

// 1. Wrap your fetch (e.g., Browser fetch or Node-fetch)
const fetchWithPayment = HttpxHooks.wrapFetch(window.fetch, async (requirements) => {
  // Use @x402/core to generate the signed payload
  return x402Client.createPaymentPayload(requirements);
});

// 2. Call with Causal Context
await fetchWithPayment('https://paid-api.com/v1/data', {}, {
  causalId: 'agent-request-001',
  agentId: 'weather-bot-v3',
  purpose: 'fetch_hourly_forecast'
});
```

## Enabling Causal Echo on Your X402 Server (Optional)

Resource servers can acknowledge receipt of causal metadata by echoing it back in the `PAYMENT-RESPONSE` header. This is fully backward-compatible and requires no facilitator changes.

### Express.js Example

If you are using `@x402/express`, you can reflect the `causal` context into the response extensions:

```typescript
import { Buffer } from "node:buffer";

app.get("/api/data", async (req, res) => {
  // 1. Extract Causal Context from PAYMENT-SIGNATURE
  const signature = req.headers["payment-signature"];
  const payload = JSON.parse(Buffer.from(signature, 'base64').toString());
  const causalCtx = payload.extensions?.causal;

  if (causalCtx) {
    // 2. Prepare Echo
    const echoData = {
      causalId: JSON.parse(Buffer.from(causalCtx, 'base64').toString()).causalId,
      echoedAt: Date.now()
    };

    // 3. Include in PAYMENT-RESPONSE extensions
    const settleResponse = {
      x402Version: 2,
      status: "success",
      extensions: {
        causalEcho: Buffer.from(JSON.stringify(echoData)).toString('base64')
      }
    };

    res.setHeader("PAYMENT-RESPONSE", Buffer.from(JSON.stringify(settleResponse)).toString('base64'));
  }

  res.json({ data: "Protected Content" });
});
```

## Running Verification

```bash
npx tsx examples/causal-echo-verification.ts
```
