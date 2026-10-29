import { describe, expect, it } from "vitest";
import { reviewsCommand } from "../src/commands/reviews.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("reviews list", () => {
  it("builds equals(status) + equals(rating) filters", async () => {
    const { ctx, calls } = contextFor([pageOf("review", [])]);
    await reviewsCommand(["list", "--status", "pending", "--rating", "5"], ctx);
    expect(calls[0]?.path).toBe("/api/reviews");
    expect(calls[0]?.query?.["filter"]).toBe('equals(rating,5),equals(status,"pending")');
  });

  it("builds equals(item.id) + any(id) filters", async () => {
    const { ctx, calls } = contextFor([pageOf("review", [])]);
    await reviewsCommand(["list", "--item-id", "ITEM1", "--ids", "R1,R2"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe('any(id,["R1","R2"]),equals(item.id,"ITEM1")');
  });

  it("flattens the status object into rows", async () => {
    const { ctx } = contextFor([
      pageOf("review", [
        { id: "R1", rating: 5, title: "Great", status: { value: "published" }, created: "2026-01-01T00:00:00Z" },
      ]),
    ]);
    const out = (await reviewsCommand(["list"], ctx)) as Record<string, unknown>;
    const rows = out["reviews"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["status"]).toBe("published");
    expect(rows[0]?.["rating"]).toBe(5);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("review", [])]);
    const out = (await reviewsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 reviews");
  });
});

describe("reviews get", () => {
  it("shows rating, content, author, product and flattened status", async () => {
    const { ctx, calls } = contextFor([
      oneOf(
        "review",
        {
          rating: 4,
          title: "Solid",
          content: "Nice product",
          status: { value: "published" },
          author: "Avery",
          product: { name: "Hoodie", url: "https://example.com/p/h1" },
          created: "2026-01-01T00:00:00Z",
          updated: "2026-01-02T00:00:00Z",
        },
        { id: "R1" },
      ),
    ]);
    const out = (await reviewsCommand(["get", "R1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/reviews/R1");
    const review = out["review"] as Record<string, unknown>;
    expect(review["content"]).toBe("Nice product");
    expect(review["status"]).toBe("published");
    expect(review["product"]).toBe("Hoodie");
  });

  it("truncates long content with a --full hint", async () => {
    const { ctx } = contextFor([
      oneOf("review", { content: "x".repeat(600) }, { id: "R1" }),
    ]);
    const out = (await reviewsCommand(["get", "R1"], ctx)) as Record<string, unknown>;
    const review = out["review"] as Record<string, unknown>;
    expect(String(review["content"])).toContain("(truncated, 600 chars total");
    const help = (out["help"] as string[]).join(" ");
    expect(help).toContain("--full");
  });
});

describe("reviews update", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(reviewsCommand(["update", "R1", "--status", "published"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("requires a valid status", async () => {
    const { ctx, calls } = contextFor();
    await expect(reviewsCommand(["update", "R1", "--status", "virAL", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("PATCHes the spec status object", async () => {
    const { ctx, calls } = contextFor([oneOf("review", { status: { value: "published" } }, { id: "R1" })]);
    const out = (await reviewsCommand(["update", "R1", "--status", "published", "--confirm"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/reviews/R1");
    expect(calls[0]?.body).toEqual({
      data: { type: "review", id: "R1", attributes: { status: { value: "published" } } },
    });
    expect(out["status"]).toBe("published");
  });

  it("requires a rejection reason when rejecting", async () => {
    const { ctx, calls } = contextFor();
    await expect(reviewsCommand(["update", "R1", "--status", "rejected", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("PATCHes rejected with a reason object", async () => {
    const { ctx, calls } = contextFor([oneOf("review", { status: { value: "rejected" } }, { id: "R1" })]);
    await reviewsCommand(
      ["update", "R1", "--status", "rejected", "--rejection-reason", "fake", "--confirm"],
      ctx,
    );
    expect(calls[0]?.body).toEqual({
      data: {
        type: "review",
        id: "R1",
        attributes: {
          status: { value: "rejected", rejection_reason: { reason: "fake" } },
        },
      },
    });
  });
});

describe("unknown reviews subcommand", () => {
  it("fails loud with VALIDATION_ERROR", async () => {
    const { ctx } = contextFor();
    await expect(reviewsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
