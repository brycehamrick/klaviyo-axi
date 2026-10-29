import { describe, expect, it } from "vitest";
import { tagsCommand } from "../src/commands/tags.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

function relIds(ids: string[], type = "campaign"): Record<string, unknown> {
  return { data: ids.map((id) => ({ type, id })) };
}

describe("tags list", () => {
  it("builds name filters with Klaviyo's allowed operators and caps page[size] at 50", async () => {
    const { ctx, calls } = contextFor([pageOf("tag", [{ id: "T1", name: "Priority" }])]);
    const out = (await tagsCommand(["list", "--name-contains", "smoke", "--limit", "100"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.path).toBe("/api/tags");
    expect(calls[0]?.query?.["filter"]).toBe('contains(name,"smoke")');
    expect(calls[0]?.query?.["page[size]"]).toBe(50);
    expect(calls[0]?.query?.["include"]).toBe("tag-group");
    expect(out["count"]).toBe(1);
  });

  it("combines contains and equals name filters", async () => {
    const { ctx, calls } = contextFor([pageOf("tag", [])]);
    await tagsCommand(["list", "--name-contains", "prod", "--name-exact", "Q4 Push"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('contains(name,"prod"),equals(name,"Q4 Push")');
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("tag", [])]);
    const out = (await tagsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 tags");
  });
});

describe("tags get", () => {
  it("fetches one tag with an encoded id and side-loads its group", async () => {
    const { ctx, calls } = contextFor([oneOf("tag", { name: "Priority" }, { id: "T1" })]);
    const out = (await tagsCommand(["get", "T1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/tags/T1");
    expect(calls[0]?.query?.["include"]).toBe("tag-group");
    const tag = out["tag"] as Record<string, unknown>;
    expect(tag["name"]).toBe("Priority");
  });
});

describe("tags tagged", () => {
  it("fans out to the four relationship reads and summarizes counts", async () => {
    const { ctx, calls } = contextFor([
      relIds(["C1", "C2"]),
      relIds(["F1"], "flow"),
      relIds([], "list"),
      relIds(["S1"], "segment"),
    ]);
    const out = (await tagsCommand(["tagged", "T1"], ctx)) as Record<string, unknown>;
    expect(calls).toHaveLength(4);
    expect(calls.map((call) => call.path)).toEqual([
      "/api/tags/T1/relationships/campaigns",
      "/api/tags/T1/relationships/flows",
      "/api/tags/T1/relationships/lists",
      "/api/tags/T1/relationships/segments",
    ]);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    const campaigns = out["campaigns"] as Record<string, unknown>;
    expect(campaigns["count"]).toBe(2);
    expect(campaigns["ids"]).toEqual(["C1", "C2"]);
    const lists = out["lists"] as Record<string, unknown>;
    expect(lists["count"]).toBe(0);
  });
});

describe("tags groups", () => {
  it("lists tag groups and emits a definitive empty state", async () => {
    const empty = contextFor([pageOf("tag-group", [])]);
    const out = (await tagsCommand(["groups"], empty.ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 tag groups");

    const { ctx, calls } = contextFor([
      pageOf("tag-group", [{ id: "G1", name: "Theme", exclusive: false, default: false }]),
    ]);
    await tagsCommand(["groups", "--name-exact", "Theme"], ctx);
    expect(calls[0]?.path).toBe("/api/tag-groups");
    expect(calls[0]?.query?.["filter"]).toBe('equals(name,"Theme")');
  });

  it("lists tags inside a group", async () => {
    const { ctx, calls } = contextFor([pageOf("tag", [{ id: "T1", name: "Priority" }])]);
    const out = (await tagsCommand(["group", "tags", "G1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/tag-groups/G1/tags");
    expect(out["count"]).toBe(1);
  });
});

describe("tags create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(tagsCommand(["create", "--name", "Smoke"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a JSON:API body with the tag-group relationship when given", async () => {
    const { ctx, calls } = contextFor([oneOf("tag", { name: "Smoke" }, { id: "T9" })]);
    const out = (await tagsCommand(
      ["create", "--name", "Smoke", "--group-id", "G1", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/tags");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "tag",
        attributes: { name: "Smoke" },
        relationships: { "tag-group": { data: { type: "tag-group", id: "G1" } } },
      },
    });
    expect(out["created"]).toBe("T9");
  });

  it("omits the relationship when no --group-id is given", async () => {
    const { ctx, calls } = contextFor([oneOf("tag", { name: "Solo" }, { id: "T8" })]);
    await tagsCommand(["create", "--name", "Solo", "--confirm"], ctx);
    expect(calls[0]?.body).toEqual({
      data: { type: "tag", attributes: { name: "Solo" } },
    });
  });
});

describe("tags update/delete", () => {
  it("updates a name with PATCH after --confirm", async () => {
    const { ctx, calls } = contextFor([oneOf("tag", { name: "Renamed" }, { id: "T1" })]);
    await tagsCommand(["update", "T1", "--name", "Renamed", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/tags/T1");
    expect(calls[0]?.body).toEqual({
      data: { type: "tag", id: "T1", attributes: { name: "Renamed" } },
    });
  });

  it("gates delete before any network call and mentions the blast radius", async () => {
    const { ctx, calls } = contextFor();
    const error = await tagsCommand(["delete", "T1"], ctx).catch((e) => e);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.suggestions.join(" ")).toMatch(/every campaign, flow, list, and segment/i);
    expect(calls).toHaveLength(0);
  });
});

describe("tags apply/remove", () => {
  it("requires --confirm and exactly one target flag before any network call", async () => {
    const gated = contextFor();
    await expect(tagsCommand(["apply", "T1", "--list-ids", "L1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const tooMany = contextFor();
    await expect(
      tagsCommand(["apply", "T1", "--list-ids", "L1", "--campaign-ids", "C1", "--confirm"], tooMany.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(tooMany.calls).toHaveLength(0);

    const none = contextFor();
    await expect(tagsCommand(["remove", "T1", "--confirm"], none.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(none.calls).toHaveLength(0);
  });

  it("POSTs list relationships with the correct data array", async () => {
    const { ctx, calls } = contextFor([null]);
    const out = (await tagsCommand(["apply", "T1", "--list-ids", "L1,L2", "--confirm"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/tags/T1/relationships/lists");
    expect(calls[0]?.body).toEqual({
      data: [
        { type: "list", id: "L1" },
        { type: "list", id: "L2" },
      ],
    });
    expect(out["result"]).toContain("applied to 2 lists");
  });

  it("DELETEs segment relationships for remove", async () => {
    const { ctx, calls } = contextFor([null]);
    await tagsCommand(["remove", "T1", "--segment-ids", "S1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/tags/T1/relationships/segments");
    expect(calls[0]?.body).toEqual({ data: [{ type: "segment", id: "S1" }] });
  });
});

describe("tag groups write", () => {
  it("creates a group with --confirm", async () => {
    const { ctx, calls } = contextFor([oneOf("tag-group", { name: "Theme" }, { id: "G9" })]);
    await tagsCommand(["group", "create", "--name", "Theme", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/tag-groups");
    expect(calls[0]?.body).toEqual({
      data: { type: "tag-group", attributes: { name: "Theme" } },
    });
  });

  it("gates group delete (deletes every tag inside)", async () => {
    const { ctx, calls } = contextFor();
    const error = await tagsCommand(["group", "delete", "G1"], ctx).catch((e) => e);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.suggestions.join(" ")).toMatch(/every tag inside it/i);
    expect(calls).toHaveLength(0);
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(tagsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
