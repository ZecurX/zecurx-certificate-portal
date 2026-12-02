import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { certificateAvailable, certificateCourseCompleted, findCertificate, publicSiteOrigin, toPublicCertificate, type CertificateRecord } from "./_certificate.js";
import { clientIp, type Req, type Res } from "./_http.js";
import { resendConfigured, sendResendEmail } from "./_resend.js";
import { redis, redisConfigured } from "./_redis.js";

type AccessChallenge = { certificateId: string; name: string; email: string; codeHash: string };
const certificateIdPattern = /^[A-Z0-9][A-Z0-9-]{0,99}$/;

function hashCode(challengeId: string, code: string): string {
  return createHash("sha256").update(`${challengeId}:${code}`).digest("hex");
}

async function rateLimit(req: Req, scope: string, limit: number, subject = clientIp(req)): Promise<boolean> {
  const subjectHash = createHash("sha256").update(subject).digest("hex");
  const key = `rl:certificate-access:${scope}:${subjectHash}`;
  const attempts = Number(await redis("INCR", key));
  if (attempts === 1) await redis("EXPIRE", key, 60);
  return attempts <= limit;
}

async function findCertificatesForEmail(email: string): Promise<CertificateRecord[]> {
  const ids: string[] = await redis("LRANGE", "certs", 0, -1);
  const records = await Promise.all([...new Set(ids)].map((id) => findCertificate(id)));
  return records.filter((record): record is CertificateRecord => record !== null &&
    certificateAvailable(record) &&
    record.email.trim().toLowerCase() === email);
}

function mailConfigured(): boolean {
  return resendConfigured();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function sendAccessCode(email: string, certificateId: string, code: string): Promise<void> {
  const credentialDescription = `certificate <b>${escapeHtml(certificateId)}</b>`;
  await sendResendEmail({
    to: email,
    subject: "Your ZecurX certificate access code",
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111d35"><h2>Certificate access verification</h2><p>Use this one-time code to access ${credentialDescription}.</p><p style="font-size:28px;font-weight:bold;letter-spacing:8px">${code}</p><p>This code expires in five minutes. If you did not request it, you can ignore this message.</p></div>`,
  });
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    await handleCertificateAccess(req, res);
  } catch (error) {
    console.error("Certificate access API failed:", error);
    return res.status(500).json({ error: "Certificate access is temporarily unavailable. Please try again later." });
  }
}

async function handleCertificateAccess(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!redisConfigured()) return res.status(503).json({ error: "Certificate access is temporarily unavailable" });

  const { action } = req.body ?? {};
  if (action !== "request-code" && action !== "verify-code") {
    return res.status(400).json({ error: "Unsupported certificate access action" });
  }
  if (!mailConfigured()) {
    return res.status(503).json({ error: "Secure certificate access requires RESEND_API_KEY and RESEND_FROM_EMAIL configuration" });
  }

  if (action === "request-code") {
    if (!(await rateLimit(req, "request", 5))) {
      return res.status(429).json({ error: "Too many code requests. Please try again in a minute." });
    }

    const { certificateId, candidateName, email } = req.body ?? {};
    if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({ error: "Enter a valid registered email address" });
    }
    if (typeof candidateName !== "string" || candidateName.trim().length < 2 || candidateName.length > 150) {
      return res.status(400).json({ error: "Enter the candidate name on the certificate" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!(await rateLimit(req, "request-email", 3, normalizedEmail))) {
      return res.status(429).json({ error: "Too many code requests for this email address. Please try again in a minute." });
    }
    const normalizedId = typeof certificateId === "string" ? certificateId.trim().toUpperCase() : "";
    if (!certificateIdPattern.test(normalizedId)) {
      return res.status(400).json({ error: "Enter a valid certificate ID" });
    }
    const foundRecord = await findCertificate(normalizedId);
    const record = foundRecord && certificateAvailable(foundRecord) ? foundRecord : null;
    const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
    const matches = Boolean(record &&
      normalizeName(record.name) === normalizeName(candidateName) &&
      record.email.trim().toLowerCase() === normalizedEmail);
    if (!matches || !record) return res.status(404).json({ error: "Certificate details could not be verified" });
    if (!certificateCourseCompleted(record)) return res.status(409).json({ error: "Course not completed" });
    const revoked = record.revoked === true || Boolean(record.revokedAt) || record.status?.toLowerCase() === "revoked";
    const expired = record.status?.toLowerCase() === "expired" || Boolean(record.expiresAt && Date.parse(record.expiresAt) <= Date.now());
    if (revoked) return res.status(409).json({ error: "Certificate revoked" });
    if (expired || record.status?.toLowerCase() !== "valid") return res.status(409).json({ error: "Certificate is not currently valid" });

    const challengeId = randomBytes(24).toString("hex");
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const currentChallengeKey = `certaccess-current:${normalizedId}`;
    const previousChallengeId = await redis("GET", currentChallengeKey);
    if (typeof previousChallengeId === "string") {
      await redis("DEL", `certaccess:${previousChallengeId}`);
      await redis("DEL", `certaccess-attempts:${previousChallengeId}`);
    }
    const challenge: AccessChallenge = {
      certificateId: normalizedId,
      name: candidateName.trim().replace(/\s+/g, " "),
      email: normalizedEmail,
      codeHash: hashCode(challengeId, code),
    };
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    await redis("SET", `certaccess:${challengeId}`, JSON.stringify(challenge), "EX", 300);
    await redis("SET", currentChallengeKey, challengeId, "EX", 300);

    try {
      await sendAccessCode(normalizedEmail, normalizedId, code);
    } catch {
      await redis("DEL", `certaccess:${challengeId}`);
      if (await redis("GET", currentChallengeKey) === challengeId) {
        await redis("DEL", currentChallengeKey);
      }
      return res.status(502).json({ error: "We could not send the verification email. Please try again later." });
    }

    return res.status(202).json({
      challengeId,
      expiresAt,
      message: "A one-time code has been sent to the registered email address. It expires in five minutes.",
    });
  }

  if (!(await rateLimit(req, "verify", 30))) {
    return res.status(429).json({ error: "Too many verification attempts. Please try again in a minute." });
  }

  const { challengeId, code } = req.body ?? {};
  if (typeof challengeId !== "string" || !/^[a-f0-9]{48}$/.test(challengeId) || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Enter the six-digit verification code" });
  }
  const raw = await redis("GET", `certaccess:${challengeId}`);
  if (!raw) return res.status(401).json({ error: "The verification code expired. Request a new code." });
  const challenge = JSON.parse(raw) as AccessChallenge;
  const currentChallengeId = await redis("GET", `certaccess-current:${challenge.certificateId}`);
  if (currentChallengeId !== challengeId) return res.status(401).json({ error: "This code has been replaced. Use the latest email code." });

  const attemptsKey = `certaccess-attempts:${challengeId}`;
  const attempts = Number(await redis("INCR", attemptsKey));
  if (attempts === 1) await redis("EXPIRE", attemptsKey, 300);
  if (attempts > 5) {
    await redis("DEL", `certaccess:${challengeId}`);
    await redis("DEL", `certaccess-current:${challenge.certificateId}`);
    return res.status(429).json({ error: "Too many incorrect codes. Request a new code." });
  }

  const suppliedHash = Buffer.from(hashCode(challengeId, code));
  const expectedHash = Buffer.from(challenge.codeHash ?? "");
  if (suppliedHash.length !== expectedHash.length || !timingSafeEqual(suppliedHash, expectedHash)) {
    return res.status(401).json({ error: "The verification code is incorrect or expired" });
  }

  const claimed = await redis("SET", `certaccess-used:${challengeId}`, "1", "NX", "EX", 300);
  if (claimed !== "OK") return res.status(401).json({ error: "This verification code has already been used" });

  const foundRecord = await findCertificate(challenge.certificateId);
  const record = foundRecord && certificateAvailable(foundRecord) ? foundRecord : null;
  await redis("DEL", `certaccess:${challengeId}`);
  await redis("DEL", attemptsKey);
  await redis("DEL", `certaccess-current:${challenge.certificateId}`);
  if (!record ||
      record.name.trim().replace(/\s+/g, " ").toLowerCase() !== challenge.name.toLowerCase() ||
      record.email.trim().toLowerCase() !== challenge.email ||
      !certificateCourseCompleted(record) ||
      record.status?.toLowerCase() !== "valid" ||
      record.revoked ||
      record.revokedAt ||
      (record.expiresAt && Date.parse(record.expiresAt) <= Date.now())) {
    return res.status(404).json({ error: "Certificate is no longer available for wallet access" });
  }

  const certificates = await findCertificatesForEmail(challenge.email);
  if (!certificates.some((item) => item.certificateId === record.certificateId)) certificates.unshift(record);
  if (certificates.length === 0) return res.status(404).json({ error: "Certificate not found" });
  const origin = publicSiteOrigin(req);
  const publicCertificates = certificates.map((item) => toPublicCertificate(item, origin));
  const accessToken = randomBytes(32).toString("hex");
  await redis("SET", `certsession:${accessToken}`, JSON.stringify({ email: challenge.email, certificateIds: publicCertificates.map((item) => item.certificateId) }), "EX", 900);
  return res.status(200).json({ certificates: publicCertificates, certificate: publicCertificates[0], accessToken });
}
