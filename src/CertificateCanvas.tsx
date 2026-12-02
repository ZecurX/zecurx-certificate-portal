import { useCallback, useEffect, useState, type Ref } from "react";
import { jpegToPdf } from "./minimalPdf";
import { formatCertificateDate, getCertificateTemplate, type CertificateTemplate, type TextSlot } from "./certificateTemplates";

export type CertificateCanvasData = {
  courseCode: string;
  name: string;
  certificateId: string;
  issuedAt: string;
};

const NAME_FONT = 'Georgia, "Times New Roman", serif';
const DETAIL_FONT = '"Segoe UI", Arial, Helvetica, sans-serif';

const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadTemplateImage(src: string): Promise<HTMLImageElement> {
  let cached = imageCache.get(src);
  if (!cached) {
    cached = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        imageCache.delete(src);
        reject(new Error("The certificate template could not be loaded."));
      };
      image.src = src;
    });
    imageCache.set(src, cached);
  }
  return cached;
}

export function hasCertificateTemplate(courseCode: string): boolean {
  return getCertificateTemplate(courseCode) !== null;
}

function setFont(context: CanvasRenderingContext2D, weight: string, size: number, family: string) {
  context.font = `${weight} ${size}px ${family}`;
}

/** Largest font size (down to `min`) at which `text` fits in `maxWidth`, or null when even `min` is too wide. */
function fitSize(context: CanvasRenderingContext2D, text: string, weight: string, family: string, max: number, min: number, maxWidth: number): number | null {
  let size = max;
  for (let step = 0; step < 60; step += 1) {
    setFont(context, weight, size, family);
    if (context.measureText(text).width <= maxWidth) return size;
    if (size <= min) return null;
    size = Math.max(min, size * 0.95);
  }
  return null;
}

function splitNearMiddle(text: string): [string, string] {
  const words = text.split(" ");
  if (words.length < 2) {
    const middle = Math.ceil(text.length / 2);
    return [text.slice(0, middle), text.slice(middle)];
  }
  let best = 1;
  let bestGap = Infinity;
  for (let index = 1; index < words.length; index += 1) {
    const gap = Math.abs(words.slice(0, index).join(" ").length - words.slice(index).join(" ").length);
    if (gap < bestGap) {
      bestGap = gap;
      best = index;
    }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

function truncateToFit(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (context.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end).trimEnd()}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

function drawName(context: CanvasRenderingContext2D, template: CertificateTemplate, slot: TextSlot, rawName: string) {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) return;
  const { width, height } = template;
  const x = (slot.x / 100) * width;
  const y = (slot.y / 100) * height;
  const maxWidth = (slot.w / 100) * width;
  const max = (slot.size / 100) * width;
  const min = (slot.minSize / 100) * width;
  context.fillStyle = slot.color;
  context.textAlign = "center";
  context.textBaseline = "middle";

  const single = fitSize(context, name, "bold", NAME_FONT, max, min, maxWidth);
  if (single !== null) {
    setFont(context, "bold", single, NAME_FONT);
    context.fillText(name, x, y);
    return;
  }

  // Very long name: two lines, each fitted on its own, with one common font size.
  const [first, second] = splitNearMiddle(name);
  const twoLineMax = max * 0.8;
  const floor = min * 0.5;
  const sizes = [first, second].map((line) => fitSize(context, line, "bold", NAME_FONT, twoLineMax, floor, maxWidth));
  const size = Math.min(...sizes.map((value) => value ?? floor));
  setFont(context, "bold", size, NAME_FONT);
  const lineHeight = size * 1.12;
  context.fillText(truncateToFit(context, first, maxWidth), x, y - lineHeight / 2);
  context.fillText(truncateToFit(context, second, maxWidth), x, y + lineHeight / 2);
}

function drawDetail(context: CanvasRenderingContext2D, template: CertificateTemplate, slot: TextSlot, text: string, weight: string) {
  if (!text) return;
  const { width, height } = template;
  const maxWidth = (slot.w / 100) * width;
  const size = fitSize(context, text, weight, DETAIL_FONT, (slot.size / 100) * width, (slot.minSize / 100) * width, maxWidth)
    ?? (slot.minSize / 100) * width;
  setFont(context, weight, size, DETAIL_FONT);
  context.fillStyle = slot.color;
  context.textAlign = slot.align;
  context.textBaseline = "middle";
  context.fillText(truncateToFit(context, text, maxWidth), (slot.x / 100) * width, (slot.y / 100) * height);
}

/** Draws the template and the three text fields at the template's natural resolution. */
export async function renderCertificate(canvas: HTMLCanvasElement, data: CertificateCanvasData): Promise<boolean> {
  const template = getCertificateTemplate(data.courseCode);
  if (!template) return false;
  const image = await loadTemplateImage(template.image);
  canvas.width = image.naturalWidth || template.width;
  canvas.height = image.naturalHeight || template.height;
  const context = canvas.getContext("2d");
  if (!context) return false;
  // Positions are percentages, so use the real image size for the layout.
  const layout: CertificateTemplate = { ...template, width: canvas.width, height: canvas.height };
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  drawName(context, layout, template.name, data.name);
  drawDetail(context, layout, template.certificateId, data.certificateId, "600");
  drawDetail(context, layout, template.issueDate, formatCertificateDate(data.issuedAt), "600");
  return true;
}

export default function CertificateCanvas({ data, canvasRef, className = "" }: {
  data: CertificateCanvasData;
  canvasRef?: Ref<HTMLCanvasElement>;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const template = getCertificateTemplate(data.courseCode);
  const { courseCode, name, certificateId, issuedAt } = data;

  // Callback ref so the same canvas can be handed to the parent for downloads.
  const [element, setElement] = useState<HTMLCanvasElement | null>(null);
  const attach = useCallback((node: HTMLCanvasElement | null) => {
    setElement(node);
    if (typeof canvasRef === "function") canvasRef(node);
    else if (canvasRef) canvasRef.current = node;
  }, [canvasRef]);

  useEffect(() => {
    if (!element) return;
    let cancelled = false;
    setFailed(false);
    renderCertificate(element, { courseCode, name, certificateId, issuedAt }).then((ok) => {
      if (!cancelled && !ok) setFailed(true);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [element, courseCode, name, certificateId, issuedAt]);

  if (!template) return null;
  if (failed) return <p className="form-error" role="alert">The certificate image could not be loaded.</p>;
  return (
    <canvas
      ref={attach}
      className={`certificate-canvas ${className}`.trim()}
      style={{ display: "block", width: "100%", height: "auto", aspectRatio: `${template.width} / ${template.height}` }}
      role="img"
      aria-label={`Certificate for ${data.name}, ID ${data.certificateId}, issued ${formatCertificateDate(data.issuedAt)}`}
    />
  );
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The certificate image could not be created."))), type, quality);
  });
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadCertificatePng(canvas: HTMLCanvasElement, certificateId: string) {
  saveBlob(await canvasToBlob(canvas, "image/png"), `${certificateId}.png`);
}

export async function downloadCertificatePdf(canvas: HTMLCanvasElement, certificateId: string) {
  const jpeg = new Uint8Array(await (await canvasToBlob(canvas, "image/jpeg", 0.95)).arrayBuffer());
  const pdf = jpegToPdf(jpeg, canvas.width, canvas.height);
  saveBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), `${certificateId}.pdf`);
}
