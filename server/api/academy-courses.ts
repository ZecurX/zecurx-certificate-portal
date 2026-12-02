
import type { Req, Res } from "./_http.js";
import { Pool } from "pg";

type CourseRow = {
  id: string | number;
  name: string;
  description: string | null;
  price: string | number | null;
  original_price: string | number | null;
  duration: string | null;
  level: string | null;
  features: string[] | null;
  logo: string | null;
  popular: boolean | null;
  students_count: number | null;
  brochure_link: string | null;
  in_stock: boolean;
  pricing_type: string;
};

let pool: Pool | undefined;

function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }

  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.DATABASE_SSL === "off"
          ? false
          : process.env.DATABASE_CA
            ? {
                ca: process.env.DATABASE_CA,
                rejectUnauthorized: true,
              }
            : { rejectUnauthorized: false },
      max: 3,
      connectionTimeoutMillis: 8000,
    });
  }

  return pool;
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const result = await getPool().query<CourseRow>(`
      SELECT
        id,
        name,
        description,
        price,
        original_price,
        duration,
        level,
        features,
        logo,
        popular,
        students_count,
        brochure_link,
        COALESCE(in_stock, true) AS in_stock,
        COALESCE(pricing_type, 'fixed') AS pricing_type
      FROM zecurx_admin.plans
      WHERE active = true
        AND type = 'academy'
      ORDER BY
        CASE COALESCE(pricing_type, 'fixed')
          WHEN 'fixed' THEN 1
          WHEN 'contact' THEN 2
          WHEN 'institutional' THEN 3
          ELSE 4
        END,
        name
    `);

    const courses = result.rows.map((row) => ({
      id: String(row.id),
      title: row.name,
      description: row.description ?? "",
      price: row.price,
      originalPrice: row.original_price,
      duration: row.duration ?? "",
      level: row.level ?? "",
      features: row.features ?? [],
      thumbnail: row.logo ?? "",
      popular: row.popular ?? false,
      students: row.students_count ?? 0,
      brochureLink: row.brochure_link ?? "",
      inStock: row.in_stock,
      pricingType: row.pricing_type,
    }));

    res.setHeader(
      "Cache-Control",
      "s-maxage=60, stale-while-revalidate=300"
    );

    return res.status(200).json({ courses });
  } catch (error) {
    console.error("Academy courses database error:", error);

    return res.status(503).json({
      error: "Unable to load Academy courses",
    });
  }
}
