
import { coursePricesInr } from "./_prices.js";
import { applyCoupon } from "./_coupons.js";

type Req = {
  method?: string;
  body?: any;
};

type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (key: string, value: string) => void;
};

export default async function handler(req: Req, res: Res) {
  // Only POST requests are allowed
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "Method not allowed",
    });
  }

  try {
    // Read Razorpay credentials from Vercel environment variables
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      console.error("Razorpay credentials are missing.");

      return res.status(500).json({
        error: "Payment gateway is not configured",
      });
    }

    // Read request body
    const {
      courseCode,
      name,
      email,
      phone,
      policyAccepted,
      policyVersion,
      couponCode,
    } = req.body ?? {};

    // Validate course
    const course =
      typeof courseCode === "string"
        ? coursePricesInr[courseCode]
        : undefined;

    if (!course) {
      return res.status(400).json({
        error: "This course is not available for online payment",
      });
    }

    // Validate name and email
    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof email !== "string" ||
      !/^\S+@\S+\.\S+$/.test(email)
    ) {
      return res.status(400).json({
        error: "Valid name and email are required",
      });
    }

    // Validate refund policy acceptance
    if (policyAccepted !== true) {
      return res.status(400).json({
        error: "You must accept the No Refund Policy to continue",
      });
    }

    // Calculate course price on the server
    let amountInr = course.amount;
    let appliedCoupon = "";

    if (typeof couponCode === "string" && couponCode.trim()) {
      const couponResult = applyCoupon(courseCode, couponCode);

      if (!couponResult.valid) {
        return res.status(400).json({
          error: couponResult.error,
        });
      }

      amountInr = couponResult.finalAmount;
      appliedCoupon = couponResult.code;
    }

    // Validate amount
    if (
      !Number.isFinite(amountInr) ||
      amountInr <= 0 ||
      !Number.isInteger(amountInr)
    ) {
      console.error("Invalid course amount:", amountInr);

      return res.status(500).json({
        error: "Invalid course price configuration",
      });
    }

    // Create Razorpay order
    const razorpayResponse = await fetch(
      "https://api.razorpay.com/v1/orders",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization:
            "Basic " +
            Buffer.from(`${keyId}:${keySecret}`).toString("base64"),
        },
        body: JSON.stringify({
          amount: amountInr * 100,
          currency: "INR",
          receipt: `${courseCode}_${Date.now()}`.slice(0, 40),
          notes: {
            courseCode,
            courseTitle: course.title,
            coupon: appliedCoupon,
            listPriceInr: String(course.amount),
            refundPolicyAccepted: "yes",
            refundPolicyVersion: String(policyVersion ?? "").slice(0, 20),
            name: name.trim().slice(0, 60),
            email: email.trim(),
            phone: String(phone ?? "").slice(0, 15),
          },
        }),
      }
    );

    // Parse Razorpay response
    const razorpayResult = await razorpayResponse.json();

    // Log actual Razorpay error without exposing credentials
    if (!razorpayResponse.ok) {
      console.error("Razorpay order creation failed:", {
        status: razorpayResponse.status,
        code: razorpayResult?.error?.code,
        description: razorpayResult?.error?.description,
        field: razorpayResult?.error?.field,
      });

      return res.status(502).json({
        error: "Could not create payment order",
        details:
          razorpayResult?.error?.description ||
          "Razorpay rejected the request",
      });
    }

    // Return successful order details
    return res.status(200).json({
      keyId,
      orderId: razorpayResult.id,
      amount: razorpayResult.amount,
      currency: razorpayResult.currency,
      courseTitle: course.title,
    });
  } catch (error) {
    console.error("Create order API error:", error);

    return res.status(500).json({
      error: "Internal server error while creating payment order",
    });
  }
}
