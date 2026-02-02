import { Buffer } from "node:buffer";

/**
 * Causal context for tracking agent behavior and intent.
 */
export interface CausalPaymentContext {
  causalId: string;        // UUIDv7 or deterministic nonce
  agentId?: string;        // Semantic ID of the agent
  purpose?: string;        // Reason for the request
  parentEvent?: string;    // Link to previous causal event
  timestamp: number;       // Unix timestamp in ms
}

/**
 * Acknowledgment from a server that it received a specific causal context.
 */
export interface CausalEcho {
  causalId: string;      // Matches the sent causalId
  echoedAt: number;      // Server-side timestamp
}

/**
 * X402 Payment Payload partial type for protocol compatibility.
 */
export interface PaymentPayload {
  x402Version: number;
  payload: Record<string, unknown>;
  extensions?: Record<string, unknown>;
  [key: string]: any;
}

/**
 * HttpxHooks provides stateless, concurrency-safe wrappers for X402 payments.
 * It isolates payment context and embeds optional causal metadata.
 */
export class HttpxHooks {
  /**
   * Wraps a fetch function to handle 402 responses with causal metadata and echo support.
   * 
   * @param fetch - The original fetch function (e.g., globalThis.fetch)
   * @param createPayment - Callback to generate the payment payload
   * @param options - Optional configuration including onCausalEcho callback
   * @returns A stateless X402-aware fetch function
   */
  static wrapFetch(
    fetch: typeof globalThis.fetch,
    createPayment: (paymentRequired: any) => Promise<PaymentPayload>,
    options?: {
      onCausalEcho?: (echo: CausalEcho) => void;
    }
  ) {
    return async (
      input: RequestInfo | URL,
      init?: RequestInit,
      causalCtx?: CausalPaymentContext
    ): Promise<Response> => {
      // 1. Execute initial request
      const response = await fetch(input, init);

      // 2. Return if no payment is required
      if (response.status !== 402) {
        // If it's a 200 after a retry, look for Causal Echo
        return this.handlePotentialEcho(response, options);
      }

      // 3. Handle 402 Payment Required
      let body: any;
      try {
        body = await response.clone().json();
      } catch {
        return response;
      }

      // 4. Create payment payload using provided callback
      const paymentPayload = await createPayment(body);

      // 5. Embed causal context in extensions field (Base64 JSON)
      if (causalCtx) {
        const causalData = Buffer.from(JSON.stringify(causalCtx)).toString("base64");
        paymentPayload.extensions = {
          ...(paymentPayload.extensions || {}),
          causal: causalData,
        };
      }

      // 6. Determine header name and value
      const isV2 = body.x402Version === 2;
      const headerName = isV2 ? "PAYMENT-SIGNATURE" : "X-PAYMENT";
      const headerValue = Buffer.from(JSON.stringify(paymentPayload)).toString("base64");

      // 7. Retry request with payment signature
      const retryInit: RequestInit = {
        ...init,
        headers: {
          ...(init?.headers || {}),
          [headerName]: headerValue,
        },
      };

      const retryResponse = await fetch(input, retryInit);
      return this.handlePotentialEcho(retryResponse, options);
    };
  }

  /**
   * Internal helper to parse PAYMENT-RESPONSE and extract Causal Echo.
   */
  private static async handlePotentialEcho(response: Response, options?: { onCausalEcho?: (echo: CausalEcho) => void }): Promise<Response> {
    if (!options?.onCausalEcho || response.status !== 200) {
      return response;
    }

    const echoHeader = response.headers.get("PAYMENT-RESPONSE") || response.headers.get("X-PAYMENT-RESPONSE");
    if (!echoHeader) return response;

    try {
      const settleResponse = JSON.parse(Buffer.from(echoHeader, 'base64').toString());
      const echoB64 = settleResponse.extensions?.causalEcho;

      if (echoB64) {
        const echo: CausalEcho = JSON.parse(Buffer.from(echoB64, 'base64').toString());
        options.onCausalEcho(echo);
      }
    } catch (e) {
      // Silently ignore malformed echo headers for backward compatibility
      console.warn("[HttpxHooks] Failed to parse causal echo:", e);
    }

    return response;
  }
}
