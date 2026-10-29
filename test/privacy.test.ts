import { describe, expect, it } from "vitest";
import { privacyCommand } from "../src/commands/privacy.js";
import { contextFor, oneOf } from "./helpers.js";

describe("privacy delete gate", () => {
  it("throws VALIDATION_ERROR mentioning irreversible/permanent before ANY network call", async () => {
    const { ctx, calls } = contextFor();
    const p = privacyCommand(["delete", "someone@example.com"], ctx);
    await expect(p).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(p).rejects.toThrow(/irreversible|permanent/i);
    await expect(calls).toHaveLength(0);
  });

  it("gate text spells out the consequences (analytics history, 7 days)", async () => {
    const { ctx, calls } = contextFor();
    const p = privacyCommand(["delete", "someone@example.com"], ctx);
    await expect(p).rejects.toThrow(/analytics/i);
    await expect(p).rejects.toThrow(/7 days/i);
    await expect(p).rejects.toThrow(/cannot be undone/i);
    await expect(calls).toHaveLength(0);
  });

  it("requires an email positional, with zero calls", async () => {
    const { ctx, calls } = contextFor();
    await expect(privacyCommand(["delete"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("privacy delete with --confirm", () => {
  it("posts the exact DataPrivacyCreateDeletionJobQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("data-privacy-deletion-job", { status: "requested" }, { id: "JOB1" })]);
    const out = (await privacyCommand(["delete", "someone@example.com", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/data-privacy-deletion-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "data-privacy-deletion-job",
        attributes: {
          profile: {
            data: {
              type: "profile",
              attributes: { email: "someone@example.com" },
            },
          },
        },
      },
    });
    const job = out["deletion_job"] as Record<string, unknown>;
    expect(job["id"]).toBe("JOB1");
    expect(out["result"]).toContain("someone@example.com");
    expect(out["result"]).toContain("7 days");
  });

  it("tolerates the async 202 empty body", async () => {
    const { ctx, calls } = contextFor([null]);
    const out = (await privacyCommand(["delete", "someone@example.com", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    const job = out["deletion_job"] as Record<string, unknown>;
    expect(job["id"]).toBe("submitted");
  });
});

describe("privacy help + unknown subcommand", () => {
  it("returns help text without touching the network", async () => {
    const { ctx, calls } = contextFor();
    const out = (await privacyCommand([], ctx)) as Record<string, unknown>;
    expect(typeof out["help_text"]).toBe("string");
    expect(calls).toHaveLength(0);
  });

  it("fails loud for unknown subcommands", async () => {
    const { ctx, calls } = contextFor();
    await expect(privacyCommand(["export"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});
