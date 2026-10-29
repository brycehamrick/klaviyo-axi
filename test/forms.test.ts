import { describe, expect, it } from "vitest";
import { formsCommand } from "../src/commands/forms.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("forms list", () => {
  it("builds name/status/id filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("form", [{ id: "F1", name: "Popup", status: "live" }])]);
    const out = (await formsCommand(
      ["list", "--name-contains", "pop", "--status", "live", "--ids", "F1,F2"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/forms");
    expect(calls[0]?.query?.["filter"]).toBe(
      'contains(name,"pop"),equals(status,"live"),any(id,["F1","F2"])',
    );
    expect(out["count"]).toBe(1);
  });

  it("rejects an unknown --status value before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(formsCommand(["list", "--status", "paused"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("form", [])]);
    const out = (await formsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 forms");
  });
});

describe("forms get", () => {
  it("fetches one form with an encoded id and truncates the definition", async () => {
    const definition = { versions: [{ steps: new Array(50).fill({ type: "step" }) }] };
    const { ctx, calls } = contextFor([
      oneOf("form", { name: "Popup", status: "live", definition }, { id: "F1" }),
    ]);
    const out = (await formsCommand(["get", "F 1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/forms/F%201");
    expect(String(out["definition"])).toContain("truncated");
    const form = out["form"] as Record<string, unknown>;
    expect(form["status"]).toBe("live");
  });
});

describe("forms versions", () => {
  it("lists versions with form_type rows and a type filter", async () => {
    const { ctx, calls } = contextFor([
      pageOf("form-version", [{ id: "V1", form_type: "popup", variation_name: "Main", status: "live" }]),
    ]);
    const out = (await formsCommand(["versions", "F1", "--type", "popup"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/forms/F1/form-versions");
    expect(calls[0]?.query?.["filter"]).toBe('equals(form_type,"popup")');
    expect(out["count"]).toBe(1);

    const empty = contextFor([pageOf("form-version", [])]);
    const emptyOut = (await formsCommand(["versions", "F1"], empty.ctx)) as Record<string, unknown>;
    expect(emptyOut["result"]).toBe("0 versions for this form");
  });

  it("fetches one version by id", async () => {
    const { ctx, calls } = contextFor([
      oneOf("form-version", { form_type: "embed", variation_name: "Footer", status: "draft" }, { id: "V1" }),
    ]);
    const out = (await formsCommand(["version", "get", "V1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/form-versions/V1");
    const version = out["version"] as Record<string, unknown>;
    expect(version["form_type"]).toBe("embed");
  });
});

describe("forms report", () => {
  it("posts a read-only values query without --confirm", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "form-values-report",
          attributes: {
            results: [{ groupings: { form_id: "F1" }, statistics: { viewed_form: 10, submits: 2 } }],
          },
        },
      },
    ]);
    const out = (await formsCommand(["report", "F1", "--timeframe", "last_7_days"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/form-values-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "form-values-report",
        attributes: {
          statistics: ["viewed_form", "submits", "submit_rate"],
          timeframe: { key: "last_7_days" },
          filter: 'equals(form_id,"F1")',
        },
      },
    });
    expect(out["count"]).toBe(1);
  });

  it("rejects unknown statistics before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(formsCommand(["report", "F1", "--statistics", "opens"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a series query with an interval", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "form-series-report",
          attributes: { results: [{ groupings: { form_id: "F1" }, statistics: { viewed_form: [1, 2, 3] } }] },
        },
      },
    ]);
    const out = (await formsCommand(
      ["series", "F1", "--interval", "daily", "--statistics", "viewed_form"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/form-series-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "form-series-report",
        attributes: {
          statistics: ["viewed_form"],
          timeframe: { key: "last_30_days" },
          interval: "daily",
          filter: 'equals(form_id,"F1")',
        },
      },
    });
    expect(out["count"]).toBe(1);
  });
});

describe("forms create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      formsCommand(["create", "--name", "Smoke", "--definition", '{"versions":[]}'], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("requires the spec-mandated definition before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(formsCommand(["create", "--name", "Smoke", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts a spec-shaped body (status draft, ab_test, definition)", async () => {
    const definition = { versions: [] };
    const { ctx, calls } = contextFor([oneOf("form", { name: "Smoke", status: "draft" }, { id: "F9" })]);
    const out = (await formsCommand(
      ["create", "--name", "Smoke", "--definition", '{"versions":[]}', "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/forms");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "form",
        attributes: {
          name: "Smoke",
          status: "draft",
          ab_test: false,
          definition,
        },
      },
    });
    expect(out["created"]).toBe("F9");
  });
});

describe("forms publish", () => {
  it("gates loudly: publishing makes the form live for real visitors", async () => {
    const { ctx, calls } = contextFor();
    const error = await formsCommand(["publish", "F1"], ctx).catch((e) => e);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.suggestions.join(" ")).toMatch(/live on your connected site/i);
    expect(calls).toHaveLength(0);
  });

  it("posts a form-publish-job with the form relationship after --confirm", async () => {
    const { ctx, calls } = contextFor([oneOf("form-publish-job", { status: "complete" }, { id: "J1" })]);
    const out = (await formsCommand(["publish", "F1", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/form-publish-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "form-publish-job",
        relationships: { form: { data: { type: "form", id: "F1" } } },
      },
    });
    expect(out["published"]).toBe("F1");
  });

  it("unpublishes via form-unpublish-jobs", async () => {
    const { ctx, calls } = contextFor([oneOf("form-unpublish-job", { status: "complete" }, { id: "J2" })]);
    const out = (await formsCommand(["unpublish", "F1", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/form-unpublish-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "form-unpublish-job",
        relationships: { form: { data: { type: "form", id: "F1" } } },
      },
    });
    expect(out["unpublished"]).toBe("F1");
  });
});

describe("forms update/delete", () => {
  it("gates update and delete before any network call", async () => {
    const update = contextFor();
    await expect(formsCommand(["update", "F1", "--name", "New"], update.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(update.calls).toHaveLength(0);

    const del = contextFor();
    await expect(formsCommand(["delete", "F1"], del.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(del.calls).toHaveLength(0);
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(formsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
