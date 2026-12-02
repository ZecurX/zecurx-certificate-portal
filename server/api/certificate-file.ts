import { certificateAvailable, certificateCourseCompleted, findCertificate } from "./_certificate.js";
import { redis } from "./_redis.js";
import type { Req, Res } from "./_http.js";

type FileResponse = Res & { end: (body: Buffer) => void };
const certificateIdPattern = /^[A-Z0-9][A-Z0-9-]{0,99}$/;
const allowedTypes = new Set(["application/pdf", "image/png", "image/jpeg"]);

export default async function handler(req: Req, res: FileResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed" });
    }

    const id = req.query?.id;
    if (typeof id !== "string" || !certificateIdPattern.test(id.trim().toUpperCase())) {
      return res.status(400).json({ error: "A valid certificate ID is required" });
    }
    const certificateId = id.trim().toUpperCase();
    const record = await findCertificate(certificateId);
    if (!record || !certificateAvailable(record) || !certificateCourseCompleted(record)) {
      return res.status(404).json({ error: "Original certificate not found" });
    }
    const valid = record.status?.toLowerCase() === "valid" &&
      !record.revoked &&
      !record.revokedAt &&
      !(record.expiresAt && Date.parse(record.expiresAt) <= Date.now());
    if (!valid) return res.status(404).json({ error: "Original certificate is not currently valid" });

    const publicRequest = req.query?.public === "1";
    if (publicRequest) {
      if (record.originalCertificate?.publiclyViewable !== true) {
        return res.status(404).json({ error: "Original certificate is not available for public viewing" });
      }
    } else {
      const authorization = req.headers.authorization;
      const accessToken = typeof authorization === "string" && authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";
      if (!/^[a-f0-9]{64}$/.test(accessToken)) return res.status(401).json({ error: "Certificate wallet verification is required" });
      const rawSession = await redis("GET", `certsession:${accessToken}`);
      if (!rawSession) return res.status(401).json({ error: "Certificate wallet access has expired. Verify again." });
      const session = JSON.parse(rawSession) as { email?: string; certificateIds?: string[] };
      if (!Array.isArray(session.certificateIds) || !session.certificateIds.includes(certificateId) ||
          session.email?.trim().toLowerCase() !== record.email.trim().toLowerCase()) {
        return res.status(403).json({ error: "This certificate is not authorized for this wallet" });
      }
    }

    const file = record.originalCertificate;
    if (!file || !allowedTypes.has(file.mimeType) || typeof file.base64 !== "string") {
      return res.status(404).json({ error: "Original certificate file is not stored" });
    }
    const bytes = Buffer.from(file.base64, "base64");
    if (bytes.length === 0 || bytes.length > 3_000_000) {
      return res.status(404).json({ error: "Original certificate file is unavailable" });
    }

    const fileName = file.fileName.replace(/[\\/\r\n"]/g, "_").slice(0, 120) || `${certificateId}.pdf`;
    const disposition = req.query?.download === "1" ? "attachment" : "inline";
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Disposition", `${disposition}; filename="${fileName}"`);
    res.setHeader("Content-Length", String(bytes.length));
    res.status(200);
    return res.end(bytes);
  } catch (error) {
    console.error("Certificate file API failed:", error);
    return res.status(503).json({ error: "Original certificate storage is temporarily unavailable" });
  }
}
