import { randomInt } from "node:crypto";
import { courseTitles } from "./_prices.js";
import { redis } from "./_redis.js";

export type CertificateStatus = "valid" | "revoked" | "expired" | "not_completed";
export type OriginalCertificateFile = {
  fileName: string;
  mimeType: "application/pdf" | "image/png" | "image/jpeg";
  base64: string;
  publiclyViewable?: boolean;
};
export type CertificateHistoryEntry = {
  action: "issued" | "revoked";
  at: string;
  actor: string;
  reason?: string;
};

export type CertificateRecord = {
  certificateId: string;
  courseCode: string;
  certificateType?: string;
  name: string;
  email: string;
  issuedAt: string;
  issuedBy?: string;
  expiresAt?: string | null;
  verificationUrl?: string;
  skills?: string[];
  status?: string;
  courseCompletionStatus?: "completed" | "incomplete" | "not_completed";
  originalCertificate?: OriginalCertificateFile;
  testingOnly?: boolean;
  revoked?: boolean;
  revokedAt?: string;
  revocationReason?: string;
  history?: CertificateHistoryEntry[];
  blockchain?: {
    network: "sepolia"; chainId: number; contractAddress: string; transactionHash: string;
    blockNumber: number; certificateIdHash: string; certificateHash: string;
  };
};

export type PublicCertificate = {
  certificateId: string;
  courseCode: string;
  courseTitle: string;
  certificateType: string;
  name: string;
  issuedAt: string;
  status: CertificateStatus;
  courseCompletionStatus: "completed" | "not_completed";
  hasOriginalCertificate: boolean;
  hasPublicOriginalCertificate: boolean;
  testingOnly: boolean;
  issuedBy: string;
  expiresAt: string | null;
  verificationUrl: string;
  skills: string[];
  blockchain?: { network: "sepolia"; chainId: number; contractAddress: string; transactionHash: string; blockNumber: number };
};

type CertificateRequest = {
  headers: Record<string, string | string[] | undefined>;
};

function headerValue(value: string | string[] | undefined): string {
  return (typeof value === "string" ? value : value?.[0] ?? "").split(",")[0].trim();
}

export function publicSiteOrigin(req: CertificateRequest): string {
  const configured = process.env.SITE_URL?.trim();
  if (configured) {
    const url = new URL(configured);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("SITE_URL must use HTTP or HTTPS");
    return url.origin;
  }

  const host = headerValue(req.headers["x-forwarded-host"]) || headerValue(req.headers.host);
  if (!host) throw new Error("A public host or SITE_URL is required to create certificate links");
  const forwardedProtocol = headerValue(req.headers["x-forwarded-proto"]);
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https";
  const url = new URL(`${protocol}://${host}`);
  if (url.username || url.password) throw new Error("Invalid public host");
  return url.origin;
}

// No O, 0, I, 1 or L, so an ID can be read aloud or retyped from a printed certificate without mistakes.
const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ID_RANDOM_LENGTH = 7;

// Not unique on its own: the caller must store it with SET NX and try again on a collision.
export function newCertificateId(courseCode: string, year = new Date().getFullYear()): string {
  const unique = Array.from({ length: ID_RANDOM_LENGTH }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join("");
  return `ZX-${courseCode.replace(/^zx/, "")}-${year}-${unique}`;
}

export function certificateVerificationUrl(origin: string, certificateId: string): string {
  return `${origin}/#/verify/${encodeURIComponent(certificateId)}`;
}

export async function findCertificate(certificateId: string): Promise<CertificateRecord | null> {
  const raw = await redis("GET", `cert:${certificateId}`);
  return raw ? JSON.parse(raw) as CertificateRecord : null;
}

export function certificateAvailable(record: CertificateRecord): boolean {
  const production = process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === "production"
    : process.env.NODE_ENV === "production";
  return !production || record.testingOnly !== true;
}

export function certificateCourseCompleted(record: CertificateRecord): boolean {
  // Historically, this admin-only endpoint issues certificates only after course completion.
  return record.courseCompletionStatus !== "incomplete" && record.courseCompletionStatus !== "not_completed";
}

export function toPublicCertificate(record: CertificateRecord, origin: string): PublicCertificate {
  const revoked = record.revoked === true || Boolean(record.revokedAt) || record.status?.toLowerCase() === "revoked";
  const hasExpired = record.status?.toLowerCase() === "expired" || Boolean(record.expiresAt && Date.parse(record.expiresAt) <= Date.now());
  const completed = certificateCourseCompleted(record);
  const hasOriginalCertificate = Boolean(
    record.originalCertificate &&
    record.originalCertificate.base64 &&
    ["application/pdf", "image/png", "image/jpeg"].includes(record.originalCertificate.mimeType),
  );
  const skills = Array.isArray(record.skills)
    ? [...new Set(record.skills.filter((skill): skill is string => typeof skill === "string").map((skill) => skill.trim()).filter(Boolean))]
    : [];
  return {
    certificateId: record.certificateId,
    courseCode: record.courseCode,
    courseTitle: courseTitles[record.courseCode] ?? record.courseCode,
    certificateType: record.certificateType?.trim() || (record.testingOnly ? "Test Certificate" : "Professional certification"),
    name: record.name,
    issuedAt: record.issuedAt,
    status: revoked ? "revoked" : hasExpired ? "expired" : completed ? "valid" : "not_completed",
    courseCompletionStatus: completed ? "completed" : "not_completed",
    hasOriginalCertificate,
    hasPublicOriginalCertificate: hasOriginalCertificate &&
      record.originalCertificate?.publiclyViewable === true &&
      !revoked &&
      !hasExpired &&
      completed &&
      record.status?.toLowerCase() === "valid",
    testingOnly: record.testingOnly === true,
    issuedBy: record.issuedBy ?? "ZecurX Certifications Academy",
    expiresAt: record.expiresAt ?? null,
    verificationUrl: record.verificationUrl ?? certificateVerificationUrl(origin, record.certificateId),
    skills,
    ...(record.blockchain ? { blockchain: { network: record.blockchain.network, chainId: record.blockchain.chainId, contractAddress: record.blockchain.contractAddress, transactionHash: record.blockchain.transactionHash, blockNumber: record.blockchain.blockNumber } } : {}),
  };
}
