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
  api: any;
};

function createFakeRazorpayClient(): FakeRazorpayClient {
  const customers = new Map<string, any>();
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
  };

  return { calls, customers, api };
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