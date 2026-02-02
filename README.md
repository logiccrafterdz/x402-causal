# x402-causal

Stateless, concurrency-safe X402 client hooks with causal metadata tracking. This package provides a modular, "hook-based" approach to handling X402 payments in autonomous agentic environments.

## HttpxHooks

`HttpxHooks` is the core utility of this package. It allows you to wrap any standard `fetch` function to automatically handle `402 Payment Required` challenges while embedding arbitrary metadata for causal tracking.

### Key Features

- **Purely Stateless**: Does not maintain internal request order or global counters, making it safe for parallel agent requests.
- **Causal Metadata**: Automatically serializes and embeds intent/tracking data into the X402 `extensions` field.
- **Protocol Agnostic**: Works with both v1 (`X-PAYMENT`) and v2 (`PAYMENT-SIGNATURE`) headers.

## Quick Start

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
