import { beforeEach, describe, expect, it, vi } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { razorpayPlugin } from "../src/index";
import {
  assertCustomerAccess,
  getActorCustomerIds,
} from "../src/middleware";

const PASSWORD = "password123";

type Call = [string, string, unknown];

type FakeRazorpayClient = {
  calls: Call[];
  customers: Map<string, any>;
  invoices: Map<string, any>;
  payments: Map<string, any>;
  orders: Map<string, any>;
  refunds: Map<string, any>;
  transfers: Map<string, any>;
  subscriptions: Map<string, any>;
  api: any;
};

function createFakeRazorpayClient(): FakeRazorpayClient {
  const customers = new Map<string, any>();
  const invoices = new Map<string, any>([
    [
      "inv_alice",
      {
        id: "inv_alice",
        entity: "invoice",
        customer_id: "cust_1",
        subscription_id: "sub_1",
        amount: 1000,
        status: "draft",
      },
    ],
    [
      "inv_bob",
      {
        id: "inv_bob",
        entity: "invoice",
        customer_id: "cust_2",
        subscription_id: "sub_2",
        amount: 2000,
        status: "draft",
      },
    ],
  ]);
  const payments = new Map<string, any>([
    [
      "pay_alice",
      { id: "pay_alice", entity: "payment", customer_id: "cust_1", amount: 1000, status: "authorized" },
    ],
    [
      "pay_bob",
      { id: "pay_bob", entity: "payment", customer_id: "cust_2", amount: 2000, status: "authorized" },
    ],
  ]);
  const orders = new Map<string, any>([
    ["ord_alice", { id: "ord_alice", entity: "order", customer_id: "cust_1", amount: 1000 }],
    ["ord_bob", { id: "ord_bob", entity: "order", customer_id: "cust_2", amount: 2000 }],
  ]);
  const refunds = new Map<string, any>([
    [
      "refund_alice",
      {
        id: "refund_alice",
        entity: "refund",
        payment_id: "pay_alice",
        amount: 1000,
        currency: "INR",
        status: "processed",
      },
    ],
    [
      "refund_bob",
      {
        id: "refund_bob",
        entity: "refund",
        payment_id: "pay_bob",
        amount: 2000,
        currency: "INR",
        status: "processed",
      },
    ],
  ]);
  const transfers = new Map<string, any>([
    [
      "tr_alice",
      {
        id: "tr_alice",
        entity: "transfer",
        source: "pay_alice",
        amount: 1000,
        currency: "INR",
        status: "processed",
      },
    ],
    [
      "tr_bob",
      {
        id: "tr_bob",
        entity: "transfer",
        source: "pay_bob",
        amount: 2000,
        currency: "INR",
        status: "processed",
      },
    ],
  ]);
  const subscriptions = new Map<string, any>([
    ["sub_1", { id: "sub_1", customer_id: "cust_1", status: "active" }],
    ["sub_2", { id: "sub_2", customer_id: "cust_2", status: "active" }],
  ]);
  const calls: Call[] = [];
  let sequence = 0;

  const api = {
    customers: {
      create: async (data: any) => {
        const id = `cust_${++sequence}`;
        const customer = { id, entity: "customer", ...data };
        customers.set(id, customer);
        calls.push(["create", id, data]);
        return customer;
      },
      fetch: async (id: string) => {
        calls.push(["fetch", id, null]);
        const customer = customers.get(id);
        if (!customer) throw new Error(`Customer ${id} not found`);
        return customer;
      },
      edit: async (id: string, data: any) => {
        calls.push(["edit", id, data]);
        const customer = { ...(customers.get(id) ?? { id }), ...data };
        customers.set(id, customer);
        return customer;
      },
      all: async () => {
        calls.push(["all", "", null]);
        return {
          entity: "collection",
          count: customers.size,
          items: [...customers.values()],
        };
      },
      fetchTokens: async (id: string) => {
        calls.push(["fetchTokens", id, null]);
        return { entity: "collection", count: 0, items: [] };
      },
      fetchToken: async (id: string, tokenId: string) => {
        calls.push(["fetchToken", id, tokenId]);
        return { id: tokenId };
      },
      deleteToken: async (id: string, tokenId: string) => {
        calls.push(["deleteToken", id, tokenId]);
        return { deleted: true };
      },
      addBankAccount: async (id: string, data: any) => {
        calls.push(["addBankAccount", id, data]);
        return { id: "bank_1" };
      },
      deleteBankAccount: async (id: string, bankAccountId: string) => {
        calls.push(["deleteBankAccount", id, bankAccountId]);
        return { deleted: true };
      },
    },
    invoices: {
      fetch: async (id: string) => {
        calls.push(["invoiceFetch", id, null]);
        const invoice = invoices.get(id);
        if (!invoice) throw new Error(`Invoice ${id} not found`);
        return invoice;
      },
      create: async (params: any) => {
        const id = `inv_new_${++sequence}`;
        const invoice = { id, entity: "invoice", ...params };
        invoices.set(id, invoice);
        calls.push(["invoiceCreate", id, params]);
        return invoice;
      },
      edit: async (id: string, params: any) => {
        calls.push(["invoiceEdit", id, params]);
        const invoice = { ...(invoices.get(id) ?? { id }), ...params };
        invoices.set(id, invoice);
        return invoice;
      },
      all: async (params: any) => {
        calls.push(["invoiceAll", "", params]);
        let items = [...invoices.values()];
        if (params?.subscription_id) {
          items = items.filter(
            (invoice) => invoice.subscription_id === params.subscription_id,
          );
        }
        if (params?.customer_id) {
          items = items.filter(
            (invoice) => invoice.customer_id === params.customer_id,
          );
        }
        return {
          entity: "collection",
          count: items.length,
          items,
        };
      },
      issue: async (id: string) => {
        calls.push(["invoiceIssue", id, null]);
        const invoice = { ...invoices.get(id), status: "issued" };
        invoices.set(id, invoice);
        return invoice;
      },
      delete: async (id: string) => {
        calls.push(["invoiceDelete", id, null]);
        invoices.delete(id);
        return { id, deleted: true };
      },
      cancel: async (id: string) => {
        calls.push(["invoiceCancel", id, null]);
        const invoice = { ...invoices.get(id), status: "cancelled" };
        invoices.set(id, invoice);
        return invoice;
      },
      notifyBy: async (id: string, medium: string) => {
        calls.push(["invoiceNotify", id, medium]);
        return { id, notified: true, medium };
      },
    },
    payments: {
      fetch: async (id: string) => {
        calls.push(["paymentFetch", id, null]);
        const payment = payments.get(id);
        if (!payment) throw new Error(`Payment ${id} not found`);
        return payment;
      },
      edit: async (id: string, params: any) => {
        calls.push(["paymentEdit", id, params]);
        const payment = { ...(payments.get(id) ?? { id }), ...params };
        payments.set(id, payment);
        return payment;
      },
      all: async (params: any) => {
        calls.push(["paymentAll", "", params]);
        return {
          entity: "collection",
          count: payments.size,
          items: [...payments.values()],
        };
      },
      capture: async (id: string, amount: number, currency: string) => {
        calls.push(["paymentCapture", id, { amount, currency }]);
        const payment = { ...payments.get(id), status: "captured" };
        payments.set(id, payment);
        return payment;
      },
      refund: async (id: string, params: any) => {
        calls.push(["paymentRefund", id, params]);
        const original = payments.get(id);
        return {
          id: `refund_${id}`,
          entity: "refund",
          payment_id: id,
          amount: params?.amount ?? original?.amount ?? 0,
          currency: original?.currency ?? "INR",
          status: "processed",
        };
      },
      transfer: async (paymentId: string, data: any) => {
        calls.push(["paymentTransfer", paymentId, data]);
        const transfer = {
          id: `tr_new_${paymentId}`,
          entity: "transfer",
          source: paymentId,
          amount: data?.transfers?.[0]?.amount ?? 0,
          currency: "INR",
          status: "created",
        };
        return { entity: "collection", count: 1, items: [transfer] };
      },
      fetchTransfer: async (paymentId: string) => {
        calls.push(["paymentFetchTransfer", paymentId, null]);
        const items = [...transfers.values()].filter(
          (transfer) => transfer.source === paymentId,
        );
        return { entity: "collection", count: items.length, items };
      },
    },
    orders: {
      create: async (params: any) => {
        calls.push(["orderCreate", "", params]);
        const id = `ord_new_${orders.size + 1}`;
        const order = {
          id,
          entity: "order",
          amount: params.amount,
          amount_paid: 0,
          amount_due: params.amount,
          currency: params.currency ?? "INR",
          receipt: params.receipt ?? null,
          status: "created",
          attempts: 0,
          notes: params.notes ?? {},
          customer_id: params.customer_id ?? null,
          created_at: Math.floor(Date.now() / 1000),
        };
        orders.set(id, order);
        return order;
      },
      fetch: async (id: string) => {
        calls.push(["orderFetch", id, null]);
        const order = orders.get(id);
        if (!order) throw new Error(`Order ${id} not found`);
        return order;
      },
      fetchPayments: async (id: string) => {
        calls.push(["orderFetchPayments", id, null]);
        return {
          entity: "collection",
          count: payments.size,
          items: [...payments.values()],
        };
      },
      edit: async (id: string, params: any) => {
        calls.push(["orderEdit", id, params]);
        const order = { ...(orders.get(id) ?? { id }), ...params };
        orders.set(id, order);
        return order;
      },
      all: async (params: any) => {
        calls.push(["orderAll", "", params]);
        return {
          entity: "collection",
          count: orders.size,
          items: [...orders.values()],
        };
      },
    },
    refunds: {
      fetch: async (id: string) => {
        calls.push(["refundFetch", id, null]);
        const refund = refunds.get(id);
        if (!refund) throw new Error(`Refund ${id} not found`);
        return refund;
      },
      all: async (params: any) => {
        calls.push(["refundAll", "", params]);
        return {
          entity: "collection",
          count: refunds.size,
          items: [...refunds.values()],
        };
      },
      edit: async (id: string, params: any) => {
        calls.push(["refundEdit", id, params]);
        const refund = { ...(refunds.get(id) ?? { id }), ...params };
        refunds.set(id, refund);
        return refund;
      },
    },
    transfers: {
      fetch: async (id: string) => {
        calls.push(["transferFetch", id, null]);
        const transfer = transfers.get(id);
        if (!transfer) throw new Error(`Transfer ${id} not found`);
        return transfer;
      },
      all: async (params: any) => {
        calls.push(["transferAll", "", params]);
        return {
          entity: "collection",
          count: transfers.size,
          items: [...transfers.values()],
        };
      },
      edit: async (id: string, params: any) => {
        calls.push(["transferEdit", id, params]);
        const transfer = { ...(transfers.get(id) ?? { id }), ...params };
        transfers.set(id, transfer);
        return transfer;
      },
      reverse: async (id: string, params: any) => {
        calls.push(["transferReverse", id, params ?? null]);
        return {
          id: `reversal_${id}`,
          entity: "reversal",
          transfer_id: id,
          amount: params?.amount ?? 0,
          fee: null,
          tax: null,
          currency: "INR",
          notes: {},
          initiator_id: null,
          customer_refund_id: null,
          created_at: 0,
        };
      },
    },
    subscriptions: {
      fetch: async (id: string) => {
        calls.push(["subscriptionFetch", id, null]);
        const subscription = subscriptions.get(id);
        if (!subscription) throw new Error(`Subscription ${id} not found`);
        return subscription;
      },
      update: async (id: string, params: any) => {
        calls.push(["subscriptionUpdate", id, params]);
        const subscription = { ...(subscriptions.get(id) ?? { id }), ...params };
        subscriptions.set(id, subscription);
        return subscription;
      },
      deleteOffer: async (id: string, offerId: string) => {
        calls.push(["subscriptionDeleteOffer", id, offerId]);
        return { id, offerId };
      },
      createAddon: async (id: string, params: any) => {
        calls.push(["subscriptionCreateAddon", id, params]);
        return { id, addon: params };
      },
      pendingUpdate: async (id: string) => {
        calls.push(["subscriptionPendingUpdate", id, null]);
        return { id, pendingUpdate: true };
      },
      cancelScheduledChanges: async (id: string) => {
        calls.push(["subscriptionCancelScheduledChanges", id, null]);
        return { id, cancelled: true };
      },
    },
  };

  return { calls, customers, invoices, payments, orders, refunds, transfers, subscriptions, api };
}

function createTestAuth(fake: FakeRazorpayClient, createCustomerOnSignUp = true) {
  return betterAuth({
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    emailAndPassword: { enabled: true },
    plugins: [
      razorpayPlugin({
        razorpayClient: fake.api,
        createCustomerOnSignUp,
      }),
    ],
  });
}

async function signUpAndGetSession(auth: any, email: string) {
  await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: email.split("@")[0] },
  });

  const response = await auth.handler(
    new Request("http://localhost/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  expect(response.status).toBe(200);

  const cookie = response.headers
    .getSetCookie()
    .map((cookie: string) => cookie.split(";")[0])
    .join("; ");
  const session = await auth.api.getSession({ headers: { cookie } });

  return {
    id: session!.user.id,
    cookie,
    customerId: session!.user.razorpayCustomerId as string | undefined,
  };
}

describe("customer endpoints enforce caller ownership", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  async function setupUsers() {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");
    expect(alice.customerId).toBeTruthy();
    expect(bob.customerId).toBeTruthy();
    expect(alice.customerId).not.toBe(bob.customerId);
    return { alice, bob };
  }

  it("lists only the caller's own customers", async () => {
    const { alice } = await setupUsers();

    const list = await auth.api.listCustomers({
      headers: { cookie: alice.cookie },
    });

    expect(list.items.map((customer: any) => customer.id)).toEqual([
      alice.customerId,
    ]);
  });

  it("rejects editing another user's customer", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.editCustomer({
        body: { customerId: bob.customerId, name: "hijacked" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(fake.calls.some(([method, id]) => method === "edit" && id === bob.customerId)).toBe(
      false,
    );
  });

  it("allows editing the caller's own customer", async () => {
    const { alice } = await setupUsers();
    fake.calls.length = 0;

    const updated = await auth.api.editCustomer({
      body: { customerId: alice.customerId, name: "Alice Updated" },
      headers: { cookie: alice.cookie },
    });

    expect(updated.id).toBe(alice.customerId);
    expect(fake.calls).toContainEqual([
      "edit",
      alice.customerId,
      { name: "Alice Updated" },
    ]);
  });

  it("rejects fetching another user's customer", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.fetchCustomer({
        query: { customerId: bob.customerId },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();
  });

  it("allows fetching the caller's own customer", async () => {
    const { alice } = await setupUsers();

    const customer = await auth.api.fetchCustomer({
      query: { customerId: alice.customerId },
      headers: { cookie: alice.cookie },
    });

    expect(customer.id).toBe(alice.customerId);
  });

  it("rejects adding a bank account to another user's customer", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.addBankAccount({
        body: {
          customerId: bob.customerId,
          ifsc_code: "HDFC0001234",
          account_number: "123456789012",
        },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) => method === "addBankAccount" && id === bob.customerId,
      ),
    ).toBe(false);
  });

  it("rejects deleting a token from another user's customer", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.deleteToken({
        body: { customerId: bob.customerId, tokenId: "tok_1" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) => method === "deleteToken" && id === bob.customerId,
      ),
    ).toBe(false);
  });

  it("does not accept razorpayCustomerId from sign-up or update-user input", async () => {
    const { alice } = await setupUsers();

    await expect(
      auth.api.signUpEmail({
        body: {
          email: "attacker@example.com",
          password: PASSWORD,
          name: "Attacker",
          razorpayCustomerId: "attacker_customer",
        } as any,
      }),
    ).rejects.toThrow(/not allowed to be set/);

    await expect(
      auth.api.updateUser({
        body: { razorpayCustomerId: "hijacked_customer" } as any,
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow(/not allowed to be set/);

    const session = await auth.api.getSession({
      headers: { cookie: alice.cookie },
    });
    expect(session?.user.razorpayCustomerId).toBe(alice.customerId);
  });

  it("creates and links a customer when the user has none", async () => {
    const isolatedFake = createFakeRazorpayClient();
    const isolatedAuth = createTestAuth(isolatedFake, false);
    const user = await signUpAndGetSession(isolatedAuth, "new@example.com");

    expect(user.customerId).toBeUndefined();

    const created = await isolatedAuth.api.createCustomer({
      body: { name: "New Customer" },
      headers: { cookie: user.cookie },
    });

    expect(created.id).toBeTruthy();

    const session = await isolatedAuth.api.getSession({
      headers: { cookie: user.cookie },
    });
    expect(session?.user.razorpayCustomerId).toBe(created.id);

    const edited = await isolatedAuth.api.editCustomer({
      body: { customerId: created.id, name: "Renamed" },
      headers: { cookie: user.cookie },
    });
    expect(edited.name).toBe("Renamed");
  });

  it("returns the existing customer instead of creating a duplicate", async () => {
    const { alice } = await setupUsers();
    fake.calls.length = 0;

    const existing = await auth.api.createCustomer({
      body: { name: "Duplicate" },
      headers: { cookie: alice.cookie },
    });

    expect(existing.id).toBe(alice.customerId);
    expect(fake.calls.some(([method]) => method === "create")).toBe(false);
  });
});

describe("getActorCustomerIds", () => {
  function makeCtx(options: {
    user: any;
    organization?: any;
    membership?: any;
    subscriptions?: any[];
  }) {
    return {
      context: {
        session: {
          user: options.user,
          session: { activeOrganizationId: options.organization?.id },
        },
        adapter: {
          findOne: async ({ model }: { model: string }) => {
            if (model === "user") return options.user;
            if (model === "organization") return options.organization;
            if (model === "organizationMember") return options.membership;
            return null;
          },
          findMany: async ({ model }: { model: string }) =>
            model === "subscription" ? options.subscriptions ?? [] : [],
        },
        logger: {
          error: vi.fn(),
          warn: vi.fn(),
          info: vi.fn(),
        },
      },
    } as any;
  }

  it("includes the user's customer and subscription customers", async () => {
    const ctx = makeCtx({
      user: { id: "u1", razorpayCustomerId: "cust_user" },
      subscriptions: [
        { razorpayCustomerId: "cust_sub_1" },
        { razorpayCustomerId: null },
        { razorpayCustomerId: "cust_sub_1" },
      ],
    });

    const ids = await getActorCustomerIds(ctx, {
      subscriptionEnabled: true,
    });

    expect(new Set(ids)).toEqual(new Set(["cust_user", "cust_sub_1"]));
  });

  it("returns the active organization's customer for organization scopes", async () => {
    const ctx = makeCtx({
      user: { id: "u1", razorpayCustomerId: "cust_user" },
      organization: { id: "o1", razorpayCustomerId: "cust_org" },
      membership: { organizationId: "o1", userId: "u1" },
    });

    const ids = await getActorCustomerIds(ctx, {
      customerType: "organization",
      organizationEnabled: true,
    });

    expect(ids).toEqual(["cust_org"]);
  });

  it("denies organization scopes to non-members", async () => {
    const ctx = makeCtx({
      user: { id: "u1", razorpayCustomerId: "cust_user" },
      organization: { id: "o1", razorpayCustomerId: "cust_org" },
      membership: null,
    });

    await expect(
      assertCustomerAccess(ctx, "cust_org", {
        customerType: "organization",
        organizationEnabled: true,
      }),
    ).rejects.toThrow();
  });

  it("denies organization scopes when the organization integration is disabled", async () => {
    const ctx = makeCtx({
      user: { id: "u1", razorpayCustomerId: "cust_user" },
      organization: { id: "o1", razorpayCustomerId: "cust_org" },
      membership: { organizationId: "o1", userId: "u1" },
    });

    await expect(
      assertCustomerAccess(ctx, "cust_org", {
        customerType: "organization",
        organizationEnabled: false,
      }),
    ).rejects.toThrow();
  });
});

describe("invoice and payment endpoints enforce caller ownership", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  async function setupUsers() {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");
    expect(alice.customerId).toBe("cust_1");
    expect(bob.customerId).toBe("cust_2");
    return { alice, bob };
  }

  it("rejects fetching another user's invoice", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.fetchInvoice({
        query: { invoiceId: "inv_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();
  });

  it("rejects editing another user's invoice", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.editInvoice({
        body: { invoiceId: "inv_bob", notes: { note: "hijacked" } },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) => method === "invoiceEdit" && id === "inv_bob",
      ),
    ).toBe(false);
  });

  it("rejects issuing, deleting, cancelling, and notifying another user's invoice", async () => {
    const { alice } = await setupUsers();
    fake.calls.length = 0;

    const mutations = [
      () =>
        auth.api.issueInvoice({
          body: { invoiceId: "inv_bob" },
          headers: { cookie: alice.cookie },
        }),
      () =>
        auth.api.deleteInvoice({
          body: { invoiceId: "inv_bob" },
          headers: { cookie: alice.cookie },
        }),
      () =>
        auth.api.cancelInvoice({
          body: { invoiceId: "inv_bob" },
          headers: { cookie: alice.cookie },
        }),
      () =>
        auth.api.notifyByInvoice({
          body: { invoiceId: "inv_bob", medium: "email" },
          headers: { cookie: alice.cookie },
        }),
    ];

    for (const mutate of mutations) {
      await expect(mutate()).rejects.toThrow();
    }

    expect(
      fake.calls.some(
        ([method, id]) =>
          ["invoiceIssue", "invoiceDelete", "invoiceCancel", "invoiceNotify"].includes(
            method,
          ) && id === "inv_bob",
      ),
    ).toBe(false);
  });

  it("lists only the caller's invoices", async () => {
    const { alice } = await setupUsers();

    const list = await auth.api.fetchAllInvoices({
      headers: { cookie: alice.cookie },
    });

    expect(list.items.map((invoice: any) => invoice.id)).toEqual(["inv_alice"]);
    expect(list.count).toBe(1);
  });

  it("rejects listing invoices for another customer", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.fetchAllInvoices({
        query: { customer_id: bob.customerId },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();
  });

  it("rejects creating an invoice for another customer", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.createInvoice({
        body: {
          customer_id: bob.customerId,
          line_items: [{ item_id: "item_1" }],
        },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.createInvoice({
        body: {
          customer: { email: "someone-else@example.com" },
          line_items: [{ item_id: "item_1" }],
        },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(fake.calls.some(([method]) => method === "invoiceCreate")).toBe(
      false,
    );
  });

  it("allows accessing the caller's own invoice", async () => {
    const { alice } = await setupUsers();

    const fetched = await auth.api.fetchInvoice({
      query: { invoiceId: "inv_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(fetched.id).toBe("inv_alice");

    const edited = await auth.api.editInvoice({
      body: { invoiceId: "inv_alice", notes: { note: "own" } },
      headers: { cookie: alice.cookie },
    });
    expect(edited.notes.note).toBe("own");
  });

  it("rejects fetching another user's payment", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.getRazorpayPayment({
        query: { id: "pay_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();
  });

  it("rejects editing, capturing, and refunding another user's payment", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.editPayment({
        body: { paymentId: "pay_bob", notes: { note: "hijacked" } },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.captureRazorpayPayment({
        body: { paymentId: "pay_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.refundRazorpayPayment({
        body: { paymentId: "pay_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) =>
          ["paymentEdit", "paymentCapture", "paymentRefund"].includes(method) &&
          id === "pay_bob",
      ),
    ).toBe(false);
  });

  it("lists only the caller's payments", async () => {
    const { alice } = await setupUsers();

    const list = await auth.api.fetchAllPayments({
      headers: { cookie: alice.cookie },
    });

    expect(list.items.map((payment: any) => payment.id)).toEqual(["pay_alice"]);
    expect(list.count).toBe(1);
  });

  it("allows accessing the caller's own payment", async () => {
    const { alice } = await setupUsers();

    const fetched = await auth.api.getRazorpayPayment({
      query: { id: "pay_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(fetched.id).toBe("pay_alice");

    const edited = await auth.api.editPayment({
      body: { paymentId: "pay_alice", notes: { note: "own" } },
      headers: { cookie: alice.cookie },
    });
    expect(edited.notes.note).toBe("own");

    const captured = await auth.api.captureRazorpayPayment({
      body: { paymentId: "pay_alice", amount: 1000, currency: "INR" },
      headers: { cookie: alice.cookie },
    });
    expect(captured.id).toBe("pay_alice");

    const refunded = await auth.api.refundRazorpayPayment({
      body: { paymentId: "pay_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(refunded.paymentId).toBe("pay_alice");
  });

  it("rejects fetching payments for another user's order", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.fetchPaymentsForOrder({
        query: { orderId: "ord_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    const own = await auth.api.fetchPaymentsForOrder({
      query: { orderId: "ord_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(own.items.map((payment: any) => payment.id)).toEqual(["pay_alice"]);
  });

  it("filters subscription invoices by the caller's customers", async () => {
    const { alice } = await setupUsers();

    const foreign = await auth.api.fetchInvoices({
      query: { subscriptionId: "sub_2" },
      headers: { cookie: alice.cookie },
    }).catch((error: unknown) => error);
    expect(foreign).toBeInstanceOf(Error);
    expect((foreign as any).statusCode).toBe(404);

    const own = await auth.api.fetchInvoices({
      query: { subscriptionId: "sub_1" },
      headers: { cookie: alice.cookie },
    });
    expect(own.items.map((invoice: any) => invoice.id)).toEqual(["inv_alice"]);
  });
});

describe("order, refund, and transfer endpoints enforce caller ownership", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  async function setupUsers() {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");
    expect(alice.customerId).toBe("cust_1");
    expect(bob.customerId).toBe("cust_2");
    return { alice, bob };
  }

  it("rejects fetching another user's order", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.getRazorpayOrder({
        query: { id: "ord_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    const own = await auth.api.getRazorpayOrder({
      query: { id: "ord_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(own.id).toBe("ord_alice");
  });

  it("rejects editing another user's order", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.editOrder({
        body: { orderId: "ord_bob", notes: { note: "hijacked" } },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) => method === "orderEdit" && id === "ord_bob",
      ),
    ).toBe(false);

    const edited = await auth.api.editOrder({
      body: { orderId: "ord_alice", notes: { note: "own" } },
      headers: { cookie: alice.cookie },
    });
    expect(edited.id).toBe("ord_alice");
  });

  it("lists only the caller's orders", async () => {
    const { alice } = await setupUsers();

    const list = await auth.api.fetchAllOrders({
      headers: { cookie: alice.cookie },
    });

    expect(list.items.map((order: any) => order.id)).toEqual(["ord_alice"]);
    expect(list.count).toBe(1);
  });

  it("rejects fetching another user's refund", async () => {
    const { alice, bob } = await setupUsers();

    await expect(
      auth.api.fetchRefund({
        query: { refundId: "refund_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    const own = await auth.api.fetchRefund({
      query: { refundId: "refund_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(own.id).toBe("refund_alice");
  });

  it("rejects editing another user's refund", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.editRefund({
        body: { refundId: "refund_bob", notes: { note: "hijacked" } },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) => method === "refundEdit" && id === "refund_bob",
      ),
    ).toBe(false);

    const edited = await auth.api.editRefund({
      body: { refundId: "refund_alice", notes: { note: "own" } },
      headers: { cookie: alice.cookie },
    });
    expect(edited.id).toBe("refund_alice");
  });

  it("lists only the caller's refunds", async () => {
    const { alice } = await setupUsers();

    const list = await auth.api.fetchAllRefunds({
      headers: { cookie: alice.cookie },
    });

    expect(list.items.map((refund: any) => refund.id)).toEqual([
      "refund_alice",
    ]);
    expect(list.count).toBe(1);
  });

  it("rejects creating a transfer from another user's payment", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.createRazorpayTransfer({
        body: {
          paymentId: "pay_bob",
          transfers: [{ account: "acc_1", amount: 100, currency: "INR" }],
        },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(([method]) => method === "paymentTransfer"),
    ).toBe(false);
  });

  it("rejects fetching, editing, and reversing another user's transfer", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.getRazorpayTransfer({
        query: { id: "tr_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.editRazorpayTransfer({
        body: { transferId: "tr_bob", onHold: true },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.reverseRazorpayTransfer({
        body: { transferId: "tr_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) =>
          ["transferEdit", "transferReverse"].includes(method) && id === "tr_bob",
      ),
    ).toBe(false);
  });

  it("allows accessing the caller's own transfer", async () => {
    const { alice } = await setupUsers();

    const fetched = await auth.api.getRazorpayTransfer({
      query: { id: "tr_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(fetched.id).toBe("tr_alice");

    const edited = await auth.api.editRazorpayTransfer({
      body: { transferId: "tr_alice", onHold: true },
      headers: { cookie: alice.cookie },
    });
    expect(edited.id).toBe("tr_alice");

    const reversed = await auth.api.reverseRazorpayTransfer({
      body: { transferId: "tr_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(reversed.transferId).toBe("tr_alice");
  });

  it("lists only the caller's transfers", async () => {
    const { alice, bob } = await setupUsers();

    const all = await auth.api.listRazorpayTransfers({
      headers: { cookie: alice.cookie },
    });
    expect(all.transfers.map((transfer: any) => transfer.id)).toEqual([
      "tr_alice",
    ]);

    await expect(
      auth.api.listRazorpayTransfers({
        query: { paymentId: "pay_bob" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    const own = await auth.api.listRazorpayTransfers({
      query: { paymentId: "pay_alice" },
      headers: { cookie: alice.cookie },
    });
    expect(own.transfers.map((transfer: any) => transfer.id)).toEqual([
      "tr_alice",
    ]);
  });
});

describe("merchant writes are server-only", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  async function setupUsers() {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    expect(alice.customerId).toBeTruthy();
    return { alice };
  }

  it("does not expose refund edits over HTTP but keeps refund reads", async () => {
    const { alice } = await setupUsers();

    const writeRes = await auth.handler(
      new Request("http://localhost/api/auth/razorpay/refund/edit", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: alice.cookie },
        body: JSON.stringify({
          refundId: "refund_alice",
          notes: { note: "nope" },
        }),
      }),
    );
    expect(writeRes.status).toBe(404);

    const readRes = await auth.handler(
      new Request("http://localhost/api/auth/razorpay/refund/list", {
        method: "GET",
        headers: { cookie: alice.cookie },
      }),
    );
    expect(readRes.status).toBe(200);
    const body = await readRes.json();
    expect(body.items.map((refund: any) => refund.id)).toEqual([
      "refund_alice",
    ]);
  });

  it("does not expose payment capture/transfer writes over HTTP but keeps reads", async () => {
    const { alice } = await setupUsers();

    for (const path of [
      "/api/auth/razorpay/payment/capture",
      "/api/auth/razorpay/transfer/create",
    ]) {
      const body = path.endsWith("capture")
        ? { paymentId: "pay_alice", amount: 1000, currency: "INR" }
        : {
            paymentId: "pay_alice",
            transfers: [{ account: "acc_1", amount: 100, currency: "INR" }],
          };

      const res = await auth.handler(
        new Request(`http://localhost${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: alice.cookie },
          body: JSON.stringify(body),
        }),
      );
      expect(res.status).toBe(404);
    }

    const transferList = await auth.handler(
      new Request("http://localhost/api/auth/razorpay/transfer/list", {
        method: "GET",
        headers: { cookie: alice.cookie },
      }),
    );
    expect(transferList.status).toBe(200);
    const body = await transferList.json();
    expect(body.transfers.map((transfer: any) => transfer.id)).toEqual([
      "tr_alice",
    ]);
  });

  it("marks high-risk merchant writes server-only while keeping reads open", async () => {
    const { alice } = await setupUsers();

    const writes = [
      "/api/auth/razorpay/invoice/create",
      "/api/auth/razorpay/invoice/issue",
      "/api/auth/razorpay/invoice/delete",
      "/api/auth/razorpay/order/edit",
      "/api/auth/razorpay/payment/edit",
      "/api/auth/razorpay/customer/create",
      "/api/auth/razorpay/customer/edit",
      "/api/auth/razorpay/customer/bank-account",
      "/api/auth/razorpay/customer/token/delete",
      "/api/auth/razorpay/item/create",
      "/api/auth/razorpay/item/edit",
      "/api/auth/razorpay/item/delete",
      "/api/auth/razorpay/addon/delete",
    ];

    for (const path of writes) {
      const res = await auth.handler(
        new Request(`http://localhost${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: alice.cookie },
          body: JSON.stringify({}),
        }),
      );
      expect(res.status, path).toBe(404);
    }

    const reads = [
      "/api/auth/razorpay/invoice/list",
      "/api/auth/razorpay/order/list",
      "/api/auth/razorpay/payment/list",
      "/api/auth/razorpay/customer/list",
    ];

    for (const path of reads) {
      const res = await auth.handler(
        new Request(`http://localhost${path}`, {
          method: "GET",
          headers: { cookie: alice.cookie },
        }),
      );
      expect(res.status, path).toBe(200);
    }
  });
});

describe("subscription offer/pending-update ownership", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  async function setupUsers() {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");
    expect(alice.customerId).toBe("cust_1");
    expect(bob.customerId).toBe("cust_2");
    return { alice, bob };
  }

  it("rejects mutating another user's subscription offers/add-on", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.linkOffer({
        body: { subscriptionId: "sub_2", offerId: "off_1" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.deleteOffer({
        body: { subscriptionId: "sub_2", offerId: "off_1" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.createSubscriptionAddon({
        body: { subscriptionId: "sub_2", item: { id: "item_1" } },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) =>
          [
            "subscriptionUpdate",
            "subscriptionDeleteOffer",
            "subscriptionCreateAddon",
          ].includes(method) && id === "sub_2",
      ),
    ).toBe(false);

    await auth.api.linkOffer({
      body: { subscriptionId: "sub_1", offerId: "off_1" },
      headers: { cookie: alice.cookie },
    });
    await auth.api.deleteOffer({
      body: { subscriptionId: "sub_1", offerId: "off_1" },
      headers: { cookie: alice.cookie },
    });
    await auth.api.createSubscriptionAddon({
      body: { subscriptionId: "sub_1", item: { id: "item_1" } },
      headers: { cookie: alice.cookie },
    });
  });

  it("rejects reading/cancelling another user's pending subscription update", async () => {
    const { alice, bob } = await setupUsers();
    fake.calls.length = 0;

    await expect(
      auth.api.fetchPendingUpdate({
        query: { subscriptionId: "sub_2" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.cancelPendingUpdate({
        body: { subscriptionId: "sub_2" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    await expect(
      auth.api.fetchInvoices({
        query: { subscriptionId: "sub_2" },
        headers: { cookie: alice.cookie },
      }),
    ).rejects.toThrow();

    expect(
      fake.calls.some(
        ([method, id]) =>
          [
            "subscriptionPendingUpdate",
            "subscriptionCancelScheduledChanges",
          ].includes(method) && id === "sub_2",
      ),
    ).toBe(false);

    await auth.api.fetchPendingUpdate({
      query: { subscriptionId: "sub_1" },
      headers: { cookie: alice.cookie },
    });
    await auth.api.cancelPendingUpdate({
      body: { subscriptionId: "sub_1" },
      headers: { cookie: alice.cookie },
    });
    const invoices = await auth.api.fetchInvoices({
      query: { subscriptionId: "sub_1" },
      headers: { cookie: alice.cookie },
    });
    expect(invoices.items.map((invoice: any) => invoice.id)).toEqual([
      "inv_alice",
    ]);
  });
});

describe("one-time order customer linking", () => {
  let fake: FakeRazorpayClient;
  let auth: any;

  beforeEach(() => {
    fake = createFakeRazorpayClient();
    auth = createTestAuth(fake);
  });

  it("links a created order to the caller's customer and protects it", async () => {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");
    expect(alice.customerId).toBe("cust_1");
    expect(bob.customerId).toBe("cust_2");

    fake.calls.length = 0;
    const created = await auth.api.createRazorpayOrder({
      body: { amount: 1000, currency: "INR" },
      headers: { cookie: alice.cookie },
    });

    expect(created.customer_id).toBe("cust_1");

    const fetched = await auth.api.getRazorpayOrder({
      query: { id: created.id },
      headers: { cookie: alice.cookie },
    });
    expect(fetched.id).toBe(created.id);

    await expect(
      auth.api.getRazorpayOrder({
        query: { id: created.id },
        headers: { cookie: bob.cookie },
      }),
    ).rejects.toThrow();
  });

  it("allows capture/refund of a payment linked through its order", async () => {
    const alice = await signUpAndGetSession(auth, "alice@example.com");
    const bob = await signUpAndGetSession(auth, "bob@example.com");

    const created = await auth.api.createRazorpayOrder({
      body: { amount: 1000, currency: "INR" },
      headers: { cookie: alice.cookie },
    });

    fake.payments.set("pay_new", {
      id: "pay_new",
      entity: "payment",
      amount: 1000,
      currency: "INR",
      status: "captured",
      order_id: created.id,
      customer_id: null,
      method: "card",
      captured: true,
      amount_refunded: 0,
      refund_status: null,
      notes: {},
      created_at: 0,
    });

    fake.calls.length = 0;
    const captured = await auth.api.captureRazorpayPayment({
      body: { paymentId: "pay_new", amount: 1000, currency: "INR" },
      headers: { cookie: alice.cookie },
    });
    expect(captured.id).toBe("pay_new");
    expect(
      fake.calls.some(
        ([method, id]) => method === "paymentCapture" && id === "pay_new",
      ),
    ).toBe(true);

    await expect(
      auth.api.captureRazorpayPayment({
        body: { paymentId: "pay_new", amount: 1000, currency: "INR" },
        headers: { cookie: bob.cookie },
      }),
    ).rejects.toThrow();
  });

  it("creates and links a customer when the user has none", async () => {
    const noCustomerAuth = createTestAuth(fake, false);
    const alice = await signUpAndGetSession(
      noCustomerAuth,
      "nocus@example.com",
    );
    expect(alice.customerId).toBeUndefined();

    const created = await noCustomerAuth.api.createRazorpayOrder({
      body: { amount: 1000, currency: "INR" },
      headers: { cookie: alice.cookie },
    });
    expect(created.customer_id).toBeTruthy();

    const fetched = await noCustomerAuth.api.getRazorpayOrder({
      query: { id: created.id },
      headers: { cookie: alice.cookie },
    });
    expect(fetched.id).toBe(created.id);
  });
});