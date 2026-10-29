import { describe, expect, it } from "vitest";
import { listsCommand } from "../src/commands/lists.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("lists list", () => {
  it("pages with page[size] and reports the next cursor", async () => {
    const { ctx, calls } = contextFor([
      pageOf("list", [{ id: "L1", name: "Newsletter" }], { nextCursor: "cur123" }),
    ]);
    const out = (await listsCommand(["list", "--limit", "5"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/lists");
    expect(calls[0]?.query?.["page[size]"]).toBe(5);
    expect(out["count"]).toBe("1+");
    const help = out["help"] as string[];
    expect(help[0]).toContain("--cursor cur123");
  });

  it("builds equals(email-style) filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("list", [])]);
    await listsCommand(["list", "--name-exact", "Newsletter", "--ids", "L1,L2"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('equals(name,"Newsletter"),any(id,["L1","L2"])');
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("list", [])]);
    const out = (await listsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 lists");
  });
});

describe("lists get", () => {
  it("fetches one list with encoded id", async () => {
    const { ctx, calls } = contextFor([oneOf("list", { name: "Newsletter" }, { id: "L1" })]);
    const out = (await listsCommand(["get", "L1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/lists/L1");
    const list = out["list"] as Record<string, unknown>;
    expect(list["name"]).toBe("Newsletter");
  });
});

describe("lists create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(listsCommand(["create", "--name", "Smoke"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a JSON:API body with the name", async () => {
    const { ctx, calls } = contextFor([oneOf("list", { name: "Smoke" }, { id: "L9" })]);
    const out = (await listsCommand(
      ["create", "--name", "Smoke", "--opt-in-process", "double_opt_in", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/lists");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "list",
        attributes: { name: "Smoke", opt_in_process: "double_opt_in" },
      },
    });
    expect(out["created"]).toBe("L9");
  });
});

describe("lists add/remove members", () => {
  it("adds profile relationships with --confirm", async () => {
    const { ctx, calls } = contextFor([null]);
    await listsCommand(["add", "L1", "--profile-ids", "P1,P2", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/lists/L1/relationships/profiles");
    expect(calls[0]?.body).toEqual({
      data: [{ type: "profile", id: "P1" }, { type: "profile", id: "P2" }],
    });
  });

  it("refuses to run without --confirm or --profile-ids", async () => {
    const gated = contextFor();
    await expect(listsCommand(["add", "L1", "--profile-ids", "P1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const missingIds = contextFor();
    await expect(
      listsCommand(["remove", "L1", "--confirm"], missingIds.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(missingIds.calls).toHaveLength(0);
  });
});

describe("lists delete", () => {
  it("requires --confirm and DELETEs the list", async () => {
    const gated = contextFor();
    await expect(listsCommand(["delete", "L1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await listsCommand(["delete", "L1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/lists/L1");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(listsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
