import { useState, type FormEvent } from "react";
import { courseSkills } from "./courseSkills";
import { courseTitles } from "../server/api/_prices";

type CertificateHistoryEntry = {
  action: "issued" | "revoked";
  at: string;
  actor: string;
  reason?: string;
};

type AdminCertificate = {
  certificateId: string;
  courseCode: string;
  courseTitle: string;
  name: string;
  email: string;
  issuedAt: string;
  issuedBy: string;
  expiresAt: string | null;
  verificationUrl: string;
  status: "valid" | "revoked" | "expired";
  skills: string[];
  history: CertificateHistoryEntry[];
  revocationReason: string | null;
};

type CertificatePage = { certificates: AdminCertificate[]; nextOffset: number | null };

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

export default function AdminCertificatePortal() {
  const [adminKey, setAdminKey] = useState("");
  const [courseCode, setCourseCode] = useState("zxCPEH");
  const [skills, setSkills] = useState<string[]>([...courseSkills.zxCPEH]);
  const [newSkill, setNewSkill] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [certificates, setCertificates] = useState<AdminCertificate[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const adminRequest = async (url: string, init?: RequestInit) => {
    const response = await fetch(url, {
      ...init,
      headers: { ...init?.headers, "x-admin-key": adminKey },
    });
    const payload = await response.json() as { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "The certificate administration request failed.");
    return payload;
  };

  const loadCertificates = async (offset = 0, append = false) => {
    if (!adminKey) {
      setError("Enter the administrator API key to load certificate records.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = await adminRequest(`/api/admin-certificates?offset=${offset}`) as CertificatePage;
      setCertificates((current) => append ? [...current, ...payload.certificates] : payload.certificates);
      setNextOffset(payload.nextOffset);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load certificate records.");
    } finally {
      setBusy(false);
    }
  };

  const issueCertificate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = await adminRequest("/api/admin-issue-certificate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseCode, name, email, skills, expiresAt: expiresAt || null }),
      }) as { certificateId: string; verificationUrl: string };
      setNotice(`Certificate ${payload.certificateId} issued successfully.`);
      setName("");
      setEmail("");
      await loadCertificates();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not issue the certificate.");
    } finally {
      setBusy(false);
    }
  };

  const revokeCertificate = async (certificate: AdminCertificate) => {
    const reason = window.prompt(`Optional reason for revoking ${certificate.certificateId}:`);
    if (reason === null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest("/api/admin-revoke-certificate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ certificateId: certificate.certificateId, reason }),
      });
      setNotice(`${certificate.certificateId} revoked.`);
      await loadCertificates();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not revoke the certificate.");
    } finally {
      setBusy(false);
    }
  };

  const updateSkill = (index: number, value: string) => {
    setSkills((current) => current.map((skill, skillIndex) => skillIndex === index ? value : skill));
  };

  return (
    <main className="portal-page admin-portal">
      <div className="portal-topline"><a href="#">← ZecurX Academy</a><span><i /> Administrator certificate management</span></div>
      <section className="admin-heading">
        <span className="portal-kicker">Authorized access</span>
        <h1>Certificate management.</h1>
        <p>Issue credentials with course-specific skill snapshots, review records, and manage certificate status.</p>
      </section>

      <section className="admin-auth-panel" aria-label="Administrator authentication">
        <label htmlFor="admin-api-key">Administrator API key</label>
        <input id="admin-api-key" type="password" autoComplete="current-password" value={adminKey} onChange={(event) => setAdminKey(event.target.value)} />
        <button className="portal-button portal-button-secondary" type="button" disabled={busy || !adminKey} onClick={() => void loadCertificates()}>
          {busy ? "Please wait…" : "Load certificate records"}
        </button>
        <small>The key is used in memory for authorized API requests and is not saved in browser storage.</small>
      </section>

      {error && <p className="admin-message admin-error" role="alert">{error}</p>}
      {notice && <p className="admin-message admin-success" role="status">{notice}</p>}

      <section className="admin-issue-panel">
        <div className="admin-section-heading">
          <span className="portal-kicker">New credential</span>
          <h2>Issue a certificate.</h2>
          <p>Course skills are loaded automatically. Review and adjust the snapshot before issuing.</p>
        </div>
        <form className="admin-issue-form" onSubmit={(event) => void issueCertificate(event)}>
          <label>Course
            <select value={courseCode} onChange={(event) => { setCourseCode(event.target.value); setSkills([...(courseSkills[event.target.value] ?? [])]); }}>
              {Object.keys(courseSkills).map((code) => <option key={code} value={code}>{courseTitles[code] ?? code} ({code})</option>)}
            </select>
          </label>
          <label>Student name<input required minLength={2} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
          <label>Registered email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label>
          <label>Expiration date <span className="admin-optional">(optional)</span><input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
          <fieldset className="admin-skills-editor">
            <legend>Skills gained snapshot</legend>
            {skills.map((skill, index) => (
              <div className="admin-skill-row" key={`skill-${index}`}>
                <input aria-label={`Skill ${index + 1}`} maxLength={80} value={skill} onChange={(event) => updateSkill(index, event.target.value)} />
                <button className="admin-remove-skill" type="button" aria-label={`Remove skill ${index + 1}`} onClick={() => setSkills((current) => current.filter((_, skillIndex) => skillIndex !== index))}>Remove</button>
              </div>
            ))}
            <div className="admin-add-skill">
              <input aria-label="Add a course skill" maxLength={80} value={newSkill} onChange={(event) => setNewSkill(event.target.value)} placeholder="Add another course skill" />
              <button type="button" className="portal-button portal-button-secondary" disabled={!newSkill.trim() || skills.length >= 12} onClick={() => { setSkills((current) => [...current, newSkill.trim()]); setNewSkill(""); }}>Add skill</button>
            </div>
            <small>Changes are stored as a certificate snapshot and will not alter the course catalogue.</small>
          </fieldset>
          <button className="portal-button portal-button-primary" type="submit" disabled={busy || !adminKey || skills.length === 0 || skills.some((skill) => !skill.trim())}>
            {busy ? "Please wait…" : "Issue certificate"}
          </button>
        </form>
      </section>

      <section className="admin-records-section">
        <div className="admin-section-heading">
          <span className="portal-kicker">Certificate records</span>
          <h2>Issued credentials.</h2>
          <p>Review status, course-specific skills, and issuance or revocation history.</p>
        </div>
        {certificates.length === 0 ? (
          <p className="admin-empty">Load records with an authorized administrator key.</p>
        ) : (
          <div className="admin-record-list">
            {certificates.map((certificate) => (
              <article className="admin-record-card" key={certificate.certificateId}>
                <div className="admin-record-top">
                  <div><span className={`wallet-status status-${certificate.status}`}>{certificate.status}</span><h3>{certificate.courseTitle}</h3><p>{certificate.name} · {certificate.email}</p></div>
                  <b>{certificate.certificateId}</b>
                </div>
                <dl><div><dt>Issued</dt><dd>{formatDate(certificate.issuedAt)}</dd></div><div><dt>Issuer</dt><dd>{certificate.issuedBy}</dd></div><div><dt>Expires</dt><dd>{certificate.expiresAt ? formatDate(certificate.expiresAt) : "No expiry"}</dd></div></dl>
                <div className="wallet-skills"><b>Skills gained</b><div>{certificate.skills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>
                <div className="admin-record-actions">
                  <a className="portal-button portal-button-secondary" href={certificate.verificationUrl} target="_blank" rel="noreferrer">View / print certificate</a>
                  {certificate.status === "valid" && <button className="portal-button portal-button-danger" type="button" disabled={busy} onClick={() => void revokeCertificate(certificate)}>Revoke</button>}
                  <details><summary>Issuance history ({certificate.history.length})</summary><ol>{certificate.history.map((entry, index) => <li key={`${entry.action}-${entry.at}-${index}`}><b>{entry.action}</b> · {formatDate(entry.at)} · {entry.actor}{entry.reason ? ` · ${entry.reason}` : ""}</li>)}</ol></details>
                </div>
              </article>
            ))}
          </div>
        )}
        {nextOffset !== null && <button className="portal-button portal-button-secondary admin-load-more" type="button" disabled={busy} onClick={() => void loadCertificates(nextOffset, true)}>Load more records</button>}
      </section>
    </main>
  );
}
