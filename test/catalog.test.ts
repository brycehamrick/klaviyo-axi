import { describe, expect, it } from "vitest";
import { catalogCommand } from "../src/commands/catalog.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("catalog items list", () => {
  it("builds contains(title) + equals(published) filters", async () => {
    const { ctx, calls } = contextFor([pageOf("catalog-item", [])]);
    await catalogCommand(["items", "--title-contains", "Hoodie", "--published", "true"], ctx);
    expect(calls[0]?.path).toBe("/api/catalog-items");
    expect(calls[0]?.query?.["filter"]).toBe('contains(title,"Hoodie"),equals(published,true)');
  });

  it("builds any(ids) + equals(category.id) filters", async () => {
    const { ctx, calls } = contextFor([pageOf("catalog-item", [])]);
    await catalogCommand(["items", "--ids", "I1,I2", "--category-id", "CAT9"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('any(ids,["I1","I2"]),equals(category.id,"CAT9")');
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("catalog-item", [])]);
    const out = (await catalogCommand(["items"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 catalog items");
  });
});

describe("catalog variants list", () => {
  it("builds equals(item.id) + equals(sku) filters", async () => {
    const { ctx, calls } = contextFor([pageOf("catalog-variant", [])]);
    await catalogCommand(["variants", "--item-id", "ITEM1", "--sku", "S1"], ctx);
    expect(calls[0]?.path).toBe("/api/catalog-variants");
    expect(calls[0]?.query?.["filter"]).toBe('equals(item.id,"ITEM1"),equals(sku,"S1")');
  });
});

describe("catalog category items", () => {
  it("lists items of a category with pagination", async () => {
    const { ctx, calls } = contextFor([pageOf("catalog-item", [{ id: "I1", title: "Hoodie" }])]);
    await catalogCommand(["category", "items", "CAT1", "--limit", "5"], ctx);
    expect(calls[0]?.path).toBe("/api/catalog-categories/CAT1/items");
    expect(calls[0]?.query?.["page[size]"]).toBe(5);
  });

  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      catalogCommand(["category", "items", "add", "CAT1", "--item-ids", "I1"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("POSTs the catalog-item relationship body", async () => {
    const { ctx, calls } = contextFor([null]);
    await catalogCommand(["category", "items", "add", "CAT1", "--item-ids", "I1,I2", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/catalog-categories/CAT1/relationships/items");
    expect(calls[0]?.body).toEqual({
      data: [
        { type: "catalog-item", id: "I1" },
        { type: "catalog-item", id: "I2" },
      ],
    });
  });

  it("replaces items with PATCH via set", async () => {
    const { ctx, calls } = contextFor([null]);
    await catalogCommand(["category", "items", "set", "CAT1", "--item-ids", "I9", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/catalog-categories/CAT1/relationships/items");
  });

  it("removes items with DELETE", async () => {
    const { ctx, calls } = contextFor([null]);
    await catalogCommand(["category", "items", "remove", "CAT1", "--item-ids", "I9", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.body).toEqual({ data: [{ type: "catalog-item", id: "I9" }] });
  });
});

describe("catalog item categories", () => {
  it("POSTs the catalog-category relationship body", async () => {
    const { ctx, calls } = contextFor([null]);
    await catalogCommand(["item", "categories", "add", "I1", "--category-ids", "C1,C2", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/catalog-items/I1/relationships/categories");
    expect(calls[0]?.body).toEqual({
      data: [
        { type: "catalog-category", id: "C1" },
        { type: "catalog-category", id: "C2" },
      ],
    });
  });
});

describe("catalog item create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      catalogCommand(
        [
          "item",
          "create",
          "--title",
          "Hoodie",
          "--description",
          "A hoodie",
          "--external-id",
          "h1",
          "--url",
          "https://example.com/p/h1",
        ],
        ctx,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("requires the spec-mandated attributes", async () => {
    const { ctx, calls } = contextFor();
    await expect(catalogCommand(["item", "create", "--title", "Hoodie", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts the exact spec body with attributes + relationships", async () => {
    const { ctx, calls } = contextFor([oneOf("catalog-item", { title: "Hoodie" }, { id: "I9" })]);
    const out = (await catalogCommand(
      [
        "item",
        "create",
        "--title",
        "Hoodie",
        "--description",
        "A warm hoodie",
        "--external-id",
        "EXT-1",
        "--url",
        "https://example.com/p/h1",
        "--price",
        "49.00",
        "--published",
        "true",
        "--category-ids",
        "CAT1,CAT2",
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/catalog-items");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "catalog-item",
        attributes: {
          title: "Hoodie",
          description: "A warm hoodie",
          external_id: "EXT-1",
          url: "https://example.com/p/h1",
          price: 49,
          published: true,
        },
        relationships: {
          categories: {
            data: [
              { type: "catalog-category", id: "CAT1" },
              { type: "catalog-category", id: "CAT2" },
            ],
          },
        },
      },
    });
    expect(out["created"]).toBe("I9");
  });
});

describe("catalog variant create", () => {
  it("posts the spec body with the item relationship", async () => {
    const { ctx, calls } = contextFor([oneOf("catalog-variant", { sku: "HOOD-M" }, { id: "V9" })]);
    await catalogCommand(
      [
        "variant",
        "create",
        "--item-id",
        "ITEM1",
        "--external-id",
        "V-1",
        "--title",
        "Hoodie M",
        "--description",
        "Medium hoodie",
        "--sku",
        "HOOD-M",
        "--price",
        "49.00",
        "--inventory",
        "10",
        "--url",
        "https://example.com/p/h1?variant=m",
        "--confirm",
      ],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/catalog-variants");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "catalog-variant",
        attributes: {
          external_id: "V-1",
          title: "Hoodie M",
          description: "Medium hoodie",
          sku: "HOOD-M",
          inventory_quantity: 10,
          price: 49,
          url: "https://example.com/p/h1?variant=m",
        },
        relationships: { item: { data: { type: "catalog-item", id: "ITEM1" } } },
      },
    });
  });
});

describe("catalog bulk jobs", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      catalogCommand(["bulk", "create-items", "--payload", '[{"type":"catalog-item","attributes":{"title":"x"}}]'], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the catalog-item-bulk-create-job body", async () => {
    const { ctx, calls } = contextFor([
      oneOf("catalog-item-bulk-create-job", { status: "queued" }, { id: "JOB1" }),
    ]);
    const out = (await catalogCommand(
      [
        "bulk",
        "create-items",
        "--payload",
        '[{"type":"catalog-item","attributes":{"external_id":"b1","title":"Bulk","description":"d","url":"https://example.com/b1"}}]',
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/catalog-item-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "catalog-item-bulk-create-job",
        attributes: {
          items: {
            data: [
              {
                type: "catalog-item",
                attributes: {
                  external_id: "b1",
                  title: "Bulk",
                  description: "d",
                  url: "https://example.com/b1",
                },
              },
            ],
          },
        },
      },
    });
    expect(out["job"]).toBe("JOB1");
  });

  it("builds delete-job entries from --ids", async () => {
    const { ctx, calls } = contextFor([null]);
    await catalogCommand(["bulk", "delete-items", "--ids", "I1,I2", "--confirm"], ctx);
    expect(calls[0]?.path).toBe("/api/catalog-item-bulk-delete-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "catalog-item-bulk-delete-job",
        attributes: {
          items: {
            data: [
              { type: "catalog-item", id: "I1" },
              { type: "catalog-item", id: "I2" },
            ],
          },
        },
      },
    });
  });
});

describe("catalog jobs list/get", () => {
  it("maps --type/--status to the right endpoint and filter", async () => {
    const { ctx, calls } = contextFor([pageOf("catalog-item-bulk-create-job", [])]);
    await catalogCommand(["jobs", "list", "--type", "create-items", "--status", "processing"], ctx);
    expect(calls[0]?.path).toBe("/api/catalog-item-bulk-create-jobs");
    expect(calls[0]?.query?.["filter"]).toBe('equals(status,"processing")');
  });

  it("requires a valid --type", async () => {
    const { ctx, calls } = contextFor();
    await expect(catalogCommand(["jobs", "list", "--type", "frobnicate-items"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("fetches one job from the typed endpoint", async () => {
    const { ctx, calls } = contextFor([
      oneOf("catalog-variant-bulk-delete-job", { status: "complete", total_count: 2 }, { id: "JV1" }),
    ]);
    const out = (await catalogCommand(["jobs", "get", "--type", "delete-variants", "JV1"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.path).toBe("/api/catalog-variant-bulk-delete-jobs/JV1");
    const job = out["job"] as Record<string, unknown>;
    expect(job["status"]).toBe("complete");
    expect(job["total_count"]).toBe(2);
  });
});

describe("unknown catalog subcommand", () => {
  it("fails loud with VALIDATION_ERROR", async () => {
    const { ctx } = contextFor();
    await expect(catalogCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
