# Contractor integration QA — December 9, 2026

Status: development only. No deployment, paid service activation, or public intake change.

## Verified evidence
- Actual Google Calendar free/busy request returned successfully from the connected business calendar, without any calendar mutation. The website server's OAuth credentials are not yet connected.
- Production Supabase read-only catalog query: `mx_company_calendar_events` and `veil_memberships` both have RLS enabled; anonymous SELECT and INSERT privileges are false for both.
- Production Security Advisor: one warning (leaked password protection disabled), 17 informational RLS-without-policy findings. Restricted tables must not receive broad policies simply to remove notices. Remediation: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- Existing `mx-current-mail` Edge Function active, uses Resend with server-secret authentication, queue lease, consent and live status guards. No delivery test performed this run. Outlook business mailbox identity verified.
- Contractor demo source blob `0680e8a4cd8355e1c0d822a3c9a631cd502a4edc` copied to local QA environment; computed Git blob hash matched exactly. Actual Chromium browser tests passed at widths 320, 360, 390, 430, 768, 1280 pixels. Checked overflow, question selection, request, consent, acknowledgment, duplicate blocking, unavailable slot, confirmation, reminder, opt-out, cancellation and reset; no JavaScript exceptions or external HTTP requests. Local in-memory document navigation, not a deployed origin, Safari or physical device. Prior 17 workflow logic checks also passed.
- Added source-only QA transports for OpenAI Responses, Google Calendar freeBusy, Resend and Twilio. No provider secrets committed. Contract test and branch-only browser workflow saved; CI run not confirmed. Transports are not connected to the demo UI or deployed as an endpoint. Provider acceptance is not delivery confirmation.

## Remaining release gates
1. Select and authorize AI provider (existing Smith.ai account or separately authorized API). Test real model or receptionist with synthetic questions, no customer data. No AI booking authority.
2. Authorize dedicated calendar OAuth/service identity. Confirm staff permissions, transactional slot reservation, concurrency and cancellation. Never expose the owner's private schedule to customers. The business calendar is not a customer calendar.
3. Connect QA email sender and prove actual receipt, bounce handling and durable idempotent queue integration. Keep current public mail release guards.
4. Authorize SMS sender, owner test destination, appropriate carrier registration, per-channel consent and STOP synchronization. Prove delivery and failure handling. No blind resend after ambiguous outcomes.
5. Run provider contract tests, actual authenticated integration and independent tenant isolation, mobile Safari and real-device QA, server-side authorization, rate limit, data retention, audit logging and rollback checks. Preserve owner MFA and all existing launch requirements.

Keep this work in the isolated development branch. Do not treat it as an approved product, package, production launch, or change to MX Visibility. No live booking, customer message, or AI provider call was made in this review.
