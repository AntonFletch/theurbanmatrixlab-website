"use strict";
// Public ticketing stays closed until the backend accepts requests. QA requires its own authenticated endpoint.
window.MX_SUPPORT_CONFIG=Object.freeze({
  enabled:false,
  qaEnabled:true,
  allowedOrigin:"https://theurbanmatrixlab.com",
  supabaseUrl:"https://xdaxbueyftyljsrhabpx.supabase.co",
  publishableKey:"sb_publishable_eZ5ydFnC0SESdeT9Up_-0A_Mez9ljvZ",
  turnstileSiteKey:"0x4AAAAAAGRQUZkjQdQEjfjj",
  fallbackEmail:"TheUrbanMatrixLab@outlook.com"
});
