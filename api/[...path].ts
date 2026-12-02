import type { IncomingMessage, ServerResponse } from "node:http";

import academyCourses from "../server/api/academy-courses";
import adminCertificates from "../server/api/admin-certificates";
import adminEnrollments from "../server/api/admin-enrollments";
import adminIssueCertificate from "../server/api/admin-issue-certificate";
import adminRevokeCertificate from "../server/api/admin-revoke-certificate";
import certificateAccess from "../server/api/certificate-access";
import certificateFile from "../server/api/certificate-file";
import createOrder from "../server/api/create-order";
import razorpayWebhook from "../server/api/razorpay-webhook";
import reviewModerate from "../server/api/review-moderate";
import reviews from "../server/api/reviews";
import validateCoupon from "../server/api/validate-coupon";
import verifyCertificate from "../server/api/verify-certificate";
import verifyPayment from "../server/api/verify-payment";

type ApiRequest = IncomingMessage & {
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type ApiResponse = ServerResponse & {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  send: (body: string) => void;
};

const routes: Record<string, (req: never, res: never) => Promise<unknown> | unknown> = {
  "academy-courses": academyCourses as never,
  "admin-certificates": adminCertificates as never,
  "admin-enrollments": adminEnrollments as never,
  "admin-issue-certificate": adminIssueCertificate as never,
  "admin-revoke-certificate": adminRevokeCertificate as never,
  "certificate-access": certificateAccess as never,
  "certificate-file": certificateFile as never,
  "create-order": createOrder as never,
  "razorpay-webhook": razorpayWebhook as never,
  "review-moderate": reviewModerate as never,
  "reviews": reviews as never,
  "validate-coupon": validateCoupon as never,
  "verify-certificate": verifyCertificate as never,
  "verify-payment": verifyPayment as never,
};

// The raw body is required for Razorpay webhook signature verification.
// All other endpoints receive the JSON body normally supplied by Vercel's parser.
export const config = { api: { bodyParser: false } };

async function parseJsonBody(req: ApiRequest): Promise<void> {
  const contentType = String(req.headers["content-type"] ?? "");
  if (!contentType.toLowerCase().includes("application/json")) return;

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > 4_500_000) {
      throw new Error("Request body is too large");
    }
    chunks.push(buffer);
  }

  if (total === 0) {
    req.body = {};
    return;
  }

  try {
    req.body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Invalid JSON body");
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const routeValue = req.query?.path;
  const route = Array.isArray(routeValue) ? routeValue[0] : routeValue;
  const pathFromUrl = new URL(req.url ?? "/", "https://vercel.invalid").pathname
    .replace(/^\/api\/?/, "")
    .split("/")[0];
  const routeName = (route || pathFromUrl).replace(/\.json$/i, "");
  const endpoint = routes[routeName];

  if (!endpoint) {
    res.status(404).json({ error: "API endpoint not found" });
    return;
  }

  try {
    if (routeName !== "razorpay-webhook") {
      await parseJsonBody(req);
    }
    await endpoint(req as never, res as never);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Request body is too large") {
      res.status(413).json({ error: message });
      return;
    }
    if (message === "Invalid JSON body") {
      res.status(400).json({ error: message });
      return;
    }
    console.error(`API route ${routeName} failed`, error);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error" });
    }
  }
}
