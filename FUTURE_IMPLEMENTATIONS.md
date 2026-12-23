# Future Implementations

Proposals and roadmap items, not implemented unless explicitly marked. Current code is 1.2.7 on `main` (merged, not yet published).

## Multi-merchant / marketplace (highest priority)

**Gap:** one plugin instance/config currently maps to one Razorpay account/merchant. There is no merchant tenant switch, per-merchant key routing, or cross-merchant isolation.

**Proposed shape**

- Merchant registry/tenant table: merchant id, name/status, Razorpay key id/secret (encrypted at rest), webhook secret, account/regional settings, and metadata.
- Request context resolves the merchant from an authenticated claim, server-side route/tenant, or explicit server configuration. Never trust a client-supplied merchant id alone; validate it against the caller's role/tenant.
- Per-merchant data isolation: every customer/order/payment/invoice/transfer/refund query includes merchant and owner scopes. Cross-merchant or foreign resources return 404; IDs should be validated/prefixed where practical.
- Architecture choice: per-merchant Better Auth plugin instances/connections, or a merchant-aware core with a resolved client. Decide based on auth/DB topology and latency; do not fan out to every merchant per request.
- Credential management: encrypted secrets, rotation, separation of environments, no secrets in logs/errors, and clear key-compromise blast radius.
- Webhook routing: verify with the merchant's webhook secret, route events to the right merchant/tenant, and keep idempotency/replay handling.
- Roles/permissions: merchant owner/admin/access, platform admin, audit logs, and SERVER_ONLY merchant writes. Define whether the platform or the merchant is merchant of record, especially for commissions/marketplace payouts.
- Rollout: keep single-merchant mode as default; add an opt-in multi-merchant mode; plan data migration and per-merchant onboarding/verification.
- Testing: integration matrix across merchants, IDOR/cross-merchant tests, webhook routing, key rotation, and failure/timeout behavior.

**Open questions**

- Is each seller a separate Razorpay account, or one platform account with sub-accounts?
- Who is merchant of record, and who receives/settles payouts?
- Single multi-tenant app or separate apps/instances per merchant?
- Should merchants be Better Auth organizations, separate tenant records, or both?
- What latency/RPS budget per merchant, and how should rate limits/caching be scoped?

## Other candidate features

- **Guest checkout / anonymous customers:** optional customer creation without a full Better Auth user, then link to a later account; conflicts with the current authenticated-user/org model, so define the flow and ownership migration.
- **Settlement/payout reconciliation:** transfers and settlement holds are partly exposed; add settlement/payout listing, balance/ledger views, reconciliation exports, and transfer-to-settlement reporting if needed.
- **Configurable exposure policy:** allow environments/developers to opt specific SERVER_ONLY writes back into HTTP with explicit guards, while keeping the secure default; audit every override.
- **Subscription plan gaps:** review/proration, coupons/discounts, seat upgrade/downgrade flows, trial conversions, and invoice/document options; implement only after confirming current behavior.
- **Merchant admin/role layer:** a first-class merchant/admin role, permissions, audit trail, and operations console if the product needs one beyond customer/org ownership.
- **Performance/rate limiting:** per-merchant clients/caches, pagination/batching, and request coalescing; avoid a single shared upstream client becoming a bottleneck for many merchants.
- **Observability/docs/testing:** structured logs/metrics per merchant, clearer error-code docs, multi-merchant/IDOR/fuzz tests, and an architecture/onboarding guide.

## Design constraints

- Security: every merchant-scoped operation must resolve merchant + owner before touching Razorpay; foreign/missing returns 404.
- Credentials: encrypt merchant keys/secret, support rotation, and never log them.
- Scale: per-merchant clients/caches and bounded fan-out; a single global client may be a bottleneck.
- Migration: single-merchant behavior must remain the default and stay compatible.
