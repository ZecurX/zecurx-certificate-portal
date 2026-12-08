# ZecurX Certifications and Academy

Production-ready React and Vite implementation of the ZecurX Certifications and Academy page. The
project preserves the existing responsive design, animations, course content,
trainer profile, partner marquee, and interactive course pathfinder.

## Technology

- React 19
- TypeScript
- Vite 8
- Tailwind CSS 4 build integration
- Custom responsive CSS
- pnpm 10
- Node.js 22

The browser application is static, with Vercel serverless API routes for
catalogue, payment, review, enrollment, and certificate operations. Certificate
records use the configured Redis-compatible or PostgreSQL storage backend.

## Requirements

- [Node.js 22](https://nodejs.org/)
- [pnpm 10](https://pnpm.io/installation)
- Git, for source control and GitHub deployment

## Run locally on Windows PowerShell

From the folder containing `package.json`:

```powershell
# Confirm Node.js is installed.
node --version

# Enable Corepack and install the pnpm version declared by this project.
corepack enable
corepack prepare pnpm@10.34.3 --activate

# Install the exact dependency versions from pnpm-lock.yaml.
pnpm install --no-frozen-lockfile

# Start the local Vite development server.
pnpm dev
```

Open the URL printed by Vite, normally `http://localhost:5173`.

To verify and preview the production build:

```powershell
pnpm check
pnpm preview
```

`pnpm check` runs TypeScript validation and then creates the production output
in `dist/`.

## Environment variables

Razorpay payments need `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (see `.env.example`).
Do not add secrets to source control.

The Figma Make preview environment may provide `FIGMA_PUBLIC_URL`,
`FIGMA_DEV_SERVER_HOST`, and `PORT` automatically. These are platform-managed
preview values and are not needed on Vercel or for ordinary local development.

## Deploy with GitHub and Vercel

### 1. Create a GitHub repository

Create an empty repository in GitHub without adding a README, license, or
`.gitignore`. Then run the following commands in PowerShell from this project:

```powershell
git init
git add .
git commit -m "Add ZecurX Certifications and Academy website"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

If this folder is already a Git repository, skip `git init`. If it already has
the correct `origin`, skip `git remote add origin`.

### 2. Import into Vercel

1. Sign in to Vercel and choose **Add New → Project**.
2. Import the GitHub repository.
3. Vercel should detect **Vite** from `vercel.json`.
4. Confirm these settings:
   - Install command: `pnpm install --frozen-lockfile`
   - Build command: `pnpm run build`
   - Output directory: `dist`
5. Add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as environment variables.
6. Select **Deploy**.

Every later push to `main` creates a new production deployment. Pull requests
and other branches receive Vercel preview deployments when Git integration is
enabled.

### Optional: deploy with the Vercel CLI

```powershell
pnpm dlx vercel
pnpm dlx vercel --prod
```

Follow the prompts to link the local folder to a Vercel project. No framework
override or environment variables are needed.

## Project structure

```text
.
├── .env.example
├── .figma/
│   └── make/
│       ├── analyze-routes
│       ├── deploy
│       ├── deploy-preview
│       ├── dev
│       ├── dev.json
│       ├── format
│       ├── install
│       ├── langserver
│       └── site.json
├── .gitignore
├── .mise.toml
├── AGENTS.md
├── CLAUDE.md
├── index.html
├── package.json
├── pnpm-lock.yaml
├── public/
│   ├── assets/
│   │   ├── cyber-operations.jpg
│   │   ├── partner-brindavan.png
│   │   ├── partner-dhanwantari.png
│   │   ├── partner-iibs.png
│   │   ├── partner-kgi.png
│   │   ├── partner-mount-carmel.png
│   │   ├── partner-msrcasc.png
│   │   ├── partner-presidency.png
│   │   ├── partner-ramaiah.png
│   │   ├── partner-ribs.png
│   │   ├── partner-sapthagiri.png
│   │   ├── partner-st-pauls.png
│   │   ├── partner-yenepoya.png
│   │   ├── trainer-profile.png
│   │   ├── zecurx-icon.png
│   │   ├── zecurx-wordmark.png
│   │   ├── zxCCE.png
│   │   ├── zxCCF.png
│   │   ├── zxCCP.png
│   │   ├── zxCFD.png
│   │   ├── zxCPEH.png
│   │   ├── zxCPPT.png
│   │   └── zxGAIP.png
│   └── favicon.svg
├── src/
│   ├── App.tsx
│   ├── index.css
│   ├── main.tsx
│   └── vite-env.d.ts
├── tsconfig.json
├── vercel.json
└── vite.config.ts
```

Generated folders such as `node_modules/`, `dist/`, and `.vercel/` are omitted
from source control and from the downloadable source archive.

## Assets and external connections

All logos, course marks, partner marks, the trainer photograph, and the hero
photograph are included under `public/assets/`.

At runtime, the site only makes these external connections:

- Google Fonts for DM Sans and Sora.
- Official partner websites and ZecurX contact pages when a visitor follows an
  external link.
- The photographer's Unsplash profile when the photo credit is selected.

No credentials are needed for these links. If Google Fonts is unavailable, the
CSS falls back to the browser's sans-serif font.

## Current limitations

- Course enrollment and team-training actions link to the existing ZecurX
  website rather than an in-project checkout or CRM.
- Course, trainer, and partner content is source-controlled and does not have a
  CMS or administrator dashboard.
- The browser client is built with Vite; backend operations run through the
  existing Vercel serverless API routes.


## Payments (Razorpay)

Routes (hash based, so no server rewrites are needed):

| URL | Page |
| --- | --- |
| `/` | Home and course cards |
| `/#/course/<code>` | Course overview, enroll card, ratings and comments (last) |
| `/#/checkout/<code>` | Checkout page with order summary and No Refund Policy acceptance |
| `/#/refund-policy` | No Refund Policy |

Backend (Vercel serverless functions in `api/`):

- `POST /api/create-order` validates the course and policy acceptance, takes the price from `api/_prices.ts`, and creates a Razorpay order.
- `POST /api/verify-payment` verifies the Razorpay signature and fetches the payment status.
- `POST /api/razorpay-webhook` receives Razorpay's server-to-server events (`order.paid`, `payment.captured`, `payment.failed`), verifies the signature on the raw body, and records the enrollment even if the buyer closed the tab. Needs `RAZORPAY_WEBHOOK_SECRET`.
- `api/_enroll.ts` is the one place to save enrollments and send emails; both flows call it, so key it by payment ID to avoid duplicates.

Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in Vercel (see `.env.example`). Run locally with `vercel dev` so `/api` works.


## Verified reviews (certificate holders only)

Only learners who received a ZecurX certificate can post a review.

1. A learner pays (stored by `api/_enroll.ts`) or joins through an institution.
2. When they complete the course, issue their certificate ID (admin only):

```bash
curl -X POST https://YOUR-DOMAIN/api/admin-issue-certificate \
  -H "x-admin-key: $ADMIN_API_KEY" -H "Content-Type: application/json" \
  -d '{"courseCode":"zxCPEH","name":"Ananya Rao","email":"ananya@example.com"}'
```

3. Send the returned `certificateId` to the learner with their certificate.
4. On the course page they enter the certificate ID and the same email. The server checks both against the course, allows one review per certificate, and limits attempts per IP.

List recent paid enrollments (admin only): `curl -H "x-admin-key: $ADMIN_API_KEY" https://YOUR-DOMAIN/api/admin-enrollments`

## Certificate verification portal

- Routes: `/#/verify` opens the verification portal, `/#/verify/<CERTIFICATE_ID>` opens an individual public record, `/#/my-certificates` opens the student wallet, and `/#/admin/certificates` opens certificate administration.
- Course-specific skills are shared from `src/courseSkills.ts` by the Academy and issuance API. At issuance, the administrator can review and edit the selected course's skills; the final list is stored as a snapshot in the certificate record.
- `POST /api/admin-issue-certificate` requires the `x-admin-key` header and accepts `courseCode`, `name`, `email`, optional `skills`, optional `expiresAt` (`YYYY-MM-DD`), and an optional original file object `{fileName,mimeType,base64,publiclyViewable}`. Only PDF, PNG, and JPEG files up to 3 MB are accepted; original bytes remain server-side in the certificate record.
- `GET /api/verify-certificate?id=<CERTIFICATE_ID>&name=<CANDIDATE_NAME>` requires both values and returns a public record only when they match the same stored certificate. It includes completion and certificate status, but never returns email addresses, payment IDs, or file contents. A public original preview/download is available only when an original file is stored and `publiclyViewable` is true.
- `POST /api/certificate-access` with `{"action":"request-code","certificateId":"...","candidateName":"...","email":"..."}` validates all three values against one certificate record, then sends a six-digit OTP through Resend. Codes expire in five minutes; the wallet shows the expiry countdown and supports resend, while IP/email request limits and per-code verification limits apply. `{"action":"verify-code","challengeId":"...","code":"..."}` returns a short-lived wallet token (15 minutes) only after successful OTP verification. The file endpoint requires that token and limits access to certificates in that wallet.
- Private access requires `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, plus the existing Redis-compatible or PostgreSQL certificate storage configuration. If storage or email delivery is unavailable, the API reports an error instead of simulating a code.
- `GET /api/admin-certificates?offset=0` lists certificate records for authorized administrators. `POST /api/admin-revoke-certificate` accepts a `certificateId` and optional revocation `reason`; both require the `x-admin-key` header. Issuance and revocation timestamps and actors are stored in the certificate history and audit list.
- The admin page holds the API key only in component memory. Configure `ADMIN_API_KEY` and the existing Redis-compatible certificate storage on the server; never put the key in frontend environment variables or source code.
- The issuance API does not send certificates by email automatically; the issuer must securely deliver the certificate ID or verification link. The student portal uses OTP email verification for wallet access.
- The portal displays only an original file actually stored on the certificate record; it no longer renders a generated design as an issued certificate. Existing records without stored originals have no preview or download action.
- The wallet provides status filters, certificate detail views, copy/share actions, and an explicit Lock wallet action. Add to LinkedIn opens LinkedIn's native certification form with the credential name, issue date, ID, and public verification URL; set the optional public `VITE_LINKEDIN_ORGANIZATION_ID` to preselect ZecurX. Students must review and confirm the addition on LinkedIn; it is never published automatically. LinkedIn sharing opens LinkedIn's share flow with the public verification URL.
- Revocation and expiry are reflected in public verification while the certificate's QR URL remains stable. Public records do not contain email addresses or payment information.
- Data-source limitation: this repository's Hetzner Academy API is a draft, not deployed, and currently exposes only the public course catalogue. No student/completion tables or original-file service are mapped here. The current verification backend reads the app's certificate records; completion is recorded by the admin-only issuance workflow (legacy issued records are treated as completed). Connecting independent LMS completion records requires the actual schema/API mapping and deployment configuration.


## Review approval emails

New reviews are held until you approve them from an email, sent through Resend.

1. Resend -> API Keys -> create a server-side API key and store it as `RESEND_API_KEY`.
2. Resend -> Domains: verify the domain used for the sender address. Set `RESEND_FROM_EMAIL` to a sender on that domain, e.g. `ZecurX Reviews <reviews@yourdomain.com>`.
3. In Vercel -> Project -> Settings -> Environment Variables add:
   - `RESEND_API_KEY` = the key from step 1
   - `RESEND_FROM_EMAIL` = the sender from step 2
   - `REVIEW_NOTIFY_EMAIL` = the inbox that should receive approval requests
   - `ADMIN_API_KEY` = any random string of 16+ characters (signs the approve/reject links)
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (storage, already needed for reviews)
   - Optional: `SITE_URL` (https://yourdomain.com)
4. Redeploy.

The email contains **Review & approve** and **Reject** buttons. You do not add those links yourself: the server creates them for every review.

The `/api` routes only exist on Vercel. `pnpm dev` (plain Vite) cannot run them, so test reviews, coupons, payments, certificate verification, and wallet OTP with `vercel dev` or on a deployed preview.


## Ethereum blockchain certificate verification

The certificate portal now includes a Sepolia-first Ethereum registry. See [`blockchain/README.md`](blockchain/README.md) for the contract deployment steps, server environment variables, API behavior, and production checklist. The registry stores certificate fingerprints and status only; learner personal data and original certificate files remain off-chain. Ethereum integration requires the server-side Sepolia RPC, deployed contract address, and dedicated issuer wallet to be configured before issuance, revocation, and verification can complete.
