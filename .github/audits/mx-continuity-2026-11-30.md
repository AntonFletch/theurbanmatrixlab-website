# MX Continuity verification — November 30, 2026 (America/Denver)

Scope: MX Continuity and required UMX parent routing only. This record is not launch approval.

## Fixed and verified
- Removed the obsolete requirement that Turnstile's public site key be empty from the deployed backend smoke workflow. Intake, checkout and prelaunch lock checks remain required.
- Fix: https://github.com/AntonFletch/theurbanmatrixlab-website/commit/043a39a652ef582450f3de20ff9516981b4ea5b6
- Independent GitHub Actions run passed: https://github.com/AntonFletch/theurbanmatrixlab-website/actions/runs/46584419785
- The same smoke script passed locally against deployed endpoints: inquiry 503 intake_paused; support 503 prelaunch; checkout 401; invalid Stripe signature 400.
- Six private tables rejected anonymous reads (401); three staff RPCs rejected anonymous execution (401).
- All six repository verification scripts passed. Static verification: 14 pages, 28 required assets, 364 references. Inquiry, support, checkout and webhook successes in these scripts are simulated, not real customer delivery/payment results.
- 30 selected public navigation URLs returned 200 using curl GET with redirects. No confirmed HTTP failures in this set. This does not establish full visual or accessibility acceptance.
- Current deployed intake configuration has a nonempty public Turnstile site key. Browser challenge completion and secret-key correctness were not proven.
- Stripe TEST account acct_1UJOac2MIL5NQl5i exposes all three active one-time package prices, matching deployed checkout defaults: Basic price_1UXffR2MIL5NQl5ifCTRYHC9 (8900 USD cents), Business price_1UXffV2MIL5NQl5iOOQ3HHNJ (19900), Continuity price_1UXffY2MIL5NQl5ifWy6YnaF (40000).
- TEST webhook we_1UWJNK2MIL5NQl5ioAPFAOba is enabled at the deployed veil-stripe-webhook URL for all six implemented event types. Configuration is verified; successful signed package processing is not.
- Supabase project is ACTIVE_HEALTHY; health advisor returned no lints.
- Last seven days: 2016 inspection-processing jobs, four website-checkup jobs and seven recovery jobs succeeded. No monitor targets exist; zero client inspection records in latest snapshot. Scheduler success is not proof of customer maintenance coverage.
- Latest snapshot 91d453e4-5467-4e7b-94ee-77b26032ebaa, 2026-11-30 10:15 UTC, v5, 18 tables: checksum, staging counts and synthetic fixture passed. This is same-database recovery only.

## Outstanding release requirements
- Intake/support/customer email: real-origin Turnstile submission, saved inquiry/ticket, owner notification and customer receipt need end-to-end verification. Public handlers remain paused; receipt setting disabled; receipt queue empty.
- Payments: three package test checkout sessions found were expired/unpaid. No setup checkout records exist in Supabase; two historical checkout events were ignored. Actual authenticated package checkout, signed webhook, reconciliation and refund tests are not passed.
- Full disaster recovery: not passed. Existing Controlled Test project mnhhxjmpasmywgnzffmn is healthy but has no public/app_private application tables or Edge Functions. No complete independent restore of database, Auth, Storage, secrets, providers, jobs and login was performed in this review.
- Security: leaked-password protection remains disabled. Password authentication remains in source. Do not mark the warning resolved merely because an email-link option also exists.
- Performance: scoped advisor findings include unindexed foreign keys and per-row auth evaluation / multiple permissive policy warnings. These were not silently rewritten in this review.
- Mobile/accessibility: physical-device, screen-reader and manual contrast/touch-target acceptance not newly verified.
- Legal/registration: no fresh documentary verification of required business-name and local authorization was obtained; no filing or owner-held exemption was submitted.
- Final acceptance: this work request authorizes fixes/checks; it is not evidence of owner acceptance of unresolved launch requirements. No final passed-gate owner sign-off recorded here.
- Production intake, receipts, checkout and indexing remain locked. No new subscription, paid plan, customer charge, or external email was sent.

## Checked routes
- https://theurbanmatrixlab.com/ → 200 https://theurbanmatrixlab.com/
- https://theurbanmatrixlab.com/mx-continuity/ → 200 https://theurbanmatrixlab.com/mx-continuity/
- https://theurbanmatrixlab.com/mx-continuity/404.html → 200 https://theurbanmatrixlab.com/mx-continuity/404
- https://theurbanmatrixlab.com/mx-continuity/about.html → 200 https://theurbanmatrixlab.com/mx-continuity/about
- https://theurbanmatrixlab.com/mx-continuity/add-ons.html → 200 https://theurbanmatrixlab.com/mx-continuity/add-ons
- https://theurbanmatrixlab.com/mx-continuity/app/ → 200 https://theurbanmatrixlab.com/mx-continuity/app/
- https://theurbanmatrixlab.com/mx-continuity/app/index.html → 200 https://theurbanmatrixlab.com/mx-continuity/app/
- https://theurbanmatrixlab.com/mx-continuity/app/portal.css → 200 https://theurbanmatrixlab.com/mx-continuity/app/portal.css
- https://theurbanmatrixlab.com/mx-continuity/assets/mx-favicon.svg → 200 https://theurbanmatrixlab.com/mx-continuity/assets/mx-favicon.svg
- https://theurbanmatrixlab.com/mx-continuity/assets/style.css → 200 https://theurbanmatrixlab.com/mx-continuity/assets/style.css
- https://theurbanmatrixlab.com/mx-continuity/calendar/ → 200 https://theurbanmatrixlab.com/mx-continuity/calendar/
- https://theurbanmatrixlab.com/mx-continuity/cancellation.html → 200 https://theurbanmatrixlab.com/mx-continuity/cancellation
- https://theurbanmatrixlab.com/mx-continuity/change-order.html → 200 https://theurbanmatrixlab.com/mx-continuity/change-order
- https://theurbanmatrixlab.com/mx-continuity/contact.html → 200 https://theurbanmatrixlab.com/mx-continuity/contact
- https://theurbanmatrixlab.com/mx-continuity/contact.html?package=basic → 200 https://theurbanmatrixlab.com/mx-continuity/contact?package=basic
- https://theurbanmatrixlab.com/mx-continuity/contact.html?package=business → 200 https://theurbanmatrixlab.com/mx-continuity/contact?package=business
- https://theurbanmatrixlab.com/mx-continuity/contact.html?package=continuity → 200 https://theurbanmatrixlab.com/mx-continuity/contact?package=continuity
- https://theurbanmatrixlab.com/mx-continuity/index.html → 200 https://theurbanmatrixlab.com/mx-continuity/
- https://theurbanmatrixlab.com/mx-continuity/live/ → 200 https://theurbanmatrixlab.com/mx-continuity/live/
- https://theurbanmatrixlab.com/mx-continuity/live/index.html → 200 https://theurbanmatrixlab.com/mx-continuity/live/
- https://theurbanmatrixlab.com/mx-continuity/live/live.css → 200 https://theurbanmatrixlab.com/mx-continuity/live/live.css
- https://theurbanmatrixlab.com/mx-continuity/monthly-care-authorization.html → 200 https://theurbanmatrixlab.com/mx-continuity/monthly-care-authorization
- https://theurbanmatrixlab.com/mx-continuity/ownership.html → 200 https://theurbanmatrixlab.com/mx-continuity/ownership
- https://theurbanmatrixlab.com/mx-continuity/privacy.html → 200 https://theurbanmatrixlab.com/mx-continuity/privacy
- https://theurbanmatrixlab.com/mx-continuity/project-order.html → 200 https://theurbanmatrixlab.com/mx-continuity/project-order
- https://theurbanmatrixlab.com/mx-continuity/refunds.html → 200 https://theurbanmatrixlab.com/mx-continuity/refunds
- https://theurbanmatrixlab.com/mx-continuity/site.webmanifest → 200 https://theurbanmatrixlab.com/mx-continuity/site.webmanifest
- https://theurbanmatrixlab.com/mx-continuity/support.html → 200 https://theurbanmatrixlab.com/mx-continuity/support
- https://theurbanmatrixlab.com/mx-continuity/terms.html → 200 https://theurbanmatrixlab.com/mx-continuity/terms
- https://www.theurbanmatrixlab.com/ → 200 https://theurbanmatrixlab.com/

## Next verification steps
1. Complete controlled real-origin intake/support and owner/customer mailbox delivery testing without opening public intake.
2. Complete authenticated sandbox checkout, webhook reconciliation and refund testing for each of the three packages.

Source tracker: https://github.com/AntonFletch/theurbanmatrixlab-website/issues/4
Database evidence: https://supabase.com/dashboard/project/xdaxbueyftyljsrhabpx
Test Stripe configuration: https://dashboard.stripe.com/test/prices
