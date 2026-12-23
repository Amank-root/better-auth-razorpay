import { createAuthMiddleware } from "@better-auth/core/api";
import type { GenericEndpointContext } from "@better-auth/core";
import { sessionMiddleware } from "better-auth/api";
import type { User } from "@better-auth/core/db";
import type { Organization } from "better-auth/plugins/organization";
import { RAZORPAY_ERROR_CODES } from "./error-codes";
import type {
  AuthorizeReferenceAction,
  CustomerType,
  RazorpayCtxSession,
  RazorpayOptions,
  Subscription,
  SubscriptionOptions,
  WithRazorpayCustomerId,
} from "./types";
import { createAPIError } from "./utils";

export const razorpaySessionMiddleware = createAuthMiddleware(
  {
    use: [sessionMiddleware],
  },
  async (ctx) => {
    const session = ctx.context.session as RazorpayCtxSession;
    return {
      session,
    };
  },
);

// ─── Customer ownership ──────────────────────────────────────────────────────

type CustomerAccessOptions = {
  /**
   * Which actor's customer namespace the caller is operating in. Defaults to
   * the end user; organization scopes are only allowed when the organization
   * integration is enabled.
   */
  customerType?: CustomerType | undefined;
  organizationEnabled?: boolean | undefined;
  subscriptionEnabled?: boolean | undefined;
};

/**
 * Return every Razorpay customer ID the caller is allowed to access.
 *
 * A user may access their own customer plus any customer attached to one of
 * their subscriptions (the customer ID is not always written back to the user
 * record). Organization scopes resolve to the active organization's customer
 * and require the caller to be a member of it.
 */
export async function getActorCustomerIds(
  ctx: GenericEndpointContext,
  options: CustomerAccessOptions = {},
): Promise<string[]> {
  const session = ctx.context.session as RazorpayCtxSession | null;
  if (!session?.user) return [];

  const customerType = options.customerType ?? "user";
  const customerIds = new Set<string>();

  if (customerType === "organization") {
    const organizationId = session.session.activeOrganizationId;
    if (!organizationId || !options.organizationEnabled) return [];

    const membership = await ctx.context.adapter.findOne({
      model: "organizationMember",
      where: [
        { field: "organizationId", value: organizationId },
        { field: "userId", value: session.user.id },
      ],
    });
    if (!membership) return [];

    const organization = await ctx.context.adapter.findOne<
      Organization & WithRazorpayCustomerId
    >({
      model: "organization",
      where: [{ field: "id", value: organizationId }],
    });
    if (organization?.razorpayCustomerId) {
      customerIds.add(organization.razorpayCustomerId);
    }
  } else {
    const user = await ctx.context.adapter.findOne<
      User & WithRazorpayCustomerId
    >({
      model: "user",
      where: [{ field: "id", value: session.user.id }],
    });
    if (user?.razorpayCustomerId) {
      customerIds.add(user.razorpayCustomerId);
    }
  }

  if (options.subscriptionEnabled) {
    const referenceId =
      customerType === "organization"
        ? session.session.activeOrganizationId
        : session.user.id;

    if (referenceId) {
      const subscriptions = await ctx.context.adapter.findMany<Subscription>({
        model: "subscription",
        where: [{ field: "referenceId", value: referenceId }],
      });
      for (const subscription of subscriptions) {
        if (subscription.razorpayCustomerId) {
          customerIds.add(subscription.razorpayCustomerId);
        }
      }
    }
  }

  return [...customerIds];
}

/**
 * Throw a not-found error when the requested Razorpay customer does not belong
 * to the caller. Returning 404 (rather than 403) avoids confirming whether a
 * customer ID exists on the merchant account.
 */
export async function assertCustomerAccess(
  ctx: GenericEndpointContext,
  customerId: string,
  options: CustomerAccessOptions = {},
): Promise<void> {
  const customerIds = await getActorCustomerIds(ctx, options);
  if (!customerIds.includes(customerId)) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.CUSTOMER_NOT_FOUND);
  }
}

/**
 * Persist a newly created customer on the caller's user/org record so the rest
 * of the customer endpoints can manage it.
 */
export async function linkActorCustomer(
  ctx: GenericEndpointContext,
  customerId: string,
  options: CustomerAccessOptions,
): Promise<void> {
  const session = ctx.context.session as RazorpayCtxSession | null;
  if (!session?.user) return;

  if (options.customerType === "organization") {
    const organizationId = session.session.activeOrganizationId;
    if (!organizationId) return;
    await ctx.context.adapter.update({
      model: "organization",
      update: { razorpayCustomerId: customerId },
      where: [{ field: "id", value: organizationId }],
    });
    return;
  }

  await ctx.context.adapter.update({
    model: "user",
    update: { razorpayCustomerId: customerId },
    where: [{ field: "id", value: session.user.id }],
  });
}

// ─── Invoice / payment / order ownership ─────────────────────────────────────

export function getCustomerAccessOptions(
  options: RazorpayOptions,
  customerType: CustomerType = "user",
): CustomerAccessOptions {
  return {
    customerType,
    organizationEnabled: !!options.organization?.enabled,
    subscriptionEnabled: !!options.subscription?.enabled,
  };
}

export async function getAllowedCustomerIds(
  ctx: GenericEndpointContext,
  options: RazorpayOptions,
  customerType: CustomerType = "user",
): Promise<Set<string>> {
  return new Set(
    await getActorCustomerIds(ctx, getCustomerAccessOptions(options, customerType)),
  );
}

export async function getAllowedCustomerIdsUnion(
  ctx: GenericEndpointContext,
  options: RazorpayOptions,
): Promise<Set<string>> {
  const [userIds, organizationIds] = await Promise.all([
    getAllowedCustomerIds(ctx, options, "user"),
    getAllowedCustomerIds(ctx, options, "organization"),
  ]);
  return new Set([...userIds, ...organizationIds]);
}

/**
 * Fetch a Razorpay entity and verify that it belongs to one of the caller's
 * customers. Invoices and payments carry the owning customer ID, so this works
 * without a local mapping. Missing and foreign resources both return 404 so we
 * do not leak whether an ID exists.
 */
export async function assertCustomerOwnedEntity<
  T extends { customer_id?: string | null },
>(
  ctx: GenericEndpointContext,
  options: RazorpayOptions,
  resourceId: string,
  fetchResource: (resourceId: string) => Promise<T>,
  notFoundCode: string,
  customerType: CustomerType | "any" = "any",
): Promise<T> {
  const customerIds =
    customerType === "any"
      ? await getAllowedCustomerIdsUnion(ctx, options)
      : await getAllowedCustomerIds(ctx, options, customerType);

  let resource: T;
  try {
    resource = await fetchResource(resourceId);
  } catch {
    throw createAPIError("NOT_FOUND", notFoundCode);
  }

  if (!resource?.customer_id || !customerIds.has(resource.customer_id)) {
    throw createAPIError("NOT_FOUND", notFoundCode);
  }

  return resource;
}

export function assertInvoiceAccess(
  ctx: GenericEndpointContext,
  invoiceId: string,
  options: RazorpayOptions,
): Promise<any> {
  return assertCustomerOwnedEntity(
    ctx,
    options,
    invoiceId,
    (id) => (options.razorpayClient!.invoices as any).fetch(id),
    RAZORPAY_ERROR_CODES.INVOICE_NOT_FOUND,
  );
}

export async function assertPaymentAccess(
  ctx: GenericEndpointContext,
  paymentId: string,
  options: RazorpayOptions,
): Promise<any> {
  const customerIds = await getAllowedCustomerIdsUnion(ctx, options);

  let payment: any;
  try {
    payment = await (options.razorpayClient!.payments as any).fetch(paymentId);
  } catch {
    throw createAPIError(
      "NOT_FOUND",
      RAZORPAY_ERROR_CODES.PAYMENT_NOT_FOUND,
    );
  }

  let customerId = payment?.customer_id;
  if (!customerId && payment?.order_id) {
    try {
      const order = await (options.razorpayClient!.orders as any).fetch(
        payment.order_id,
      );
      customerId = order?.customer_id;
    } catch {
      // Missing/failed order lookup means the payment is not owned.
    }
  }

  if (!customerId || !customerIds.has(customerId)) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.PAYMENT_NOT_FOUND);
  }

  return payment;
}

export function assertOrderAccess(
  ctx: GenericEndpointContext,
  orderId: string,
  options: RazorpayOptions,
): Promise<any> {
  return assertCustomerOwnedEntity(
    ctx,
    options,
    orderId,
    (id) => (options.razorpayClient!.orders as any).fetch(id),
    RAZORPAY_ERROR_CODES.ORDER_NOT_FOUND,
  );
}

export async function assertSubscriptionAccess(
  ctx: GenericEndpointContext,
  subscriptionId: string,
  options: RazorpayOptions,
): Promise<any> {
  let subscription: any;
  try {
    subscription = await (options.razorpayClient!.subscriptions as any).fetch(
      subscriptionId,
    );
  } catch {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.SUBSCRIPTION_NOT_FOUND);
  }

  const customerId = subscription?.customer_id;
  if (!customerId) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.SUBSCRIPTION_NOT_FOUND);
  }

  const [userIds, organizationIds] = await Promise.all([
    getActorCustomerIds(ctx, getCustomerAccessOptions(options, "user")),
    getActorCustomerIds(ctx, getCustomerAccessOptions(options, "organization")),
  ]);
  const allowed = new Set([...userIds, ...organizationIds]);

  if (!allowed.has(customerId)) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.SUBSCRIPTION_NOT_FOUND);
  }

  return subscription;
}

export function filterOwnedCustomerRecords<T extends { customer_id?: string | null }>(
  items: T[],
  customerIds: Set<string>,
): T[] {
  return items.filter(
    (item) => !!item.customer_id && customerIds.has(item.customer_id),
  );
}

/**
 * Check whether a Razorpay payment or order belongs to one of the caller's
 * customers. Used for refunds (which only carry a payment_id) and transfers
 * (whose source may be a payment or an order).
 */
export async function isOwnedReference(
  ctx: GenericEndpointContext,
  options: RazorpayOptions,
  referenceId: string,
): Promise<boolean> {
  const customerIds = new Set(
    await getActorCustomerIds(ctx, getCustomerAccessOptions(options)),
  );

  if (referenceId.startsWith("pay_")) {
    try {
      const payment = await (options.razorpayClient!.payments as any).fetch(
        referenceId,
      );
      return !!payment?.customer_id && customerIds.has(payment.customer_id);
    } catch {
      return false;
    }
  }

  if (referenceId.startsWith("order_")) {
    try {
      const order = await (options.razorpayClient!.orders as any).fetch(
        referenceId,
      );
      return !!order?.customer_id && customerIds.has(order.customer_id);
    } catch {
      return false;
    }
  }

  return false;
}

export async function assertRefundAccess(
  ctx: GenericEndpointContext,
  refundId: string,
  options: RazorpayOptions,
): Promise<any> {
  let refund: any;
  try {
    refund = await (options.razorpayClient!.refunds as any).fetch(refundId);
  } catch {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.REFUND_NOT_FOUND);
  }

  if (
    !refund?.payment_id ||
    !(await isOwnedReference(ctx, options, refund.payment_id))
  ) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.REFUND_NOT_FOUND);
  }

  return refund;
}

export async function assertTransferAccess(
  ctx: GenericEndpointContext,
  transferId: string,
  options: RazorpayOptions,
): Promise<any> {
  let transfer: any;
  try {
    transfer = await (options.razorpayClient!.transfers as any).fetch(
      transferId,
    );
  } catch {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.TRANSFER_FETCH_FAILED);
  }

  if (
    !transfer?.source ||
    !(await isOwnedReference(ctx, options, transfer.source))
  ) {
    throw createAPIError("NOT_FOUND", RAZORPAY_ERROR_CODES.TRANSFER_FETCH_FAILED);
  }

  return transfer;
}

export const referenceMiddleware = (
  subscriptionOptions: SubscriptionOptions,
  action: AuthorizeReferenceAction,
) =>
  createAuthMiddleware(async (ctx) => {
    const ctxSession = ctx.context.session as RazorpayCtxSession;
    if (!ctxSession) {
      throw createAPIError("UNAUTHORIZED", RAZORPAY_ERROR_CODES.UNAUTHORIZED);
    }

    const customerType: CustomerType =
      ctx.body?.customerType || ctx.query?.customerType;
    const explicitReferenceId = ctx.body?.referenceId || ctx.query?.referenceId;

    if (customerType === "organization") {
      // Organization subscriptions always require authorizeReference
      if (!subscriptionOptions.authorizeReference) {
        ctx.context.logger.error(
          `Organization subscriptions require authorizeReference to be defined in your razorpay plugin config.`,
        );
        throw createAPIError(
          "BAD_REQUEST",
          RAZORPAY_ERROR_CODES.AUTHORIZE_REFERENCE_REQUIRED,
        );
      }

      const referenceId =
        explicitReferenceId || ctxSession.session.activeOrganizationId;
      if (!referenceId) {
        throw createAPIError(
          "BAD_REQUEST",
          RAZORPAY_ERROR_CODES.ORGANIZATION_REFERENCE_ID_REQUIRED,
        );
      }
      const isAuthorized = await subscriptionOptions.authorizeReference(
        {
          user: ctxSession.user,
          session: ctxSession.session,
          referenceId,
          action,
        },
        ctx,
      );
      if (!isAuthorized) {
        throw createAPIError("UNAUTHORIZED", RAZORPAY_ERROR_CODES.UNAUTHORIZED);
      }
      return;
    }

    // User subscriptions - pass if no explicit referenceId
    if (!explicitReferenceId) {
      return;
    }

    // Pass if referenceId is user id
    if (explicitReferenceId === ctxSession.user.id) {
      return;
    }

    if (!subscriptionOptions.authorizeReference) {
      ctx.context.logger.error(
        `Passing referenceId into a subscription action isn't allowed if subscription.authorizeReference isn't defined in your razorpay plugin config.`,
      );
      throw createAPIError(
        "BAD_REQUEST",
        RAZORPAY_ERROR_CODES.REFERENCE_ID_NOT_ALLOWED,
      );
    }
    const isAuthorized = await subscriptionOptions.authorizeReference(
      {
        user: ctxSession.user,
        session: ctxSession.session,
        referenceId: explicitReferenceId,
        action,
      },
      ctx,
    );
    if (!isAuthorized) {
      throw createAPIError("UNAUTHORIZED", RAZORPAY_ERROR_CODES.UNAUTHORIZED);
    }
  });
