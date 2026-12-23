# Changelog

All notable changes to `@amank-root/better-auth-razorpay`.

Current published version: **1.2.1** (npm). Entries **1.2.2–1.2.7** are merged on `main` and prepared for publication; 1.2.7 is the latest.

## [1.2.7] - 2026-12-23

### Fixed

- One-time order creation now links the new order to the caller's Razorpay customer by passing `customer_id`, so the owner can fetch, verify, capture, and refund it. Previously orders were created unlinked and the creator got 404s.
- If the caller has no Razorpay customer, order creation now creates and links one from the user's name/email instead of creating an unlinked order.
- Payment ownership can fall back to the payment's order `customer_id` for payments that do not carry a customer directly.
- `verify-payment` now requires ownership of both the order and the payment before verifying the signature.
- Order serialization includes `customer_id`.

### Added

- `create-order` accepts `customerType` (`user` or `organization`) and `customerId` to choose an allowed existing customer.

### Changed

- One-time orders for users without a customer now create/link a customer rather than creating an unlinked order. Organization orders require an organization customer.

### Tests

- Added owner/foreign order fetch, payment-through-order capture, and auto-customer tests. 251 tests passing; typecheck/build clean.

## [1.2.6] - 2026-12-23

### Fixed

- Subscription offer/pending-update endpoints now verify that the subscription belongs to the caller: link/delete offer, create add-on, pending-update read/cancel, and subscription invoices. Foreign/missing subscriptions return 404.
- `cancel pending update` is SERVER_ONLY.
- Foreign subscription invoices return 404 instead of an empty list.

### Tests

- Added cross-user subscription offer/add-on and pending-update/invoice coverage. 248 tests passing.

## [1.2.5] - 2026-12-23

### Changed

- High-risk merchant writes are SERVER_ONLY by default: payment capture/refund, transfer create/edit/reverse, refund edit, invoice writes, order/payment edit, customer/bank/token writes, and add-on/offer/item/plan writes (29 endpoints). Reads remain HTTP/session-accessible and ownership-checked.
- Documented exposure defaults and a migration note in the README.

### Added

- HTTP handler tests proving writes return 404 while reads return 200.

### Breaking

- Browser/direct HTTP callers of the newly SERVER_ONLY writes must move those calls to trusted server code (`auth.api.*`).

## [1.2.4] - 2026-12-23

### Fixed

- Order, refund, and transfer endpoints now enforce caller ownership. Transfers/refunds are scoped through their associated payment; list endpoints filter to the caller's customers; disallowed filters return 404.
- Fetch/edit order/refund and transfer operations verify ownership; get order/transfer and transfer list are protected.
- List query schemas accept an empty object (`{}`).

### Tests

- Added cross-tenant order/refund/transfer coverage and allow-owner cases.

## [1.2.3] - 2026-12-23

### Fixed

- Invoice and payment single-resource endpoints now enforce caller ownership; invoice/payment lists filter to the caller's customers; disallowed customer filters return 404.
- Capture/refund verify payment ownership; invoice creation rejects a non-owned customer.

### Tests

- Added cross-tenant invoice/payment coverage, including list filtering and own-resource access.

## [1.2.2] - 2026-12-23

### Fixed

- Customer endpoints (create/edit/fetch/list, bank accounts, tokens) now scope access to the authenticated user/org; foreign customers return 404.
- `createCustomer` is idempotent, links the Razorpay customer to the user/org, and rejects invalid customer scopes.

### Added

- `INVALID_CUSTOMER_SCOPE` error code.

### Tests

- Cross-tenant customer/bank/token coverage and idempotence/linking tests.
