import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import CertificateCanvas, { downloadCertificatePdf, downloadCertificatePng, hasCertificateTemplate } from "./CertificateCanvas";

type PortalView = "landing" | "access" | "dashboard" | "verify";
type CertificateStatus = "valid" | "revoked" | "expired" | "not_completed";
type VerificationState = "idle" | "loading" | "valid" | "invalid" | "revoked" | "expired" | "not_completed" | "unavailable";
type Certificate = {
  certificateId: string;
  courseCode: string;
  courseTitle: string;
  certificateType: string;
  name: string;
  issuedAt: string;
  issuedBy: string;
  expiresAt: string | null;
  verificationUrl: string;
  skills: string[];
  status: CertificateStatus;
  courseCompletionStatus: "completed" | "not_completed";
  hasOriginalCertificate: boolean;
  hasPublicOriginalCertificate: boolean;
  testingOnly: boolean;
};

function PortalIcon({
  name,
  className = "",
}: {
  name: "arrow" | "check" | "copy" | "download" | "linkedin" | "lock" | "mail" | "search" | "shield" | "x";
  className?: string;
}) {
  const paths = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    copy: <><rect x="8" y="8" width="11" height="11" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
    download: <><path d="M12 3v12m0 0 4-4m-4 4-4-4" /><path d="M5 20h14" /></>,
    linkedin: <><rect x="3" y="9" width="4" height="11" /><path d="M5 6.5v-.1M11 20V9h4v2c1-1.6 6-2.4 6 3.8V20M11 14.5" /></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6l8-3Z" /><path d="m8.5 12 2.2 2.2 4.8-5" /></>,
    x: <><path d="m6 6 12 12M18 6 6 18" /></>,
  };

  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function VerificationMark() {
  return (
    <span className="verification-mark" aria-hidden="true">
      <PortalIcon name="shield" />
      <i /><i /><i />
    </span>
  );
}

function certificateUrl(certificateId: string, storedUrl?: string): string {
  return storedUrl || `${window.location.origin}/#/verify/${encodeURIComponent(certificateId)}`;
}

function certificateShareLinks(certificate: Certificate) {
  const url = certificateUrl(certificate.certificateId, certificate.verificationUrl);
  const description = `${certificate.courseTitle} (${certificate.courseCode}) — ${certificate.name}`;
  return {
    url,
    linkedIn: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${description} · Verify: ${url}`)}`,
    email: `mailto:?subject=${encodeURIComponent(`ZecurX certificate: ${certificate.courseTitle}`)}&body=${encodeURIComponent(`${description}\nCertificate ID: ${certificate.certificateId}\nVerify: ${url}`)}`,
  };
}

function linkedInProfileAddUrl(certificate: Certificate): string {
  const issueDate = new Date(certificate.issuedAt);
  const organizationId = import.meta.env.VITE_LINKEDIN_ORGANIZATION_ID?.trim();
  const params = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: `${certificate.courseTitle} (${certificate.courseCode})`,
    organizationName: "ZecurX",
    certId: certificate.certificateId,
    certUrl: certificateUrl(certificate.certificateId, certificate.verificationUrl),
  });
  if (organizationId && /^\d+$/.test(organizationId)) params.set("organizationId", organizationId);
  if (!Number.isNaN(issueDate.getTime())) {
    params.set("issueYear", String(issueDate.getFullYear()));
    params.set("issueMonth", String(issueDate.getMonth() + 1));
  }
  return `https://www.linkedin.com/profile/add?${params.toString()}`;
}

function formatIssueDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(date);
}

async function readPortalJson<T extends Record<string, unknown>>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) throw new Error("The server returned an empty response. Please try again later.");

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("The server returned an invalid response. Please try again later.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("The server returned an invalid response. Please try again later.");
  }
  return payload as T;
}

function QrMark({ value }: { value: string }) {
  return <QRCodeSVG className="qr-mark" value={value} size={72} level="M" title="Certificate verification QR code" />;
}

function OriginalCertificatePreview({ certificateId, accessToken, publicAccess = false }: {
  certificateId: string;
  accessToken?: string;
  publicAccess?: boolean;
}) {
  const [fileUrl, setFileUrl] = useState("");
  const [mimeType, setMimeType] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setFileUrl("");
    setMimeType("");
    setError("");
    const params = new URLSearchParams({ id: certificateId });
    if (publicAccess) params.set("public", "1");
    void fetch(`/api/certificate-file?${params.toString()}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("The original certificate file is unavailable.");
      const file = await response.blob();
      objectUrl = URL.createObjectURL(file);
      setMimeType(file.type);
      setFileUrl(objectUrl);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The original certificate file is unavailable.");
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [accessToken, certificateId, publicAccess]);

  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (!fileUrl) return <p className="form-help" role="status">Loading original issued certificate…</p>;
  return mimeType === "application/pdf"
    ? <iframe className="original-certificate-frame" src={fileUrl} title="Original issued certificate" />
    : <img className="original-certificate-image" src={fileUrl} alt="Original issued certificate" />;
}

function LinkedInGuide({ certificate, onClose }: { certificate: Certificate; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [copiedDetails, setCopiedDetails] = useState(false);
  const shareLinks = certificateShareLinks(certificate);
  const profileAddUrl = linkedInProfileAddUrl(certificate);
  const details = [
    `Certificate Name: ${certificate.courseTitle} (${certificate.courseCode})`,
    "Issuing Organization: ZecurX",
    `Issue Date: ${formatIssueDate(certificate.issuedAt)}`,
    ...(certificate.expiresAt ? [`Expiration Date: ${formatIssueDate(certificate.expiresAt)}`] : []),
    `Credential ID: ${certificate.certificateId}`,
    `Credential URL: ${shareLinks.url}`,
  ].join("\n");

  const copyText = async (value: string, detailsCopied = false) => {
    try {
      await navigator.clipboard.writeText(value);
      if (detailsCopied) setCopiedDetails(true);
      else setCopied(true);
      setCopyError("");
    } catch {
      setCopyError("Clipboard access is unavailable in this browser. Select and copy the credential details above.");
    }
  };

  return (
    <div className="portal-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="portal-modal linkedin-guide" role="dialog" aria-modal="true" aria-labelledby="linkedin-title">
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close LinkedIn guide"><PortalIcon name="x" /></button>
        <span className="linkedin-badge"><PortalIcon name="linkedin" /></span>
        <span className="portal-kicker">LinkedIn profile</span>
        <h2 id="linkedin-title">Add your credential.</h2>
        <p>Continue to LinkedIn to review the prefilled Licenses &amp; Certifications details, select ZecurX as the issuing organization if it is not already selected, and confirm the addition there. ZecurX does not update or publish your profile automatically.</p>
        <dl className="credential-details">
          <div><dt>Certification name</dt><dd>{certificate.courseTitle} ({certificate.courseCode})</dd></div>
          <div><dt>Issuing organization</dt><dd>ZecurX</dd></div>
          <div><dt>Issue date</dt><dd>{formatIssueDate(certificate.issuedAt)}</dd></div>
          {certificate.expiresAt && <div><dt>Expiration date</dt><dd>{formatIssueDate(certificate.expiresAt)}</dd></div>}
          <div><dt>Credential ID</dt><dd>{certificate.certificateId}</dd></div>
          <div><dt>Credential URL</dt><dd>{shareLinks.url}</dd></div>
        </dl>
        {copyError && <p className="form-error" role="alert">{copyError}</p>}
        <div className="modal-actions">
          <button className="portal-button portal-button-secondary" type="button" onClick={() => void copyText(details, true)}><PortalIcon name={copiedDetails ? "check" : "copy"} /> {copiedDetails ? "Details copied" : "Copy credential details"}</button>
          <button className="portal-button portal-button-secondary" type="button" onClick={() => void copyText(shareLinks.url)}><PortalIcon name={copied ? "check" : "copy"} /> {copied ? "URL copied" : "Copy verification URL"}</button>
          <a className="portal-button portal-button-primary" href={profileAddUrl} target="_blank" rel="noreferrer">Add to LinkedIn profile <PortalIcon name="arrow" /></a>
          <a className="portal-button portal-button-primary" href={shareLinks.linkedIn} target="_blank" rel="noreferrer">Share on LinkedIn <PortalIcon name="arrow" /></a>
        </div>
      </div>
    </div>
  );
}

export default function CertificatePortal({ certificateId = null, initialView = "landing" }: { certificateId?: string | null; initialView?: "landing" | "access" | "verify" }) {
  const [view, setView] = useState<PortalView>(certificateId ? "verify" : initialView);
  const [verificationId, setVerificationId] = useState(certificateId ?? "");
  const [verificationName, setVerificationName] = useState("");
  const [verification, setVerification] = useState<VerificationState>("idle");
  const [verificationError, setVerificationError] = useState("");
  const [publicCertificate, setPublicCertificate] = useState<Certificate | null>(null);
  const [accessStage, setAccessStage] = useState<"request" | "verify">("request");
  const [accessCertificateId, setAccessCertificateId] = useState("");
  const [accessName, setAccessName] = useState("");
  const [accessEmail, setAccessEmail] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [accessMessage, setAccessMessage] = useState("");
  const [accessError, setAccessError] = useState("");
  const [accessBusy, setAccessBusy] = useState(false);
  const [challengeExpiresAt, setChallengeExpiresAt] = useState<number | null>(null);
  const [challengeSecondsLeft, setChallengeSecondsLeft] = useState(0);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [selectedCertificateId, setSelectedCertificateId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | CertificateStatus>("all");
  const [linkedInCertificate, setLinkedInCertificate] = useState<Certificate | null>(null);
  const [copyNotice, setCopyNotice] = useState("");
  const [copyError, setCopyError] = useState("");
  const walletCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!challengeExpiresAt) {
      setChallengeSecondsLeft(0);
      return;
    }
    const updateRemaining = () => setChallengeSecondsLeft(Math.max(0, Math.ceil((challengeExpiresAt - Date.now()) / 1000)));
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [challengeExpiresAt]);

  const verifyCertificate = useCallback(async (id: string, name: string) => {
    setVerification("loading");
    setVerificationError("");
    setPublicCertificate(null);
    try {
      const params = new URLSearchParams({ id, name });
      const response = await fetch(`/api/verify-certificate?${params.toString()}`);
      const payload = await readPortalJson<{ certificate?: Certificate; error?: string }>(response);
      if (response.status === 404 || response.status === 400) {
        setVerification("invalid");
        return;
      }
      if (!response.ok || !payload.certificate) {
        setVerification("unavailable");
        setVerificationError(payload.error ?? "The verification service is temporarily unavailable.");
        return;
      }
      setPublicCertificate(payload.certificate);
      setVerification(payload.certificate.status);
    } catch {
      setVerification("unavailable");
      setVerificationError("The verification service could not be reached. Please try again later.");
    }
  }, []);

  useEffect(() => {
    if (!certificateId) {
      setView(initialView);
      setVerification("idle");
      setPublicCertificate(null);
      setVerificationId("");
      setVerificationName("");
      return;
    }
    setView("verify");
    setVerificationId(certificateId);
  }, [certificateId, initialView, verifyCertificate]);

  const goTo = (next: PortalView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submitVerification = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedId = verificationId.trim().toUpperCase();
    const normalizedName = verificationName.trim().replace(/\s+/g, " ");
    if (!normalizedId || !normalizedName) {
      setPublicCertificate(null);
      setVerification("idle");
      setVerificationError("Enter both the candidate name and Certificate ID.");
      return;
    }
    setVerificationId(normalizedId);
    setVerificationName(normalizedName);
    setView("verify");
    if (normalizedId !== certificateId) window.location.hash = `/verify/${encodeURIComponent(normalizedId)}`;
    void verifyCertificate(normalizedId, normalizedName);
  };

  const requestAccessCode = async () => {
    const response = await fetch("/api/certificate-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "request-code",
        certificateId: accessCertificateId,
        candidateName: accessName,
        email: accessEmail,
      }),
    });
    const payload = await readPortalJson<{ challengeId?: string; expiresAt?: string; message?: string; error?: string }>(response);
    const expiresAt = payload.expiresAt ? Date.parse(payload.expiresAt) : Number.NaN;
    if (!response.ok || !payload.challengeId || !Number.isFinite(expiresAt)) {
      throw new Error(payload.error ?? "Could not request a verification code.");
    }
    setChallengeId(payload.challengeId);
    setChallengeExpiresAt(expiresAt);
    setAccessCode("");
    setAccessMessage(payload.message ?? "A one-time code has been sent to the registered email address.");
    setAccessStage("verify");
  };

  const submitAccess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccessBusy(true);
    setAccessError("");
    try {
      if (accessStage === "request") {
        await requestAccessCode();
      } else {
        const response = await fetch("/api/certificate-access", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify-code", challengeId, code: accessCode }),
        });
        const payload = await readPortalJson<{ certificates?: Certificate[]; certificate?: Certificate; accessToken?: string; error?: string }>(response);
        const issuedCertificates = payload.certificates ?? (payload.certificate ? [payload.certificate] : []);
        if (!response.ok || issuedCertificates.length === 0 || !payload.accessToken) throw new Error(payload.error ?? "Could not verify the code.");
        setAccessToken(payload.accessToken);
        setCertificates(issuedCertificates);
        setSelectedCertificateId(null);
        setStatusFilter("all");
        setChallengeExpiresAt(null);
        goTo("dashboard");
      }
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : "Certificate access could not be completed.");
    } finally {
      setAccessBusy(false);
    }
  };

  const resendAccessCode = async () => {
    setAccessBusy(true);
    setAccessError("");
    try {
      await requestAccessCode();
    } catch (error) {
      setAccessError(error instanceof Error ? error.message : "Could not resend the verification code.");
    } finally {
      setAccessBusy(false);
    }
  };

  const lockWallet = () => {
    setAccessToken("");
    setCertificates([]);
    setSelectedCertificateId(null);
    setChallengeId("");
    setChallengeExpiresAt(null);
    setAccessCode("");
    setAccessError("");
    setAccessMessage("");
    setAccessStage("request");
    setAccessCertificateId("");
    setAccessName("");
    setAccessEmail("");
    goTo("access");
  };

  const copyValue = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyNotice(`${label} copied.`);
      setCopyError("");
    } catch {
      setCopyNotice("");
      setCopyError(`Could not copy ${label.toLowerCase()}. Clipboard access is unavailable in this browser.`);
    }
  };

  const downloadCertificate = async (id: string, publicAccess = false) => {
    const params = new URLSearchParams({ id, download: "1" });
    const headers = new Headers();
    if (publicAccess) params.set("public", "1");
    else if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    else return;
    try {
      const response = await fetch(`/api/certificate-file?${params.toString()}`, { headers });
      if (!response.ok) throw new Error("The original certificate file is unavailable.");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${id}.${blob.type === "application/pdf" ? "pdf" : blob.type === "image/png" ? "png" : "jpg"}`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      setCopyError("");
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : "The original certificate file is unavailable.");
    }
  };

  const downloadRenderedCertificate = async (format: "png" | "pdf", id: string) => {
    const canvas = walletCanvasRef.current;
    if (!canvas) return;
    try {
      if (format === "png") await downloadCertificatePng(canvas, id);
      else await downloadCertificatePdf(canvas, id);
      setCopyError("");
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : "The certificate could not be downloaded.");
    }
  };

  const selectedCertificate = certificates.find((item) => item.certificateId === selectedCertificateId) ?? null;
  const publicShareLinks = publicCertificate ? certificateShareLinks(publicCertificate) : null;

  if (view === "dashboard" && certificates.length > 0) {
    const visibleCertificates = certificates.filter((item) => statusFilter === "all" || item.status === statusFilter);
    return (
      <main className="portal-page portal-dashboard-page">
        <div className="portal-topline">
          <button type="button" onClick={() => goTo("landing")}>← Certificate portal</button>
          <span><i /> Private digital credential wallet</span>
          <button type="button" onClick={lockWallet}>Lock wallet</button>
        </div>
        <section className="dashboard-head">
          <div>
            <span className="portal-kicker">My credentials</span>
            <h1>Your certificate wallet.</h1>
            <p>Access, verify, download, and share credentials issued to your registered email.</p>
          </div>
          <div className="wallet-count">{certificates.length}<small>{certificates.length === 1 ? "credential" : "credentials"}</small></div>
        </section>
        <section className="wallet-toolbar" aria-label="Filter certificates by status">
          <span>Filter credentials</span>
          {(["all", "valid", "revoked", "expired", "not_completed"] as const).map((status) => (
            <button type="button" key={status} aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>
              {status === "all" ? "All" : status === "not_completed" ? "Incomplete" : status}
            </button>
          ))}
        </section>
        {copyNotice && <p className="wallet-copy-notice" role="status">{copyNotice}</p>}
        {copyError && <p className="form-error wallet-copy-error" role="alert">{copyError}</p>}
        {visibleCertificates.length === 0 ? (
          <p className="admin-empty">No certificates match this status filter.</p>
        ) : (
          <section className="wallet-grid" aria-label="Issued certificates">
            {visibleCertificates.map((item) => {
              const shareLinks = certificateShareLinks(item);
              return (
                <article className="wallet-card" key={item.certificateId}>
                  <div className="wallet-card-top">
                    <span className={`wallet-status status-${item.status}`}>{item.testingOnly ? "TEST ONLY — NOT VALID FOR OFFICIAL USE" : item.status}</span>
                    <img src={`/assets/${item.courseCode}.png`} alt="" />
                  </div>
                  <h2>{item.courseTitle}</h2>
                  <dl>
                    <div><dt>Certificate ID</dt><dd>{item.certificateId}</dd></div>
                    <div><dt>Certificate type</dt><dd>{item.certificateType}</dd></div>
                    <div><dt>Issue date</dt><dd>{formatIssueDate(item.issuedAt)}</dd></div>
                    <div><dt>Issuing organization</dt><dd>{item.issuedBy}</dd></div>
                  </dl>
                  <div className="wallet-skills"><b>Skills Acquired</b><div>{item.skills.length ? item.skills.map((skill) => <span key={skill}>{skill}</span>) : <small>No stored skills snapshot.</small>}</div></div>
                  <div className="wallet-card-actions">
                    {item.status === "valid" && (item.hasOriginalCertificate || hasCertificateTemplate(item.courseCode)) && <button className="portal-button portal-button-primary" type="button" onClick={() => setSelectedCertificateId(item.certificateId)}>View Certificate</button>}
                    {item.status === "valid" && item.hasOriginalCertificate && <button className="portal-button portal-button-secondary" type="button" onClick={() => void downloadCertificate(item.certificateId)}>Download Certificate</button>}
                    {item.status === "valid" && <button className="text-action" type="button" onClick={() => setLinkedInCertificate(item)}>Add to LinkedIn Profile</button>}
                    <details className="wallet-share">
                      <summary>Share Certificate</summary>
                      <div>
                        <a href={shareLinks.linkedIn} target="_blank" rel="noreferrer">Share on LinkedIn</a>
                        <a href={shareLinks.whatsapp} target="_blank" rel="noreferrer">Share on WhatsApp</a>
                        <a href={shareLinks.email}>Share by Email</a>
                        <button type="button" onClick={() => void copyValue(shareLinks.url, "Verification link")}>Copy Verification Link</button>
                        <button type="button" onClick={() => void copyValue(item.certificateId, "Certificate ID")}>Copy Certificate ID</button>
                      </div>
                    </details>
                  </div>
                </article>
              );
            })}
          </section>
        )}
        {selectedCertificate && (
          <section className="credential-card wallet-selected-certificate" aria-label={`Certificate details for ${selectedCertificate.courseTitle}`}>
            <div className="credential-sidebar">
              <button className="text-action wallet-back" type="button" onClick={() => setSelectedCertificateId(null)}>← Back to wallet</button>
              <span className={`status-pill ${selectedCertificate.status === "valid" ? "" : `status-${selectedCertificate.status}`}`}>
                <PortalIcon name={selectedCertificate.status === "valid" ? "check" : "x"} /> {selectedCertificate.testingOnly ? "TEST ONLY — NOT VALID FOR OFFICIAL USE" : `${selectedCertificate.status} credential`}
              </span>
              <img src={`/assets/${selectedCertificate.courseCode}.png`} alt={`${selectedCertificate.courseCode} certification logo`} />
              <span className="credential-type">{selectedCertificate.certificateType}</span>
              <h2>{selectedCertificate.courseTitle} <em>({selectedCertificate.courseCode})</em></h2>
              <dl>
                <div><dt>Issued by</dt><dd>{selectedCertificate.issuedBy}</dd></div>
                <div><dt>Course completion</dt><dd>{selectedCertificate.courseCompletionStatus === "completed" ? "Completed" : "Not completed"}</dd></div>
                <div><dt>Issue date</dt><dd>{formatIssueDate(selectedCertificate.issuedAt)}</dd></div>
                {selectedCertificate.expiresAt && <div><dt>Expiration date</dt><dd>{formatIssueDate(selectedCertificate.expiresAt)}</dd></div>}
                <div><dt>Certificate ID</dt><dd>{selectedCertificate.certificateId}</dd></div>
              </dl>
              <div className="credential-actions">
                {selectedCertificate.status === "valid" && hasCertificateTemplate(selectedCertificate.courseCode) && <button className="portal-button portal-button-primary" type="button" onClick={() => void downloadRenderedCertificate("png", selectedCertificate.certificateId)}><PortalIcon name="download" /> Download PNG</button>}
                {selectedCertificate.status === "valid" && hasCertificateTemplate(selectedCertificate.courseCode) && <button className="portal-button portal-button-primary" type="button" onClick={() => void downloadRenderedCertificate("pdf", selectedCertificate.certificateId)}><PortalIcon name="download" /> Download PDF</button>}
                {selectedCertificate.status === "valid" && selectedCertificate.hasOriginalCertificate && <button className={`portal-button ${hasCertificateTemplate(selectedCertificate.courseCode) ? "portal-button-secondary" : "portal-button-primary"}`} type="button" onClick={() => void downloadCertificate(selectedCertificate.certificateId)}><PortalIcon name="download" /> {hasCertificateTemplate(selectedCertificate.courseCode) ? "Download original file" : "Download Certificate"}</button>}
                {selectedCertificate.status === "valid" && <button className="portal-button portal-button-linkedin" type="button" onClick={() => setLinkedInCertificate(selectedCertificate)}><PortalIcon name="linkedin" /> Add to LinkedIn profile</button>}
              </div>
            </div>
            <div className="certificate-preview-wrap">
              {selectedCertificate.status === "valid" && hasCertificateTemplate(selectedCertificate.courseCode) ? (
                <>
                  <div className="preview-toolbar"><span>Your certificate</span><a href={selectedCertificate.verificationUrl} target="_blank" rel="noreferrer">Open verification page <PortalIcon name="arrow" /></a></div>
                  <CertificateCanvas canvasRef={walletCanvasRef} data={{ courseCode: selectedCertificate.courseCode, name: selectedCertificate.name, certificateId: selectedCertificate.certificateId, issuedAt: selectedCertificate.issuedAt }} />
                </>
              ) : (
                <>
                  <div className="preview-toolbar"><span>Original issued certificate</span><a href={selectedCertificate.verificationUrl} target="_blank" rel="noreferrer">Open verification page <PortalIcon name="arrow" /></a></div>
                  {selectedCertificate.hasOriginalCertificate && <OriginalCertificatePreview certificateId={selectedCertificate.certificateId} accessToken={accessToken} />}
                </>
              )}
              <div className="verification-url"><PortalIcon name="shield" /><span><small>Public verification URL</small><b>{selectedCertificate.verificationUrl}</b></span><QrMark value={selectedCertificate.verificationUrl} /></div>
            </div>
          </section>
        )}
        <div className="privacy-note"><PortalIcon name="lock" /><span><b>Your private details stay protected.</b> Email addresses and payment information are not shown on public verification records.</span></div>
        {linkedInCertificate && <LinkedInGuide certificate={linkedInCertificate} onClose={() => setLinkedInCertificate(null)} />}
      </main>
    );
  }

  return (
    <main className="portal-page">
      {view !== "landing" && <div className="portal-topline"><button type="button" onClick={() => goTo("landing")}>← Certificate portal</button><span><i /> Official ZecurX verification</span></div>}
      {view === "landing" && (
        <>
          <section className="portal-hero">
            <div className="portal-hero-grid" aria-hidden="true" />
            <div className="portal-hero-copy">
              <span className="portal-kicker"><i /> Official certificate verification</span>
              <h1>Your achievements.<br /><em>Verified by ZecurX.</em></h1>
              <p>Access your ZecurX certifications, securely verify your credentials and showcase your professional achievements.</p>
              <div className="portal-hero-actions">
                <button className="portal-button portal-button-primary" type="button" onClick={() => goTo("access")}>Access my certificate <PortalIcon name="arrow" /></button>
                <button className="portal-button portal-button-secondary" type="button" onClick={() => goTo("verify")}>Verify a certificate <PortalIcon name="search" /></button>
              </div>
              <div className="portal-trust-row"><span><PortalIcon name="shield" /> Tamper-evident credentials</span><span><PortalIcon name="lock" /> Privacy-first access</span></div>
            </div>
            <div className="portal-hero-visual">
              <span className="hero-visual-status"><i /> Official credential records</span>
              <VerificationMark />
              <div className="floating-credential">
                <span className="status-pill"><PortalIcon name="check" /> Verified</span>
                <img src="/assets/zecurx-icon.png" alt="" />
                <small>Public credential record</small>
                <b>Every achievement, independently verifiable.</b>
                <span>Issued by ZecurX</span>
              </div>
            </div>
          </section>
          <section className="portal-paths">
            <div className="portal-section-heading">
              <span className="portal-kicker">One secure destination</span>
              <h2>Credentials for every moment.</h2>
              <p>Whether you’re showcasing an achievement or confirming one, ZecurX makes trust simple.</p>
            </div>
            <div className="portal-path-grid">
              <button type="button" onClick={() => goTo("access")}><span className="path-number">01</span><span className="path-icon"><PortalIcon name="lock" /></span><h3>I earned a certificate</h3><p>Use your Certificate ID and registered email to request secure access to your issued credential.</p><b>Access my credential <PortalIcon name="arrow" /></b></button>
              <button type="button" onClick={() => goTo("verify")}><span className="path-number">02</span><span className="path-icon"><PortalIcon name="search" /></span><h3>I need to verify one</h3><p>Confirm the status and authenticity of a ZecurX certificate without exposing private student details.</p><b>Verify authenticity <PortalIcon name="arrow" /></b></button>
            </div>
          </section>
          <section className="portal-assurance"><VerificationMark /><div><span className="portal-kicker">Built for trust</span><h2>Every achievement has a verifiable story.</h2><p>Each issued certificate has a unique ID and public verification link, giving students a professional way to share their work and employers a reliable way to confirm it.</p></div><div className="assurance-stats"><span><b>Unique</b><small>Credential ID</small></span><span><b>Private</b><small>Email-verified access</small></span><span><b>Public</b><small>Authenticity check</small></span></div></section>
        </>
      )}

      {view === "access" && (
        <section className="workflow-shell">
          <div className="workflow-intro">
            <span className="portal-kicker">Student certificate access</span>
            <h1>Your credential is waiting.</h1>
            <p>Verify the registered email address used for your ZecurX certificates to open your private credential wallet. A one-time code is sent only when secure email delivery is configured.</p>
            <div className="workflow-assurance"><span><PortalIcon name="mail" /></span><div><b>Verify your registered email</b><small>A time-limited code is sent through ZecurX’s configured email service.</small></div></div>
            <div className="workflow-assurance"><span><PortalIcon name="lock" /></span><div><b>Private by design</b><small>Access is granted only after verifying the registered email address.</small></div></div>
          </div>
          <form className="portal-form" onSubmit={(event) => void submitAccess(event)}>
            <span className="form-step">Secure access · Step {accessStage === "request" ? "1" : "2"} of 2</span>
            <h2>{accessStage === "request" ? "Access your certificate wallet" : "Check your email"}</h2>
            <p>{accessStage === "request" ? "Enter the certificate details and registered email address to verify your record and receive a one-time code." : "Enter the six-digit code sent to the registered email address."}</p>
            {accessStage === "request" ? (
              <>
                <label>Candidate Name<input required name="candidateName" type="text" autoComplete="name" maxLength={150} value={accessName} onChange={(event) => setAccessName(event.target.value)} placeholder="Enter the candidate name" /></label>
                <label>Certificate ID<input required name="certificateId" autoComplete="off" maxLength={100} value={accessCertificateId} onChange={(event) => setAccessCertificateId(event.target.value)} placeholder="Enter your Certificate ID" /></label>
                <label>Registered Email Address<input required name="email" type="email" autoComplete="email" value={accessEmail} onChange={(event) => setAccessEmail(event.target.value)} placeholder="you@example.com" /></label>
              </>
            ) : (
              <>
                <div className="workflow-assurance"><span><PortalIcon name="mail" /></span><div><b>Verification requested</b><small>{accessMessage}</small></div></div>
                <p className="otp-expiry" role="status">
                  {challengeSecondsLeft > 0
                    ? `Code expires in ${String(Math.floor(challengeSecondsLeft / 60)).padStart(2, "0")}:${String(challengeSecondsLeft % 60).padStart(2, "0")}.`
                    : "This code has expired. Request a new code to continue."}
                </p>
                <label>Six-digit verification code<input required name="accessCode" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={accessCode} onChange={(event) => setAccessCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Enter the code" /></label>
              </>
            )}
            {accessError && <span className="form-error" role="alert">{accessError}</span>}
            <button className="portal-button portal-button-primary portal-button-wide" type="submit" disabled={accessBusy || (accessStage === "verify" && challengeSecondsLeft === 0)}>
              {accessBusy ? "Please wait…" : accessStage === "request" ? "Verify" : "Verify code & access certificate"} <PortalIcon name="arrow" />
            </button>
            {accessStage === "verify" && (
              <div className="otp-actions">
                <button className="text-action" type="button" disabled={accessBusy} onClick={() => void resendAccessCode()}>{accessBusy ? "Sending…" : "Resend code"}</button>
                <button className="text-action" type="button" disabled={accessBusy} onClick={() => { setAccessStage("request"); setAccessCode(""); setChallengeId(""); setChallengeExpiresAt(null); setAccessMessage(""); setAccessError(""); }}>Change details</button>
              </div>
            )}
            <span className="form-help">Access requires a working Resend email configuration. The portal will report clearly if it is unavailable.</span>
          </form>
        </section>
      )}

      {view === "verify" && (
        <section className="verification-workflow">
          <div className="verify-heading">
            <span className="portal-kicker">Public verification</span>
            <h1>Verify a ZecurX certificate.</h1>
            <p>Confirm a candidate’s achievement using their name and the Certificate ID printed on their credential. Email addresses and payment information are never disclosed.</p>
          </div>
          <form className="verify-search" onSubmit={submitVerification}>
            <label htmlFor="verification-name">Candidate Name<input id="verification-name" required name="candidateName" type="text" autoComplete="name" maxLength={150} value={verificationName} onChange={(event) => { setVerificationName(event.target.value); setVerificationError(""); }} placeholder="Enter the candidate name" /></label>
            <label htmlFor="verification-id">Certificate ID</label>
            <div><PortalIcon name="search" /><input id="verification-id" required name="certificateId" value={verificationId} onChange={(event) => { setVerificationId(event.target.value); setVerificationError(""); }} placeholder="Enter a ZecurX Certificate ID" /><button className="portal-button portal-button-primary" type="submit">Verify now</button></div>
          </form>
          {verificationError && verification !== "unavailable" && <p className="form-error" role="alert">{verificationError}</p>}
          {verification === "idle" && <div className="verify-empty"><VerificationMark /><h2>Authenticity, confirmed in seconds.</h2><p>Enter a Certificate ID above to see its current status, issuing details and public verification record.</p></div>}
          {verification === "loading" && <div className="verify-empty" role="status"><VerificationMark /><h2>Checking the official record…</h2><p>Certificate status is being checked against ZecurX records.</p></div>}
          {verification === "unavailable" && <div className="verify-result result-invalid" role="alert"><div className="result-banner"><span><PortalIcon name="x" /></span><div><small>Verification status</small><h2>Verification unavailable</h2><p>{verificationError}</p></div></div></div>}
          {verification === "invalid" && <div className="verify-result result-invalid" role="status"><div className="result-banner"><span><PortalIcon name="x" /></span><div><small>Verification status</small><h2>Certificate not found</h2><p>We could not match that candidate name and Certificate ID to a ZecurX credential. Check both details and try again.</p></div><b>Invalid</b></div></div>}
          {(verification === "valid" || verification === "revoked" || verification === "expired" || verification === "not_completed") && publicCertificate && publicShareLinks && (
            <div className={`verify-result result-${verification}`}>
              <div className="result-banner"><span><PortalIcon name={verification === "valid" ? "check" : "x"} /></span><div><small>Verification status</small><h2>{publicCertificate.testingOnly ? "TEST CERTIFICATE — NOT VALID FOR OFFICIAL USE" : verification === "valid" ? "Certificate Verified" : verification === "revoked" ? "Certificate Revoked" : verification === "not_completed" ? "Course Not Completed" : "Certificate Expired"}</h2><p>{publicCertificate.testingOnly ? "This seeded development record is for testing only and is not an official credential." : verification === "valid" ? "This credential is authentic and in good standing." : verification === "revoked" ? "This credential has been marked as revoked by its issuer." : verification === "not_completed" ? "The course completion record does not confirm successful completion." : "This credential has passed its expiration date."}</p></div><b>{publicCertificate.testingOnly ? "Test only" : verification === "valid" ? "Verified" : verification === "revoked" ? "Revoked" : verification === "not_completed" ? "Incomplete" : "Expired"}</b></div>
              {verification === "valid" && hasCertificateTemplate(publicCertificate.courseCode) && (
                <div className="certificate-preview-wrap">
                  <CertificateCanvas data={{ courseCode: publicCertificate.courseCode, name: publicCertificate.name, certificateId: publicCertificate.certificateId, issuedAt: publicCertificate.issuedAt }} />
                </div>
              )}
              <div className="result-content">
                <div>
                  <span className="result-label">Certificate holder</span><h3>{publicCertificate.name}</h3><p>{publicCertificate.courseTitle} ({publicCertificate.courseCode})</p>
                  <dl>
                    <div><dt>Certificate ID</dt><dd>{publicCertificate.certificateId}</dd></div>
                    <div><dt>Certificate type</dt><dd>{publicCertificate.certificateType}</dd></div>
                    <div><dt>Issuing organization</dt><dd>{publicCertificate.issuedBy}</dd></div>
                    <div><dt>Issue date</dt><dd>{formatIssueDate(publicCertificate.issuedAt)}</dd></div>
                    {publicCertificate.expiresAt && <div><dt>Expiration date</dt><dd>{formatIssueDate(publicCertificate.expiresAt)}</dd></div>}
                    <div><dt>Course completion</dt><dd>{publicCertificate.courseCompletionStatus === "completed" ? "Completed" : "Not completed"}</dd></div>
                    <div><dt>Certificate status</dt><dd>{verification}</dd></div>
                    <div><dt>Verified on</dt><dd>{new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date())}</dd></div>
                  </dl>
                  <section className="public-skills" aria-labelledby="public-skills-title">
                    <h3 id="public-skills-title">SKILLS ACQUIRED</h3>
                    <div>{publicCertificate.skills.length ? publicCertificate.skills.map((skill) => <span key={skill}>{skill}</span>) : <small>No skills snapshot is available for this legacy certificate.</small>}</div>
                  </section>
                </div>
                <div className="result-seal"><QrMark value={publicShareLinks.url} /><b>Official record</b><small>Scan or use the unique verification URL</small></div>
              </div>
              <div className="public-certificate-actions">
                {verification === "valid" && publicCertificate.hasPublicOriginalCertificate && <button className="portal-button portal-button-primary" type="button" onClick={() => void downloadCertificate(publicCertificate.certificateId, true)}><PortalIcon name="download" /> Download Certificate</button>}
                <a className="portal-button portal-button-linkedin" href={publicShareLinks.linkedIn} target="_blank" rel="noreferrer"><PortalIcon name="linkedin" /> Share on LinkedIn</a>
                <a className="portal-button portal-button-secondary" href={publicShareLinks.whatsapp} target="_blank" rel="noreferrer">Share on WhatsApp</a>
                <a className="portal-button portal-button-secondary" href={publicShareLinks.email}>Share by Email</a>
                <button className="portal-button portal-button-secondary" type="button" onClick={() => void copyValue(publicShareLinks.url, "Verification link")}>Copy Verification Link</button>
                <button className="portal-button portal-button-secondary" type="button" onClick={() => void copyValue(publicCertificate.certificateId, "Certificate ID")}>Copy Certificate ID</button>
              </div>
              {(copyNotice || copyError) && <p className={copyError ? "form-error" : "wallet-copy-notice"} role={copyError ? "alert" : "status"}>{copyError || copyNotice}</p>}
              {publicCertificate.hasPublicOriginalCertificate && !(verification === "valid" && hasCertificateTemplate(publicCertificate.courseCode)) && (
                <div className="certificate-preview-wrap">
                  <div className="preview-toolbar"><span>Original issued certificate</span></div>
                  <OriginalCertificatePreview certificateId={publicCertificate.certificateId} publicAccess />
                </div>
              )}
            </div>
          )}
        </section>
      )}
      <div className="portal-return-home"><a href="#">← Return to ZecurX Academy</a></div>
    </main>
  );
}
