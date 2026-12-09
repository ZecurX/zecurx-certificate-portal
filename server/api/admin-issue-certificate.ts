import { courseSkills } from "../../src/courseSkills.js";
import { certificateVerificationUrl, newCertificateId, publicSiteOrigin } from "./_certificate.js";
import { courseCodes } from "./_prices.js";
import { redis, redisConfigured } from "./_redis.js";
import { isAdmin, type Req, type Res } from "./_http.js";
import { issueOnEthereum } from "./_blockchain.js";
import type { CertificateRecord } from "./_certificate.js";

// ADMIN ONLY. Call this when a learner has finished the course and you issue their certificate.
// Only people who get a certificate ID here can post a review.
export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdmin(req)) return res.status(401).json({ error: "Unauthorized" });
  if (!redisConfigured()) return res.status(500).json({ error: "Storage is not configured" });

  const { courseCode, name, email, paymentId, skills: requestedSkills, expiresAt: requestedExpiry, originalCertificate } = req.body ?? {};
  if (typeof courseCode !== "string" || !courseCodes.includes(courseCode)) return res.status(400).json({ error: "Unknown course code" });
  if (typeof name !== "string" || name.trim().length < 2) return res.status(400).json({ error: "Learner name is required" });
  if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: "Valid learner email is required" });

  const cleanEmail = email.trim().toLowerCase();
  const defaultSkills = courseSkills[courseCode];
  if (!defaultSkills?.length) return res.status(400).json({ error: "No course skills are configured for this course" });
  if (requestedSkills !== undefined && (!Array.isArray(requestedSkills) || requestedSkills.length < 1 || requestedSkills.length > 12)) {
    return res.status(400).json({ error: "Provide between 1 and 12 approved skills" });
  }
  const skills = (requestedSkills ?? defaultSkills)
    .map((skill: unknown) => typeof skill === "string" ? skill.trim() : "")
    .filter((skill: string) => skill.length > 0 && skill.length <= 80);
  if (skills.length !== (requestedSkills ?? defaultSkills).length || new Set(skills.map((skill: string) => skill.toLocaleLowerCase())).size !== skills.length) {
    return res.status(400).json({ error: "Skills must be unique non-empty text up to 80 characters" });
  }
  let expiresAt: string | null = null;
  if (requestedExpiry !== undefined && requestedExpiry !== null && requestedExpiry !== "") {
    if (typeof requestedExpiry !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(requestedExpiry)) {
      return res.status(400).json({ error: "Expiration date must use YYYY-MM-DD format" });
    }
    const expiry = new Date(`${requestedExpiry}T23:59:59.999Z`);
    if (Number.isNaN(expiry.getTime()) || expiry.toISOString().slice(0, 10) !== requestedExpiry) {
      return res.status(400).json({ error: "Expiration date is invalid" });
    }
    expiresAt = expiry.toISOString();
  }

  const issuedAt = new Date().toISOString();
  const origin = publicSiteOrigin(req);
  let originalFile: { fileName: string; mimeType: string; base64: string; publiclyViewable: boolean } | undefined;
  if (originalCertificate !== undefined) {
    if (!originalCertificate || typeof originalCertificate !== "object" ||
        typeof originalCertificate.fileName !== "string" ||
        typeof originalCertificate.mimeType !== "string" ||
        typeof originalCertificate.base64 !== "string" ||
        !["application/pdf", "image/png", "image/jpeg"].includes(originalCertificate.mimeType) ||
        originalCertificate.base64.length > 4_000_000 ||
        (originalCertificate.publiclyViewable !== undefined && typeof originalCertificate.publiclyViewable !== "boolean")) {
      return res.status(400).json({ error: "Original certificate file metadata is invalid" });
    }
    const bytes = Buffer.from(originalCertificate.base64, "base64");
    const validSignature =
      (originalCertificate.mimeType === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") ||
      (originalCertificate.mimeType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (originalCertificate.mimeType === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
    if (bytes.length === 0 || bytes.length > 3_000_000 || !validSignature) {
      return res.status(400).json({ error: "Upload a valid PDF, PNG, or JPEG certificate file up to 3 MB" });
    }
    originalFile = {
      fileName: originalCertificate.fileName.replace(/[\\/\r\n"]/g, "_").slice(0, 120) || "certificate",
      mimeType: originalCertificate.mimeType,
      base64: bytes.toString("base64"),
      publiclyViewable: originalCertificate.publiclyViewable === true,
    };
  }

  // One certificate per learner per course.
  const ownerKey = `certowner:${courseCode}:${cleanEmail}`;
  const owner = await redis("SET", ownerKey, "pending", "NX");
  if (owner !== "OK") {
    const existing = await redis("GET", `certowner:${courseCode}:${cleanEmail}`);
    return res.status(409).json({ error: "A certificate was already issued to this learner for this course", certificateId: existing });
  }

  let certificateId = "";
  let record: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    certificateId = newCertificateId(courseCode);
    const verificationUrl = certificateVerificationUrl(origin, certificateId);
    record = {
      certificateId,
      courseCode,
      certificateType: "Professional certification",
      name: name.trim(),
      email: cleanEmail,
      paymentId: typeof paymentId === "string" ? paymentId : null,
      issuedAt,
      issuedBy: "ZecurX Certifications Academy",
      expiresAt,
      verificationUrl,
      skills,
      status: "valid",
      courseCompletionStatus: "completed",
      ...(originalFile ? { originalCertificate: originalFile } : {}),
      history: [{ action: "issued", at: issuedAt, actor: "admin-api-key" }],
    };
    const inserted = await redis("SET", `cert:${certificateId}`, JSON.stringify(record), "NX");
    if (inserted === "OK") break;
    record = null;
  }
  if (!record) {
    await redis("DEL", ownerKey);
    return res.status(503).json({ error: "Could not allocate a unique certificate ID. Please try again." });
  }
  let blockchain;
  try {
    blockchain = await issueOnEthereum(record as unknown as CertificateRecord);
  } catch (error) {
    await redis("DEL", `cert:${certificateId}`);
    await redis("DEL", ownerKey);
    console.error("Ethereum certificate issuance failed:", error);
    return res.status(503).json({ error: "Certificate was not issued because Ethereum confirmation failed. Please check the Sepolia configuration and try again." });
  }

  record = { ...record, blockchain };
  try {
    await redis("SET", `cert:${certificateId}`, JSON.stringify(record));
  } catch (error) {
    // Keep the reserved record/owner so the successful on-chain issue is not accidentally retried.
    console.error("Certificate storage update failed after Ethereum confirmation:", error);
    return res.status(503).json({ error: "Ethereum confirmed the certificate, but storage did not finish updating. Contact the administrator before retrying." });
  }

  const verificationUrl = certificateVerificationUrl(origin, certificateId);
  await redis("SET", ownerKey, certificateId);
  await redis("LPUSH", "certs", certificateId);
  await redis("LPUSH", "cert:audit", JSON.stringify({ certificateId, action: "issued", at: issuedAt, actor: "admin-api-key" }));

  // TODO: email the certificate ID to the learner together with their certificate.
  return res.status(200).json({ certificateId, verificationUrl, skills, expiresAt, blockchain });
}
