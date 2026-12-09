import { findCertificate } from "./_certificate.js";
import { isAdmin, type Req, type Res } from "./_http.js";
import { redis, redisConfigured } from "./_redis.js";
import { revokeOnEthereum } from "./_blockchain.js";

const certificateIdPattern = /^[A-Z0-9][A-Z0-9-]{0,99}$/;

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdmin(req)) return res.status(401).json({ error: "Unauthorized" });
  if (!redisConfigured()) return res.status(503).json({ error: "Certificate storage is not configured" });

  const { certificateId: requestedId, reason: requestedReason } = req.body ?? {};
  if (typeof requestedId !== "string" || !certificateIdPattern.test(requestedId.trim().toUpperCase())) {
    return res.status(400).json({ error: "A valid certificate ID is required" });
  }
  if (requestedReason !== undefined && requestedReason !== null && (typeof requestedReason !== "string" || requestedReason.trim().length > 500)) {
    return res.status(400).json({ error: "Revocation reason must be 500 characters or fewer" });
  }

  const certificateId = requestedId.trim().toUpperCase();
  const record = await findCertificate(certificateId);
  if (!record) return res.status(404).json({ error: "Certificate not found" });
  if (record.revoked === true || Boolean(record.revokedAt) || record.status?.toLowerCase() === "revoked") {
    return res.status(409).json({ error: "Certificate is already revoked" });
  }

  let blockchainRevocation: { transactionHash: string; blockNumber: number; certificateIdHash: string };
  try {
    blockchainRevocation = await revokeOnEthereum(certificateId);
  } catch (error) {
    console.error("Ethereum certificate revocation failed:", error);
    return res.status(503).json({ error: "Certificate was not revoked because Ethereum confirmation failed." });
  }

  const revokedAt = new Date().toISOString();
  const reason = typeof requestedReason === "string" && requestedReason.trim() ? requestedReason.trim() : undefined;
  const history = [...(record.history ?? []), { action: "revoked" as const, at: revokedAt, actor: "admin-api-key", ...(reason ? { reason } : {}) }];
  const updated = { ...record, status: "revoked", revoked: true, revokedAt, blockchainRevocation, ...(reason ? { revocationReason: reason } : {}), history };

  await redis("SET", `cert:${certificateId}`, JSON.stringify(updated));
  await redis("LPUSH", "cert:audit", JSON.stringify({ certificateId, action: "revoked", at: revokedAt, actor: "admin-api-key", ...(reason ? { reason } : {}) }));

  return res.status(200).json({ certificateId, status: "revoked", revokedAt, blockchain: blockchainRevocation });
}
