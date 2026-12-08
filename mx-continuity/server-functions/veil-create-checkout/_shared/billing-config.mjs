// Approved three-package sandbox mapping. Billing remains fail-closed until all test prices, credentials and owner checks are configured.
export const TEST_BILLING_DEFAULTS = Object.freeze({
  origin:'https://theurbanmatrixlab.com',
  // Exact approved one-time sandbox setup prices; monthly care remains separate consent.
  prices:Object.freeze({
    basic_setup:'price_1UXffR2MIL5NQl5ifCTRYHC9',
    business_setup:'price_1UXffV2MIL5NQl5iOOQ3HHNJ',
    continuity_setup:'price_1UXffY2MIL5NQl5ifWy6YnaF'
  })
});
export function checkoutRuntimeConfig(getEnv) {
  return {
    mode:getEnv('MATRIX_BILLING_MODE') || 'disabled',
    // Off until the database migration and authenticated sandbox acceptance are complete.
    expiredRecovery:getEnv('MX_STRIPE_EXPIRED_RECOVERY') === 'enabled',
    origin:TEST_BILLING_DEFAULTS.origin,
    qaScope:Object.freeze({userId:'911c5136-591f-4493-b6c5-9a1d37d25a13',invoiceId:'e736a4b8-6422-4ac6-a929-e563cb93212d',tier:'basic_setup'}),
    prices:Object.freeze({
      basic_setup:getEnv('MX_STRIPE_TEST_PRICE_BASIC') || TEST_BILLING_DEFAULTS.prices.basic_setup,
      business_setup:getEnv('MX_STRIPE_TEST_PRICE_BUSINESS') || TEST_BILLING_DEFAULTS.prices.business_setup,
      continuity_setup:getEnv('MX_STRIPE_TEST_PRICE_CONTINUITY') || TEST_BILLING_DEFAULTS.prices.continuity_setup
    }),
    apiKey:getEnv('MATRIX_STRIPE_TEST_KEY'),
    webhookSecret:getEnv('MATRIX_STRIPE_TEST_WEBHOOK_SECRET')
  };
}
