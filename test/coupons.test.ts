import { describe, expect, it } from "vitest";
import { couponsCommand } from "../src/commands/coupons.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("coupons list", () => {
  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("coupon", [])]);
    const out = (await couponsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 coupons");
  });

  it("shows external_id (coupons have no name attribute)", async () => {
    const { ctx } = contextFor([
      pageOf("coupon", [{ id: "C1", external_id: "10OFF", description: "10% off" }]),
    ]);
    const out = (await couponsCommand(["list"], ctx)) as Record<string, unknown>;
    const rows = out["coupons"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["external_id"]).toBe("10OFF");
    expect(rows[0]?.["description"]).toBe("10% off");
  });
});

describe("coupons codes list", () => {
  it("builds equals(coupon.id) + equals(status) filters on the collection endpoint", async () => {
    const { ctx, calls } = contextFor([pageOf("coupon-code", [])]);
    await couponsCommand(["codes", "--coupon-id", "C1", "--status", "UNASSIGNED"], ctx);
    expect(calls[0]?.path).toBe("/api/coupon-codes");
    expect(calls[0]?.query?.["filter"]).toBe('equals(coupon.id,"C1"),equals(status,"UNASSIGNED")');
  });

  it("scopes to one coupon via the positional", async () => {
    const { ctx, calls } = contextFor([pageOf("coupon-code", [])]);
    await couponsCommand(["codes", "C1"], ctx);
    expect(calls[0]?.path).toBe("/api/coupons/C1/coupon-codes");
  });

  it("rejects unknown status values before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(couponsCommand(["codes", "--status", "EXPIRED"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("coupon-code", [])]);
    const out = (await couponsCommand(["codes"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 coupon codes");
  });
});

describe("coupons create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(couponsCommand(["create", "--external-id", "10OFF"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("requires --external-id (there is no name attribute)", async () => {
    const { ctx, calls } = contextFor();
    await expect(couponsCommand(["create", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts the spec body with assigner_configuration", async () => {
    const { ctx, calls } = contextFor([oneOf("coupon", { external_id: "10OFF" }, { id: "C9" })]);
    await couponsCommand(
      [
        "create",
        "--external-id",
        "10OFF",
        "--description",
        "10% off",
        "--assigner-used",
        "NEVER_ASSIGN",
        "--assigner-unused-expired",
        "ALWAYS_ASSIGN",
        "--confirm",
      ],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/coupons");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "coupon",
        attributes: {
          external_id: "10OFF",
          description: "10% off",
          assigner_configuration: { used: "NEVER_ASSIGN", unused_expired: "ALWAYS_ASSIGN" },
        },
      },
    });
  });
});

describe("coupons code create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      couponsCommand(["code", "create", "--coupon-id", "C1", "--code", "SAVE10"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the spec body with unique_code + coupon relationship", async () => {
    const { ctx, calls } = contextFor([oneOf("coupon-code", { unique_code: "SAVE10" }, { id: "CC9" })]);
    const out = (await couponsCommand(
      ["code", "create", "--coupon-id", "C1", "--code", "SAVE10", "--expires-at", "2027-01-01", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/coupon-codes");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "coupon-code",
        attributes: { unique_code: "SAVE10", expires_at: "2027-01-01T00:00:00Z" },
        relationships: { coupon: { data: { type: "coupon", id: "C1" } } },
      },
    });
    expect(out["created"]).toBe("CC9");
  });
});

describe("coupons codes bulk-create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      couponsCommand([
        "codes",
        "bulk-create",
        "--payload",
        '[{"type":"coupon-code","attributes":{"unique_code":"A1"},"relationships":{"coupon":{"data":{"type":"coupon","id":"C1"}}}}]',
      ], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("validates payload entries before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      couponsCommand(["codes", "bulk-create", "--payload", '[{"type":"coupon-code"}]', "--confirm"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the coupon-code-bulk-create-job body", async () => {
    const { ctx, calls } = contextFor([
      oneOf("coupon-code-bulk-create-job", { status: "queued" }, { id: "JOB1" }),
    ]);
    const out = (await couponsCommand(
      [
        "codes",
        "bulk-create",
        "--payload",
        '[{"type":"coupon-code","attributes":{"unique_code":"A1"},"relationships":{"coupon":{"data":{"type":"coupon","id":"C1"}}}}]',
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/coupon-code-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "coupon-code-bulk-create-job",
        attributes: {
          "coupon-codes": {
            data: [
              {
                type: "coupon-code",
                attributes: { unique_code: "A1" },
                relationships: { coupon: { data: { type: "coupon", id: "C1" } } },
              },
            ],
          },
        },
      },
    });
    expect(out["job"]).toBe("JOB1");
  });
});

describe("unknown coupons subcommand", () => {
  it("fails loud with VALIDATION_ERROR", async () => {
    const { ctx } = contextFor();
    await expect(couponsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
