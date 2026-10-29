import { describe, expect, it } from "vitest";
import { dataSourcesCommand } from "../src/commands/data-sources.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("data-sources list", () => {
  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("data-source", [])]);
    const out = (await dataSourcesCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 data sources");
  });

  it("lists sources with title rows and pagination", async () => {
    const { ctx, calls } = contextFor([
      pageOf("data-source", [{ id: "01D1", title: "Pet Care CRM", namespace: "custom-objects", visibility: "private" }], { nextCursor: "cur7" }),
    ]);
    const out = (await dataSourcesCommand(["list", "--limit", "10"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/data-sources");
    expect(calls[0]?.query?.["page[size]"]).toBe(10);
    const rows = out["data_sources"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["title"]).toBe("Pet Care CRM");
    expect(out["count"]).toBe("1+");
  });

  it("builds the namespace convenience filter", async () => {
    const { ctx, calls } = contextFor([pageOf("data-source", [])]);
    await dataSourcesCommand(["list", "--namespace", "custom-objects"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('equals(namespace,"custom-objects")');
  });
});

describe("data-sources get", () => {
  it("fetches one source with encoded id", async () => {
    const { ctx, calls } = contextFor([
      oneOf("data-source", { title: "Pet Care CRM", visibility: "private", namespace: "custom-objects", description: "crm export" }, { id: "01D1" }),
    ]);
    const out = (await dataSourcesCommand(["get", "01D1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/data-sources/01D1");
    const source = out["data_source"] as Record<string, unknown>;
    expect(source["title"]).toBe("Pet Care CRM");
  });
});

describe("data-sources create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(dataSourcesCommand(["create", "--name", "Smoke Source"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a JSON:API body with title attributes", async () => {
    const { ctx, calls } = contextFor([oneOf("data-source", { title: "Smoke Source" }, { id: "01D9" })]);
    const out = (await dataSourcesCommand(
      ["create", "--name", "Smoke Source", "--description", "throwaway", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/data-sources");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "data-source",
        attributes: { title: "Smoke Source", description: "throwaway" },
      },
    });
    expect(out["created"]).toBe("01D9");
  });
});

describe("data-sources delete", () => {
  it("is gated and DELETEs the source", async () => {
    const gated = contextFor();
    await expect(dataSourcesCommand(["delete", "01D1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await dataSourcesCommand(["delete", "01D1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/data-sources/01D1");
  });
});

describe("data-sources record create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      dataSourcesCommand(["record", "create", "--source-id", "01D1", "--payload", '{"object_record":{"sku":"SAMPLE-1"}}'], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the data-source-record job body per spec", async () => {
    const { ctx, calls } = contextFor([null]);
    const out = (await dataSourcesCommand(
      [
        "record",
        "create",
        "--source-id",
        "01D1",
        "--payload",
        '{"object_record":{"sku":"SAMPLE-1"},"relationships":{"owners":[{"id":"sub-001","email":"alex@example.com"}]}}',
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/data-source-record-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "data-source-record-create-job",
        attributes: {
          "data-source-record": {
            data: {
              type: "data-source-record",
              attributes: {
                record: {
                  object_record: { sku: "SAMPLE-1" },
                  relationships: { owners: [{ id: "sub-001", email: "alex@example.com" }] },
                },
              },
            },
          },
        },
        relationships: {
          "data-source": { data: { type: "data-source", id: "01D1" } },
        },
      },
    });
    expect(out["queued"]).toContain("01D1");
  });
});

describe("data-sources records bulk-create", () => {
  it("is gated and posts the bulk job body per spec", async () => {
    const gated = contextFor();
    await expect(
      dataSourcesCommand(["records", "bulk-create", "--source-id", "01D1", "--payload", '[{"object_record":{"sku":"SAMPLE-1"}}]'], gated.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await dataSourcesCommand(
      [
        "records",
        "bulk-create",
        "--source-id",
        "01D1",
        "--payload",
        '[{"object_record":{"sku":"SAMPLE-1"}},{"object_record":{"sku":"SAMPLE-2"}}]',
        "--confirm",
      ],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/data-source-record-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "data-source-record-bulk-create-job",
        attributes: {
          "data-source-records": {
            data: [
              { type: "data-source-record", attributes: { record: { object_record: { sku: "SAMPLE-1" } } } },
              { type: "data-source-record", attributes: { record: { object_record: { sku: "SAMPLE-2" } } } },
            ],
          },
        },
        relationships: {
          "data-source": { data: { type: "data-source", id: "01D1" } },
        },
      },
    });
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(dataSourcesCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
