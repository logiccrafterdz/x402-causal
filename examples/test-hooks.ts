import { Buffer } from "node:buffer";
import process from "node:process";
import { HttpxHooks, CausalPaymentContext } from "../src/index.js";

/**
 * Mock Fetch that simulates an X402 environment.
 */
const mockFetch = async (input: any, init?: any): Promise<Response> => {
  const url = typeof input === 'string' ? input : input.url;

  const headers = new Headers(init?.headers);
  const paymentHeader = headers.get("PAYMENT-SIGNATURE") || headers.get("X-PAYMENT");

  if (!paymentHeader) {
    console.log(`[MockServer] 402 Challenge for: ${url}`);
    const paymentRequired = {
      x402Version: 2,
      resource: { url },
      accepts: [{ scheme: "mock-scheme", amount: "10" }]
    };
    return new Response(JSON.stringify(paymentRequired), {
      status: 402,
      headers: { "Content-Type": "application/json" }
    });
  }

  // Verify payment header contains causal metadata
  const payload = JSON.parse(Buffer.from(paymentHeader, 'base64').toString());
  const causalB64 = payload.extensions?.causal;

  if (causalB64) {
    const causalCtx = JSON.parse(Buffer.from(causalB64, 'base64').toString());
    console.log(`[MockServer] 200 OK. Received CausalID: ${causalCtx.causalId}`);
    return new Response(JSON.stringify({ success: true, causalId: causalCtx.causalId }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }

  console.log(`[MockServer] 403 Forbidden. Missing causal metadata.`);
  return new Response("Unauthorized Causal Context", { status: 403 });
};

async function runTest() {
  console.log("🛠️ Testing HttpxHooks implementation...");

  const fetchWithCausal = HttpxHooks.wrapFetch(mockFetch as any, async (req) => {
    // Simulate generation of payment payload
    return {
      x402Version: 2,
      payload: { sig: "mock-sig-data" }
    };
  });

  const causalCtx: CausalPaymentContext = {
    causalId: "cau-standalone-" + Date.now(),
    purpose: "autonomous_agent_request",
    timestamp: Date.now()
  };

  const response = await fetchWithCausal("https://api.test/data", {}, causalCtx);
  const result = await response.json();

  if (response.status === 200 && result.success) {
    console.log("✅ Success: Payment payload correctly embedded causal metadata!");
    console.log(`🎯 Returned CausalId: ${result.causalId}`);
  } else {
    console.error("❌ Test Failed!");
    process.exit(1);
  }
}

runTest().catch(err => {
  console.error("💥 Crashed:", err);
  process.exit(1);
});
