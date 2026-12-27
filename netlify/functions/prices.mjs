const PAY_TO = "0xd14e4E218a39952393146DcE27d27182328Ab4de";
const FACILITATOR = "https://facilitator.payai.network";
const ENDPOINT = "https://mars2-data-api.netlify.app/api/prices";

const offer = {
  x402Version: 2,
  error: "Payment required",
  resource: {
    url: ENDPOINT,
    description: "MARS2 BTC and ETH market prices in USD",
    mimeType: "application/json",
    serviceName: "MARS2 Crypto Market API"
  },
  accepts: [{
    scheme: "exact",
    network: "eip155:8453",
    amount: "1000",
    asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    payTo: PAY_TO,
    maxTimeoutSeconds: 300,
    extra: { name: "USD Coin", version: "2" }
  }]
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, PAYMENT-SIGNATURE",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE"
};

function response(statusCode, data, headers = {}) {
  return {
    statusCode,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      ...headers
    },
    body: JSON.stringify(data)
  };
}

export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return response(204, {});
  }

  if (event.httpMethod !== "GET") {
    return response(405, { error: "Method not allowed" });
  }

  const signature =
    event.headers?.["payment-signature"] ||
    event.headers?.["PAYMENT-SIGNATURE"];

  if (!signature) {
    return response(402, offer, {
      "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(offer)).toString("base64")
    });
  }

  let payment;

  try {
    payment = JSON.parse(Buffer.from(signature, "base64").toString("utf8"));
  } catch {
    return response(400, { error: "Invalid payment signature" });
  }

  const paymentBody = {
    x402Version: 2,
    paymentPayload: payment,
    paymentRequirements: offer.accepts[0]
  };

  const headers = { "Content-Type": "application/json" };

  try {
    const verify = await fetch(`${FACILITATOR}/verify`, {
      method: "POST",
      headers,
      body: JSON.stringify(paymentBody)
    });

    const verified = await verify.json();

    if (!verify.ok || !verified.isValid) {
      return response(402, {
        error: "Payment verification failed",
        details: verified
      });
    }

    const settle = await fetch(`${FACILITATOR}/settle`, {
      method: "POST",
      headers,
      body: JSON.stringify(paymentBody)
    });

    const settlement = await settle.json();

    if (!settle.ok || !settlement.success) {
      return response(502, {
        error: "Payment settlement failed",
        details: settlement
      });
    }

    const pricesResponse = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd"
    );

    if (!pricesResponse.ok) {
      return response(502, { error: "Market data provider unavailable" });
    }

    const prices = await pricesResponse.json();

    return response(200, {
      service: "MARS2 Crypto Market API",
      network: "Base",
      prices: {
        BTC: prices.bitcoin?.usd,
        ETH: prices.ethereum?.usd
      },
      currency: "USD",
      updatedAt: new Date().toISOString()
    }, {
      "PAYMENT-RESPONSE": Buffer.from(
        JSON.stringify(settlement)
      ).toString("base64")
    });

  } catch (error) {
    return response(502, {
      error: "Payment or market data service unavailable",
      message: error.message
    });
  }
};
