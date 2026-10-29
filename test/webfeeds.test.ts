import { describe, expect, it } from "vitest";
import { webfeedsCommand } from "../src/commands/webfeeds.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("webfeeds list", () => {
  it("defaults to the endpoint page size of 5", async () => {
    const { ctx, calls } = contextFor([pageOf("web-feed", [{ id: "F1", name: "Blog posts" }])]);
    const out = (await webfeedsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.query?.["page[size]"]).toBe(5);
    expect(out["count"]).toBe(1);
  });

  it("builds a contains filter from --name-contains", async () => {
    const { ctx, calls } = contextFor([pageOf("web-feed", [])]);
    await webfeedsCommand(["list", "--name-contains", "Blog"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('contains(name,"Blog")');
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("web-feed", [])]);
    const out = (await webfeedsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 web feeds");
  });
});

describe("webfeeds get", () => {
  it("fetches one feed with encoded id", async () => {
    const { ctx, calls } = contextFor([
      oneOf("web-feed", { name: "Blog posts", url: "https://example.com/f.json" }, { id: "F1" }),
    ]);
    const out = (await webfeedsCommand(["get", "F1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/web-feeds/F1");
    const feed = out["web_feed"] as Record<string, unknown>;
    expect(feed["url"]).toBe("https://example.com/f.json");
  });
});

describe("webfeeds create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      webfeedsCommand(["create", "--name", "Blog posts", "--url", "https://example.com/f.json"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the required attributes with defaults", async () => {
    const { ctx, calls } = contextFor([oneOf("web-feed", { name: "Blog posts" }, { id: "F9" })]);
    await webfeedsCommand(
      ["create", "--name", "Blog posts", "--url", "https://example.com/f.json", "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "web-feed",
        attributes: {
          name: "Blog posts",
          url: "https://example.com/f.json",
          request_method: "get",
          content_type: "json",
        },
      },
    });
  });
});

describe("webfeeds update/delete", () => {
  it("update PATCHes only provided fields", async () => {
    const { ctx, calls } = contextFor([null]);
    await webfeedsCommand(["update", "F1", "--url", "https://example.com/x.xml", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.body).toEqual({
      data: { type: "web-feed", id: "F1", attributes: { url: "https://example.com/x.xml" } },
    });
  });

  it("delete requires --confirm", async () => {
    const gated = contextFor();
    await expect(webfeedsCommand(["delete", "F1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await webfeedsCommand(["delete", "F1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/web-feeds/F1");
  });
});
