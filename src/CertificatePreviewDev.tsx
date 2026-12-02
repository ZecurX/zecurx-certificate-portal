// Development-only layout check for the certificate templates (fake data only).
// Open #/dev/certificate-preview/zxCCF (or zxCCE, zxCPPT, zxCCP). Not included in production builds.
import { useRef } from "react";
import CertificateCanvas, { downloadCertificatePdf, downloadCertificatePng } from "./CertificateCanvas";
import { certificateTemplates } from "./certificateTemplates";

const cases = [
  { label: "Short name", name: "Asha Rao" },
  { label: "Very long name", name: "Dr. Venkata Subrahmanyam Raghavendra Chandrasekharan Iyer-Krishnamurthy" },
  { label: "Extreme name (150 characters)", name: "Maria Fernanda de los Angeles Guadalupe Rodriguez-Hernandez y Villanueva-Castellanos de la Concepcion del Rosario Montserrat Alvarez-Fitzgerald Oyelaran" },
];

function fakeId(code: string): string {
  return `ZX-${code.replace(/^zx/i, "").toUpperCase()}-2026-${"0123456789ABCDEF".repeat(2)}`;
}

function PreviewCase({ code, label, name }: { code: string; label: string; name: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const certificateId = fakeId(code);
  return (
    <section style={{ marginBottom: 32 }}>
      <h2 style={{ font: "600 15px system-ui", margin: "0 0 8px" }}>{code} · {label} · ID length {certificateId.length}</h2>
      <CertificateCanvas canvasRef={canvasRef} data={{ courseCode: code, name, certificateId, issuedAt: "2026-12-02T10:00:00Z" }} />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" onClick={() => canvasRef.current && void downloadCertificatePng(canvasRef.current, `${certificateId}-${label.split(" ")[0]}`)}>Download PNG</button>
        <button type="button" onClick={() => canvasRef.current && void downloadCertificatePdf(canvasRef.current, `${certificateId}-${label.split(" ")[0]}`)}>Download PDF</button>
      </div>
    </section>
  );
}

export default function CertificatePreviewDev({ course }: { course: string | null }) {
  const codes = course && course in certificateTemplates ? [course] : Object.keys(certificateTemplates);
  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: 24, background: "#fff", color: "#111" }}>
      <h1 style={{ font: "700 20px system-ui", marginBottom: 16 }}>Certificate template layout check (fake data)</h1>
      {codes.map((code) => cases.map((item) => <PreviewCase key={`${code}-${item.label}`} code={code} {...item} />))}
    </main>
  );
}
