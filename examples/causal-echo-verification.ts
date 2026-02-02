import { Buffer } from "node:buffer";
import process from "node:process";
import { HttpxHooks, CausalPaymentContext, CausalEcho } from "../src/index.js";

/**
 * Enhanced Mock Fetch that supports Causal Echo.
 * It echoes back the causal context received in PAYMENT-SIGNATURE 
 * into the extensions field of PAYMENT-RESPONSE.
 */
const mockEchoServer = async (input: any, init?: any): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.url;
    const headers = new Headers(init?.headers);
    const paymentHeader = headers.get("PAYMENT-SIGNATURE");

    if (!paymentHeader) {
        // Return 402 Challenge
        const paymentRequired = {
            x402Version: 2,
            resource: { url },
            accepts: [{ scheme: "mock-scheme", amount: "10" }]
        };
        return new Response(JSON.stringify(paymentRequired), {
            status: 402,
            headers: {
                "Content-Type": "application/json",
                "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(paymentRequired)).toString('base64')
            }
        });
    }

    // Parse payment signature
    const payload = JSON.parse(Buffer.from(paymentHeader, 'base64').toString());
    const causalB64 = payload.extensions?.causal;

    if (causalB64) {
        const causalCtx: CausalPaymentContext = JSON.parse(Buffer.from(causalB64, 'base64').toString());
        console.log(`[Server] Processing request with CausalID: ${causalCtx.causalId}`);

        // Create Causal Echo
        const echoData: CausalEcho = {
            causalId: causalCtx.causalId,
            echoedAt: Date.now()
        };

        // Construct PAYMENT-RESPONSE
        const settleResponse = {
            x402Version: 2,
            status: "success",
            extensions: {
                causalEcho: Buffer.from(JSON.stringify(echoData)).toString('base64')
            }
        };

        return new Response(JSON.stringify({ data: "Secret Content" }), {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "PAYMENT-RESPONSE": Buffer.from(JSON.stringify(settleResponse)).toString('base64')
            }
        });
    }

    return new Response("Missing metadata", { status: 403 });
};

async function runVerification() {
    console.log("🚀 Starting Causal Echo Verification...");

    const echoesReceived: string[] = [];

    const fetchWithEcho = HttpxHooks.wrapFetch(
        mockEchoServer as any,
        async () => ({ x402Version: 2, payload: {} }),
        {
            onCausalEcho: (echo) => {
                console.log(`✨ Client received Causal Echo: ${echo.causalId} (at ${new Date(echo.echoedAt).toISOString()})`);
                echoesReceived.push(echo.causalId);
            }
        }
    );

    // Send 3 concurrent requests
    const ids = ["req-A", "req-B", "req-C"];
    const requests = ids.map(id => {
        const ctx: CausalPaymentContext = {
            causalId: id,
            timestamp: Date.now()
        };
        return fetchWithEcho(`https://service.com/api/${id}`, {}, ctx);
    });

    await Promise.all(requests);

    console.log(`\n📊 Verification Summary:`);
    console.log(`Expected Echoes: ${ids.join(", ")}`);
    console.log(`Received Echoes: ${echoesReceived.sort().join(", ")}`);

    if (ids.every(id => echoesReceived.includes(id))) {
        console.log("✅ SUCCESS: All causal contexts were successfully echoed by the server!");
    } else {
        console.error("❌ FAILURE: Missing echoes!");
        process.exit(1);
    }
}

runVerification().catch(err => {
    console.error("💥 Crashed:", err);
    process.exit(1);
});
