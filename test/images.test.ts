import { describe, expect, it } from "vitest";
import { imagesCommand } from "../src/commands/images.js";
import { pushTokensCommand } from "../src/commands/push-tokens.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("images list", () => {
  it("pages with page[size] and reports the next cursor", async () => {
    const { ctx, calls } = contextFor([
      pageOf("image", [{ id: "7", name: "Banner", hidden: true }], { nextCursor: "cur9" }),
    ]);
    const out = (await imagesCommand(["list", "--limit", "5"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/images");
    expect(calls[0]?.query?.["page[size]"]).toBe(5);
    expect(out["count"]).toBe("1+");
    const help = out["help"] as string[];
    expect(help[0]).toContain("--cursor cur9");
  });

  it("maps rows to id/name/hidden/updated", async () => {
    const { ctx } = contextFor([
      pageOf("image", [{ id: "7", name: "Banner", hidden: true, updated_at: "2026-01-02T00:00:00Z" }]),
    ]);
    const out = (await imagesCommand(["list"], ctx)) as Record<string, unknown>;
    const rows = out["images"] as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({ id: "7", name: "Banner", hidden: "yes", updated: "2026-01-02T00:00:00Z" });
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("image", [])]);
    const out = (await imagesCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 images in the library");
    expect(out["count"]).toBe(0);
  });
});

describe("images get", () => {
  it("fetches one image with an encoded id", async () => {
    const { ctx, calls } = contextFor([
      oneOf("image", { name: "Banner", image_url: "https://images.example.com/b.jpg", format: "jpeg", size: 1024, hidden: false }, { id: "7" }),
    ]);
    const out = (await imagesCommand(["get", "7"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.path).toBe("/api/images/7");
    const image = out["image"] as Record<string, unknown>;
    expect(image["url"]).toBe("https://images.example.com/b.jpg");
    expect(image["format"]).toBe("jpeg");
    expect(image["size"]).toBe(1024);
  });

  it("URL-encodes tricky ids", async () => {
    const { ctx, calls } = contextFor([oneOf("image", { name: "x" }, { id: "a b/c" })]);
    await imagesCommand(["get", "a b/c"], ctx);
    expect(calls[0]?.path).toBe("/api/images/a%20b%2Fc");
  });
});

describe("images upload-url", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    const p = imagesCommand(["upload-url", "--url", "https://www.example.com/x.jpg"], ctx);
    await expect(p).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(calls).toHaveLength(0);
  });

  it("requires --url", async () => {
    const { ctx, calls } = contextFor();
    await expect(imagesCommand(["upload-url", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts the exact ImageCreateQuery body", async () => {
    const { ctx, calls } = contextFor([
      oneOf("image", { name: "Banner", image_url: "https://www.example.com/x.jpg" }, { id: "99" }),
    ]);
    const out = (await imagesCommand(
      ["upload-url", "--url", "https://www.example.com/x.jpg", "--name", "Banner", "--hidden", "false", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/images");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "image",
        attributes: {
          import_from_url: "https://www.example.com/x.jpg",
          name: "Banner",
          hidden: false,
        },
      },
    });
    expect(out["uploaded"]).toBe("99");
  });

  it("omits optional attributes when flags are absent", async () => {
    const { ctx, calls } = contextFor([oneOf("image", {}, { id: "99" })]);
    await imagesCommand(["upload-url", "--url", "https://www.example.com/x.jpg", "--confirm"], ctx);
    expect(calls[0]?.body).toEqual({
      data: { type: "image", attributes: { import_from_url: "https://www.example.com/x.jpg" } },
    });
  });
});

describe("images update", () => {
  it("PATCHes name and hidden with the exact body", async () => {
    const { ctx, calls } = contextFor([oneOf("image", { name: "Renamed", hidden: true }, { id: "7" })]);
    await imagesCommand(["update", "7", "--name", "Renamed", "--hidden", "true", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/images/7");
    expect(calls[0]?.body).toEqual({
      data: { type: "image", id: "7", attributes: { name: "Renamed", hidden: true } },
    });
  });

  it("makes zero calls without --confirm", async () => {
    const { ctx, calls } = contextFor();
    await expect(imagesCommand(["update", "7", "--name", "X"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("push-token masking (adjacent command, tested here)", () => {
  it("masks tokens to \u2026last4 in list rows and reveals with --full", async () => {
    const token = "925e385b52fb405715f3616c337cc65c";
    const masked = contextFor([pageOf("push-token", [{ id: token, platform: "ios", enablement_status: "AUTHORIZED" }])]);
    const out = (await pushTokensCommand(["list"], masked.ctx)) as Record<string, unknown>;
    const rows = out["push_tokens"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["id"]).toBe(`\u2026c65c`);
    expect(rows[0]?.["id"]).not.toContain(token);

    const full = contextFor([pageOf("push-token", [{ id: token }])]);
    const fullOut = (await pushTokensCommand(["list", "--full"], full.ctx)) as Record<string, unknown>;
    const fullRows = fullOut["push_tokens"] as Array<Record<string, unknown>>;
    expect(fullRows[0]?.["id"]).toBe(token);
  });

  it("masks the token in get output", async () => {
    const token = "abcdef1234567890";
    const { ctx } = contextFor([oneOf("push-token", { platform: "android" }, { id: token })]);
    const out = (await pushTokensCommand(["get", token], ctx)) as Record<string, unknown>;
    const row = out["push_token"] as Record<string, unknown>;
    expect(row["token"]).toBe(`\u20267890`);
    expect(JSON.stringify(out)).not.toContain(token);
  });

  it("makes zero calls on gated create without --confirm", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      pushTokensCommand(["create", "--token", "tok123", "--platform", "ios", "--profile-id", "P1"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(imagesCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("rejects invalid --hidden values", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      imagesCommand(["upload-url", "--url", "https://www.example.com/x.jpg", "--hidden", "maybe", "--confirm"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });
});
