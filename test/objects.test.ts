import { describe, expect, it } from "vitest";
import { objectsCommand } from "../src/commands/objects.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("objects types", () => {
  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("object-type", [])]);
    const out = (await objectsCommand(["types"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 object types");
  });

  it("lists types and is not cursor-paginated", async () => {
    const { ctx, calls } = contextFor([
      pageOf("object-type", [{ id: "01T1", title: "Pet Care Subscription", status: "active", updated_at: "2026-01-01T00:00:00Z" }]),
    ]);
    const out = (await objectsCommand(["types"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/object-types");
    expect(calls[0]?.query?.["page[size]"]).toBeUndefined();
    const rows = out["types"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["title"]).toBe("Pet Care Subscription");
    expect(rows[0]?.["status"]).toBe("active");
  });

  it("builds the namespace convenience filter", async () => {
    const { ctx, calls } = contextFor([pageOf("object-type", [])]);
    await objectsCommand(["types", "--namespace", "custom-objects"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('equals(namespace,"custom-objects")');
  });
});

describe("objects type schema", () => {
  const bigProperties = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    name: `property_number_${i}`,
    type: "string",
    description: "x".repeat(40),
  }));

  it("truncates long schema definitions with a --full escape hatch", async () => {
    const { ctx } = contextFor([
      oneOf("object-schema", { title: "Pets", status: "active", properties: bigProperties, required: [], published_at: "2026-01-01T00:00:00Z" }, { id: "01S1" }),
    ]);
    const out = (await objectsCommand(["type", "schema", "01T1"], ctx)) as Record<string, unknown>;
    const schema = out["schema"] as Record<string, unknown>;
    expect(typeof schema["properties"]).toBe("string");
    expect(schema["properties"]).toContain("truncated");

    const { ctx: fullCtx, calls } = contextFor([
      oneOf("object-schema", { title: "Pets", status: "active", properties: bigProperties, required: [] }, { id: "01S1" }),
    ]);
    await objectsCommand(["type", "schema", "01T1", "--full"], fullCtx);
    expect(calls[0]?.path).toBe("/api/object-types/01T1/current-schema");
  });

  it("draft-schema reports a definitive empty state when none exists", async () => {
    const { ctx, calls } = contextFor([{ data: null }]);
    const out = (await objectsCommand(["type", "draft-schema", "01T1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/object-types/01T1/draft-schema");
    expect(out["result"]).toContain("no draft schema for object type 01T1");
  });
});

describe("objects type records", () => {
  it("pages with page[size] and previews record bodies", async () => {
    const { ctx, calls } = contextFor([
      pageOf("object-record", [{ id: "01T1:::sub-001", record_properties: { service_plan: "Monthly Grooming", visits_per_month: 2 } }], { nextCursor: "cur9" }),
    ]);
    const out = (await objectsCommand(["type", "records", "01T1", "--limit", "5"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/object-types/01T1/object-records");
    expect(calls[0]?.query?.["page[size]"]).toBe(5);
    const rows = out["records"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["id"]).toBe("01T1:::sub-001");
    expect(rows[0]?.["service_plan"]).toBe("Monthly Grooming");
    expect(out["count"]).toBe("1+");
    const help = out["help"] as string[];
    expect(help[0]).toContain("--cursor cur9");
  });
});

describe("objects record get", () => {
  it("url-encodes the compound id", async () => {
    const { ctx, calls } = contextFor([
      oneOf("object-record", { record_properties: { service_plan: "Monthly Grooming" } }, { id: "01T1:::sub-001" }),
    ]);
    const out = (await objectsCommand(["record", "get", "01T1:::sub-001"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/object-records/01T1%3A%3A%3Asub-001");
    const record = out["record"] as Record<string, unknown>;
    expect(record["id"]).toBe("01T1:::sub-001");
  });
});

describe("objects type create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(objectsCommand(["type", "create", "--name", "Smoke Objects"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a JSON:API body with title attributes", async () => {
    const { ctx, calls } = contextFor([oneOf("object-type", { title: "Smoke Objects" }, { id: "01T9" })]);
    const out = (await objectsCommand(
      ["type", "create", "--name", "Smoke Objects", "--description", "throwaway", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/object-types");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "object-type",
        attributes: { title: "Smoke Objects", description: "throwaway" },
      },
    });
    expect(out["created"]).toBe("01T9");
  });
});

describe("objects type delete", () => {
  it("gates loudly and DELETEs the whole family", async () => {
    const gated = contextFor();
    const error = await objectsCommand(["type", "delete", "01T1"], gated.ctx).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "VALIDATION_ERROR" });
    const detail = JSON.stringify(error);
    expect(detail).toContain("schema");
    expect(detail).toContain("object record");
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await objectsCommand(["type", "delete", "01T1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/object-types/01T1");
  });
});

describe("objects schema update", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      objectsCommand(["schema", "update", "01S1", "--schema", '{"status":"active"}'], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("PATCHes the schema json", async () => {
    const { ctx, calls } = contextFor([
      oneOf("object-schema", { title: "Pets", status: "publishing" }, { id: "01S1" }),
    ]);
    const out = (await objectsCommand(
      ["schema", "update", "01S1", "--schema", '{"title":"Pets v2","properties":[{"id":1,"name":"sku","type":"string"}]}', "--status", "active", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/object-schemas/01S1");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "object-schema",
        id: "01S1",
        attributes: {
          title: "Pets v2",
          properties: [{ id: 1, name: "sku", type: "string" }],
          status: "active",
        },
      },
    });
    expect(out["updated"]).toBe("01S1");
  });
});

describe("objects schema relationship", () => {
  it("add is gated and posts spec-shaped relationship data", async () => {
    const gated = contextFor();
    await expect(
      objectsCommand(
        ["schema", "relationship", "add", "01S1", "--target-schema-id", "01S2", "--name", "subscription"],
        gated.ctx,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await objectsCommand(
      ["schema", "relationship", "add", "01S1", "--target-schema-id", "01S2", "--name", "subscription", "--description", "pet's plan", "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/object-schemas/01S1/relationships/object-schemas");
    expect(calls[0]?.body).toEqual({
      data: [{ type: "object-schema", id: "01S2", meta: { name: "subscription", description: "pet's plan" } }],
    });
  });

  it("remove DELETEs with the relationship_id meta", async () => {
    const { ctx, calls } = contextFor([null]);
    await objectsCommand(
      ["schema", "relationship", "remove", "01S1", "--target-schema-id", "01S2", "--relationship-id", "01R1", "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.body).toEqual({
      data: [{ type: "object-schema", id: "01S2", meta: { relationship_id: "01R1" } }],
    });
  });
});

describe("objects record bulk-delete", () => {
  it("is gated and posts the object-records relationship body", async () => {
    const gated = contextFor();
    await expect(
      objectsCommand(["record", "bulk-delete", "--payload", '["01T1:::sub-001"]'], gated.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await objectsCommand(
      ["record", "bulk-delete", "--payload", '["01T1:::sub-001","01T1:::sub-002"]', "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/object-record-bulk-delete-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "object-record-bulk-delete-job",
        relationships: {
          "object-records": {
            data: [
              { type: "object-record", id: "01T1:::sub-001" },
              { type: "object-record", id: "01T1:::sub-002" },
            ],
          },
        },
      },
    });
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(objectsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(objectsCommand(["type", "frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
