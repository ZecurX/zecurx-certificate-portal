// Wraps one JPEG in a single-page PDF without any library.
// The page is 842pt wide (A4 landscape width); its height follows the image's own aspect ratio.

const encoder = new TextEncoder();

export function jpegToPdf(jpeg: Uint8Array, pixelWidth: number, pixelHeight: number): Uint8Array {
  const pageWidth = 842;
  const pageHeight = Math.round((pageWidth * pixelHeight) / pixelWidth);
  const content = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`;

  const text = (value: string) => encoder.encode(value);
  const objects: Uint8Array[][] = [
    [text("<< /Type /Catalog /Pages 2 0 R >>")],
    [text("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
    [text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 5 0 R >>`)],
    [
      text(`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
      jpeg,
      text("\nendstream"),
    ],
    [text(`<< /Length ${content.length} >>\nstream\n${content}endstream`)],
  ];

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: Uint8Array) => {
    chunks.push(chunk);
    length += chunk.length;
  };

  push(text("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
  objects.forEach((parts, index) => {
    offsets.push(length);
    push(text(`${index + 1} 0 obj\n`));
    parts.forEach(push);
    push(text("\nendobj\n"));
  });

  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  push(text(xref));

  const output = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    output.set(chunk, position);
    position += chunk.length;
  }
  return output;
}
