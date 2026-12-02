// Per-course certificate templates. Every position is a percentage of the template image,
// so the text scales with the image on any screen and in the full-size download.
//   x      horizontal anchor, % of image width (left edge for "left", centre for "center")
//   y      vertical centre of the text, % of image height
//   w      maximum text width, % of image width (the text shrinks to fit)
//   size   preferred font size, % of image width
//   minSize smallest font size before the name wraps onto two lines, % of image width

export type TextSlot = {
  x: number;
  y: number;
  w: number;
  size: number;
  minSize: number;
  align: "left" | "center";
  color: string;
};

export type CertificateTemplate = {
  image: string;
  /** Natural size of the template image, read from the file itself. */
  width: number;
  height: number;
  name: TextSlot;
  certificateId: TextSlot;
  issueDate: TextSlot;
};

const navy = "#111d35";

export const certificateTemplates: Record<string, CertificateTemplate> = {
  // Blue and gold. The gold line has a shield icon in its middle (x≈50%, y≈53%),
  // so the name sits well above the line.
  zxCCF: {
    image: "/templates/zxCCF.jpg",
    width: 1600,
    height: 1130,
    name: { x: 50, y: 47, w: 56, size: 4.2, minSize: 1.9, align: "center", color: "#0b1f4d" },
    certificateId: { x: 19.1, y: 82.9, w: 42, size: 1.3, minSize: 0.7, align: "left", color: navy },
    issueDate: { x: 16.6, y: 86.6, w: 30, size: 1.55, minSize: 1.1, align: "left", color: navy },
  },
  // Red and gold.
  zxCCE: {
    image: "/templates/zxCCE.jpg",
    width: 1600,
    height: 1130,
    name: { x: 50, y: 46.5, w: 56, size: 4.2, minSize: 1.9, align: "center", color: navy },
    certificateId: { x: 31.5, y: 82.8, w: 31, size: 1.3, minSize: 0.7, align: "left", color: navy },
    issueDate: { x: 29.2, y: 86.6, w: 28, size: 1.55, minSize: 1.1, align: "left", color: navy },
  },
  // Red, blue and gold with geometric corners.
  zxCPPT: {
    image: "/templates/zxCPPT.jpg",
    width: 1600,
    height: 1130,
    name: { x: 51, y: 46.5, w: 54, size: 4.2, minSize: 1.9, align: "center", color: navy },
    certificateId: { x: 44.2, y: 82.9, w: 25, size: 1.3, minSize: 0.7, align: "left", color: navy },
    issueDate: { x: 41.9, y: 86.5, w: 25, size: 1.55, minSize: 1.1, align: "left", color: navy },
  },
  // Green. This template is slightly taller (1600x1142).
  zxCCP: {
    image: "/templates/zxCCP.jpg",
    width: 1600,
    height: 1142,
    name: { x: 50.3, y: 46.3, w: 66, size: 4.2, minSize: 1.9, align: "center", color: navy },
    certificateId: { x: 19.5, y: 82.8, w: 42, size: 1.3, minSize: 0.7, align: "left", color: navy },
    issueDate: { x: 16.4, y: 86.7, w: 30, size: 1.55, minSize: 1.1, align: "left", color: navy },
  },
};

export function getCertificateTemplate(courseCode: string): CertificateTemplate | null {
  return Object.prototype.hasOwnProperty.call(certificateTemplates, courseCode) ? certificateTemplates[courseCode] : null;
}

/** 02 December 2026 */
export function formatCertificateDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "long", year: "numeric" }).format(date);
}
