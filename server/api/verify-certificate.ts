import { certificateAvailable, findCertificate, publicSiteOrigin, toPublicCertificate } from "./_certificate.js";
import { redisConfigured } from "./_redis.js";
import type { Req, Res } from "./_http.js";
import { verifyOnEthereum } from "./_blockchain.js";

const certificateIdPattern = /^[A-Z0-9][A-Z0-9-]{0,99}$/;

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed" });
    }
    if (!redisConfigured()) return res.status(503).json({ error: "Certificate verification is temporarily unavailable" });

    const id = req.query?.id;
    const name = req.query?.name;
    if (
      typeof id !== "string" ||
      !certificateIdPattern.test(id.trim().toUpperCase()) ||
      typeof name !== "string" ||
      !name.trim()
    ) {
      return res.status(400).json({ error: "Candidate name and a valid certificate ID are required" });
    }

    const foundCertificate = await findCertificate(id.trim().toUpperCase());
    const certificate = foundCertificate && certificateAvailable(foundCertificate) ? foundCertificate : null;
    const normalizedName = name.trim().replace(/\s+/g, " ").toLowerCase();
    const recordName = certificate?.name.trim().replace(/\s+/g, " ").toLowerCase();
    if (!certificate || recordName !== normalizedName) {
      return res.status(404).json({ status: "invalid", error: "Certificate not found" });
    }
    if (!["valid", "revoked", "expired"].includes(certificate.status?.toLowerCase() ?? "")) {
      return res.status(404).json({ status: "invalid", error: "Certificate not found" });
    }
    let blockchain;
    try {
      blockchain = await verifyOnEthereum(certificate);
    } catch (error) {
      console.error("Ethereum certificate verification failed:", error);
      return res.status(503).json({ status: "unavailable", error: "Blockchain verification is temporarily unavailable." });
    }
    if (!blockchain.verified) {
      return res.status(200).json({ status: blockchain.revoked ? "revoked" : "invalid", blockchain, error: blockchain.reason ?? "Certificate could not be verified on Ethereum." });
    }
    const publicCertificate = toPublicCertificate(certificate, publicSiteOrigin(req));
    return res.status(200).json({ certificate: publicCertificate, blockchain });
  } catch (error) {
    console.error("Certificate verification API failed:", error);
    return res.status(500).json({ error: "Certificate verification is temporarily unavailable" });
  }
}
