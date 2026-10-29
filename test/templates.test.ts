import { describe, expect, it } from "vitest";
import { templatesCommand } from "../src/commands/templates.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("templates list", () => {
  it("builds contains/any filters from convenience flags and caps page[size] at 10", async () => {
    const { ctx, calls } = contextFor([pageOf("template", [{ id: "T1", name: "Welcome", editor_type: "CODE" }])]);
    const out = (await templatesCommand(
      ["list", "--name-contains", "welcome", "--ids", "T1,T2", "--limit", "50"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/templates");
    expect(calls[0]?.query?.["filter"]).toBe('contains(name,"welcome"),any(id,["T1","T2"])');
    expect(calls[0]?.query?.["page[size]"]).toBe(10);
    expect(out["count"]).toBe(1);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("template", [])]);
    const out = (await templatesCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 templates");
  });
});

describe("templates get", () => {
  it("truncates long html and points at --full", async () => {
    const longHtml = `<p>${"lorem ipsum ".repeat(200)}</p>`;
    const { ctx, calls } = contextFor([
      oneOf("template", { name: "Welcome", editor_type: "CODE", html: longHtml }, { id: "T1" }),
    ]);
    const out = (await templatesCommand(["get", "T1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/templates/T1");
    const template = out["template"] as Record<string, unknown>;
    expect(String(template["html"])).toContain("truncated");
    expect(String(template["html"]).length).toBeLessThan(longHtml.length);
    const help = out["help"] as string[];
    expect(help.join(" ")).toContain("--full");

    const full = contextFor([
      oneOf("template", { name: "Welcome", editor_type: "CODE", html: longHtml }, { id: "T1" }),
    ]);
    const outFull = (await templatesCommand(["get", "T1", "--full"], full.ctx)) as Record<string, unknown>;
    const templateFull = outFull["template"] as Record<string, unknown>;
    expect(templateFull["html"]).toBe(longHtml);
  });
});

describe("universal content", () => {
  it("lists blocks with equals-only name filter", async () => {
    const { ctx, calls } = contextFor([pageOf("template-universal-content", [{ id: "U1", name: "Header" }])]);
    await templatesCommand(["universal", "list", "--name-exact", "Header"], ctx);
    expect(calls[0]?.path).toBe("/api/template-universal-content");
    expect(calls[0]?.query?.["filter"]).toBe('equals(name,"Header")');
  });

  it("gates universal delete before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(templatesCommand(["universal", "delete", "U1"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("translations", () => {
  it("filters by related_resource_id per the documented filter fields", async () => {
    const { ctx, calls } = contextFor([pageOf("translation", [])]);
    const out = (await templatesCommand(["translations", "--template-id", "T1"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.path).toBe("/api/translations");
    expect(calls[0]?.query?.["filter"]).toBe('equals(related_resource_id,"T1")');
    expect(out["result"]).toBe("0 translations");
  });

  it("rejects passing both template and universal content ids", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      templatesCommand(["translations", "--template-id", "T1", "--universal-content-id", "U1"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });
});

describe("conversions", () => {
  it("lists conversion jobs without filters", async () => {
    const { ctx, calls } = contextFor([
      pageOf("template-conversion-job", [{ id: "J1", status: "complete", created_at: "2026-01-01T00:00:00Z" }]),
    ]);
    const out = (await templatesCommand(["conversions", "list"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.path).toBe("/api/template-conversion-jobs");
    expect(out["count"]).toBe(1);
  });

  it("gates conversion job creation before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(templatesCommand(["conversions", "create", "--template-id", "T1"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("templates create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(templatesCommand(["create", "--name", "Smoke", "--html", "<p>hi</p>"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("requires --html for CODE templates", async () => {
    const { ctx, calls } = contextFor();
    await expect(templatesCommand(["create", "--name", "Smoke", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a spec-shaped body with html and default editor_type", async () => {
    const { ctx, calls } = contextFor([oneOf("template", { name: "Smoke" }, { id: "T9" })]);
    const out = (await templatesCommand(
      ["create", "--name", "Smoke", "--html", "<p>hi</p>", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/templates");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "template",
        attributes: { name: "Smoke", editor_type: "CODE", html: "<p>hi</p>" },
      },
    });
    expect(out["created"]).toBe("T9");
  });
});

describe("templates update/delete/clone", () => {
  it("gates update and delete before any network call", async () => {
    const update = contextFor();
    await expect(templatesCommand(["update", "T1", "--name", "New"], update.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(update.calls).toHaveLength(0);

    const del = contextFor();
    await expect(templatesCommand(["delete", "T1"], del.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(del.calls).toHaveLength(0);
  });

  it("clones via /api/template-clone with the id in the body", async () => {
    const { ctx, calls } = contextFor([oneOf("template", { name: "Copy" }, { id: "T2" })]);
    await templatesCommand(["clone", "T1", "--name", "Copy", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/template-clone");
    expect(calls[0]?.body).toEqual({
      data: { type: "template", id: "T1", attributes: { name: "Copy" } },
    });
  });
});

describe("templates render", () => {
  it("posts the context and returns truncated html", async () => {
    const { ctx, calls } = contextFor([
      oneOf("template", { name: "Welcome", html: `<p>${"hey ".repeat(300)}</p>` }, { id: "T1" }),
    ]);
    const out = (await templatesCommand(
      ["render", "--template-id", "T1", "--context", '{"first_name":"Jane"}', "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/template-render");
    expect(calls[0]?.body).toEqual({
      data: { type: "template", id: "T1", attributes: { context: { first_name: "Jane" } } },
    });
    const rendered = out["rendered"] as Record<string, unknown>;
    expect(String(rendered["html"])).toContain("truncated");
  });
});

describe("templates send-test", () => {
  it("gates loudly and names the real email recipient before any network call", async () => {
    const { ctx, calls } = contextFor();
    const error = await templatesCommand(
      ["send-test", "--template-id", "T1", "--email", "someone@example.com"],
      ctx,
    ).catch((e) => e);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.suggestions.join(" ")).toMatch(/email/i);
    expect(error.suggestions.join(" ")).toMatch(/someone@example\.com/);
    expect(calls).toHaveLength(0);
  });

  it("posts a preview send job with recipients and the template relationship", async () => {
    const { ctx, calls } = contextFor([
      oneOf("template-preview-send-job", { status: "queued" }, { id: "J1" }),
    ]);
    const out = (await templatesCommand(
      ["send-test", "--template-id", "T1", "--email", "someone@example.com", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/template-preview-send-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "template-preview-send-job",
        attributes: { recipients: ["someone@example.com"] },
        relationships: { template: { data: { type: "template", id: "T1" } } },
      },
    });
    expect(out["sent"]).toBe("someone@example.com");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(templatesCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
