import { describe, expect, it } from "vitest";
import { clientCommand } from "../src/commands/client.js";
import { contextFor, unauthenticatedContext } from "./helpers.js";

/** Every client op needs the public site id; set it on the injected config. */
function publicContext(payloads: Parameters<typeof contextFor>[0] = [null]) {
  const { ctx, calls } = contextFor(payloads);
  ctx.config.publicKey = "pubkey";
  return { ctx, calls };
}

describe("client event", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = publicContext();
    await expect(
      clientCommand(["event", "--metric", "Viewed Product", "--email", "a@example.com"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the V2 client-event body (metric + profile inside attributes)", async () => {
    const { ctx, calls } = publicContext();
    await clientCommand(
      ["event", "--metric", "Viewed Product", "--email", "a@example.com", "--properties", '{"Brand":"Acme"}', "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/client/events");
    expect(calls[0]?.query?.["company_id"]).toBe("pubkey");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "event",
        attributes: {
          properties: { Brand: "Acme" },
          metric: { data: { type: "metric", attributes: { name: "Viewed Product" } } },
          profile: { data: { type: "profile", attributes: { email: "a@example.com" } } },
        },
      },
    });
  });
});

describe("client profile", () => {
  it("upserts a profile keyed by email", async () => {
    const { ctx, calls } = publicContext();
    await clientCommand(
      ["profile", "--email", "a@example.com", "--first-name", "Alex", "--last-name", "Doe", "--confirm"],
      ctx,
    );
    expect(calls[0]?.path).toBe("/client/profiles");
    expect(calls[0]?.query?.["company_id"]).toBe("pubkey");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile",
        attributes: { email: "a@example.com", first_name: "Alex", last_name: "Doe" },
      },
    });
  });
});

describe("client subscribe", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = publicContext();
    await expect(
      clientCommand(["subscribe", "--list-id", "LIST1", "--email", "a@example.com"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts to /client/subscriptions with the company_id query param", async () => {
    const { ctx, calls } = publicContext();
    const out = (await clientCommand(
      ["subscribe", "--list-id", "LIST1", "--email", "a@example.com", "--custom-source", "Footer form", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/client/subscriptions");
    expect(calls[0]?.query?.["company_id"]).toBe("pubkey");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "subscription",
        attributes: {
          custom_source: "Footer form",
          profile: { data: { type: "profile", attributes: { email: "a@example.com" } } },
        },
        relationships: {
          list: { data: { type: "list", id: "LIST1" } },
        },
      },
    });
    expect(out["submitted"]).toContain("LIST1");
  });
});

describe("client back-in-stock", () => {
  it("posts a subscription for the EMAIL channel with the variant relationship", async () => {
    const { ctx, calls } = publicContext();
    await clientCommand(
      ["back-in-stock", "--email", "a@example.com", "--variant-id", "$shopify:::$default:::33001893429341", "--confirm"],
      ctx,
    );
    expect(calls[0]?.path).toBe("/client/back-in-stock-subscriptions");
    expect(calls[0]?.query?.["company_id"]).toBe("pubkey");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "back-in-stock-subscription",
        attributes: {
          channels: ["EMAIL"],
          profile: { data: { type: "profile", attributes: { email: "a@example.com" } } },
        },
        relationships: {
          variant: { data: { type: "catalog-variant", id: "$shopify:::$default:::33001893429341" } },
        },
      },
    });
  });
});

describe("client auth", () => {
  it("fails with AUTH_REQUIRED and zero calls when no public key is set", async () => {
    const ctx = unauthenticatedContext();
    await expect(
      clientCommand(["event", "--metric", "Viewed Product", "--email", "a@example.com", "--confirm"], ctx),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = publicContext();
    await expect(clientCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
