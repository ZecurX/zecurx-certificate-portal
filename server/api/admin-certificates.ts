import { findCertificate, publicSiteOrigin, toPublicCertificate } from "./_certificate.js";
import { isAdmin, type Req, type Res } from "./_http.js";
import { redis, redisConfigured } from "./_redis.js";

const PAGE_SIZE = 100;

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdmin(req)) return res.status(401).json({ error: "Unauthorized" });
  if (!redisConfigured()) return res.status(503).json({ error: "Certificate storage is not configured" });

  const rawOffset = req.query?.offset;
  const offset = rawOffset === undefined ? 0 : typeof rawOffset === "string" ? Number(rawOffset) : Number.NaN;
  if (!Number.isSafeInteger(offset) || offset < 0) return res.status(400).json({ error: "Offset must be a non-negative integer" });

  const ids: string[] = await redis("LRANGE", "certs", offset, offset + PAGE_SIZE - 1);
  const origin = publicSiteOrigin(req);
  const certificates = (await Promise.all(ids.map(async (certificateId) => {
    const record = await findCertificate(certificateId);
    if (!record) return null;
    return {
      ...toPublicCertificate(record, origin),
      email: record.email,
      history: record.history ?? [],
      revocationReason: record.revocationReason ?? null,
    };
  }))).filter((record) => record !== null);

  return res.status(200).json({
    certificates,
    nextOffset: ids.length === PAGE_SIZE ? offset + ids.length : null,
  });
}
