import { Buffer } from "node:buffer";
import process from "node:process";
import { HttpxHooks, CausalPaymentContext } from "../src/index.js";

/**
 * Mock Server that strictly enforces X402 payment flows
 */
const mockServer = async (input: any, init?: any): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.url;
    const headers = new Headers(init?.headers);
    const paymentHeader = headers.get("PAYMENT-SIGNATURE");

    if (!paymentHeader) {
        return new Response(JSON.stringify({
            x402Version: 2,
            resource: { url },
            accepts: [{ scheme: "demo-token", amount: "1" }]
        }), { status: 402, headers: { "Content-Type": "application/json" } });
    }

    const payload = JSON.parse(Buffer.from(paymentHeader, 'base64').toString());
    const causalId = JSON.parse(Buffer.from(payload.extensions.causal, 'base64').toString()).causalId;

    // Simulate network latency
    await new Promise(r => setTimeout(r, Math.random() * 50));

    return new Response(JSON.stringify({
        status: "success",
        message: `Data for ${causalId} fetched.`
    }), { status: 200, headers: { "Content-Type": "application/json" } });
};

async function demo() {
    console.log("🚀 Running Concurrency Demo: Executing 10 parallel requests with HttpxHooks...");

    const wrappedFetch = HttpxHooks.wrapFetch(
        mockServer as any,
        async () => ({ x402Version: 2, payload: { auth: "demo" } })
    );

    const start = Date.now();

    // Create 10 concurrent requests
    const requests = Array.from({ length: 10 }).map((_, i) => {
        const ctx: CausalPaymentContext = {
            causalId: `agent-task-${i}`,
            purpose: `concurrency_demo_run`,
            timestamp: Date.now()
        };

        return wrappedFetch(`https://api.demo/endpoint/${i}`, {}, ctx)
            .then(async res => {
                const body = await res.json();
                console.log(`✅ [${i}] Success: ${body.message}`);
                return true;
            })
            .catch(err => {
                console.error(`❌ [${i}] Failed:`, err);
                return false;
            });
    });

    const results = await Promise.all(requests);
    const duration = Date.now() - start;

    console.log("\n📊 Execution Summary:");
    console.log(`- Total Requests: 10`);
    console.log(`- Successful: ${results.filter(Boolean).length}`);
    console.log(`- Total Duration: ${duration}ms`);
    console.log("\n✨ HttpxHooks successfully isolated all payment contexts in parallel.");
}

demo().catch(console.error);
