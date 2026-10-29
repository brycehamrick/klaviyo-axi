import { describe, expect, it } from "vitest";
import { metricsCommand } from "../src/commands/metrics.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("metrics list", () => {
  it("builds equals(integration.name,...) from --integration-name", async () => {
    const { ctx, calls } = contextFor([pageOf("metric", [])]);
    await metricsCommand(["list", "--integration-name", "Klaviyo"], ctx);
    expect(calls[0]?.path).toBe("/api/metrics");
    expect(calls[0]?.query?.["filter"]).toBe('equals(integration.name,"Klaviyo")');
  });

  it("ANDs integration name and category filters", async () => {
    const { ctx, calls } = contextFor([pageOf("metric", [])]);
    await metricsCommand(
      ["list", "--integration-name", "Klaviyo", "--integration-category", "ecommerce"],
      ctx,
    );
    expect(calls[0]?.query?.["filter"]).toBe(
      'equals(integration.name,"Klaviyo"),equals(integration.category,"ecommerce")',
    );
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("metric", [])]);
    const out = (await metricsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 metrics");
  });
});

describe("metrics get / properties", () => {
  it("fetches one metric with integration detail", async () => {
    const { ctx, calls } = contextFor([
      oneOf("metric", { name: "Viewed Product", integration: { name: "Klaviyo", category: "api" } }, { id: "MET1" }),
    ]);
    const out = (await metricsCommand(["get", "MET1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/metrics/MET1");
    const metric = out["metric"] as Record<string, unknown>;
    expect(metric["name"]).toBe("Viewed Product");
    expect(metric["integration_name"]).toBe("Klaviyo");
  });

  it("lists metric properties with datatypes", async () => {
    const { ctx, calls } = contextFor([
      pageOf("metric-property", [
        { id: "MP1", label: "Categories", property: "Categories", inferred_type: "List" },
      ]),
    ]);
    const out = (await metricsCommand(["properties", "MET1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/metrics/MET1/metric-properties");
    const properties = out["properties"] as Array<Record<string, unknown>>;
    expect(properties[0]).toEqual({ id: "MP1", name: "Categories", property: "Categories", datatype: "List" });
  });
});

describe("metrics report (analytics workhorse)", () => {
  it("posts the spec-shaped metric-aggregate body with measurements and datetime range", async () => {
    const payload = {
      data: {
        type: "metric-aggregate",
        id: "agg1",
        attributes: {
          dates: ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"],
          data: [{ dimensions: [], measurements: { count: [3, 4], sum_value: [10.5, 20.25] } }],
        },
        links: { self: "https://a.klaviyo.test/api/metric-aggregates" },
      },
    };
    const { ctx, calls } = contextFor([payload]);
    const out = (await metricsCommand(
      [
        "report",
        "MET1",
        "--measurements",
        "count,sum_value",
        "--since",
        "2026-01-01",
        "--until",
        "2026-02-01",
        "--interval",
        "week",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/metric-aggregates");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "metric-aggregate",
        attributes: {
          metric_id: "MET1",
          measurements: ["count", "sum_value"],
          filter: [
            "greater-or-equal(datetime,2026-01-01T00:00:00Z)",
            "less-than(datetime,2026-02-01T00:00:00Z)",
          ],
          interval: "week",
        },
      },
    });
    expect(out["count"]).toBe(2);
    const rows = out["rows"] as Array<Record<string, unknown>>;
    expect(rows[0]).toEqual({ date: "2026-01-01T00:00:00Z", count: 3, sum_value: 10.5 });
    expect(rows[1]).toEqual({ date: "2026-01-08T00:00:00Z", count: 4, sum_value: 20.25 });
  });

  it("adds by-dimensions and raw filter entries to the body", async () => {
    const payload = {
      data: {
        type: "metric-aggregate",
        id: "agg2",
        attributes: {
          dates: ["2026-01-01T00:00:00Z"],
          data: [{ dimensions: ["gmail.com"], measurements: { count: [1, 2] } }],
        },
        links: {},
      },
    };
    const { ctx, calls } = contextFor([payload]);
    const out = (await metricsCommand(
      [
        "report",
        "MET1",
        "--measurements",
        "unique",
        "--since",
        "2026-01-01",
        "--until",
        "2026-02-01",
        "--by",
        "Email Domain",
        "--filter",
        "equals(Email Domain,gmail.com)",
        "--timezone",
        "America/New_York",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.body).toEqual({
      data: {
        type: "metric-aggregate",
        attributes: {
          metric_id: "MET1",
          measurements: ["unique"],
          filter: [
            "greater-or-equal(datetime,2026-01-01T00:00:00Z)",
            "less-than(datetime,2026-02-01T00:00:00Z)",
            "equals(Email Domain,gmail.com)",
          ],
          by: ["Email Domain"],
          timezone: "America/New_York",
        },
      },
    });
    const rows = out["rows"] as Array<Record<string, unknown>>;
    expect(rows[0]).toEqual({ group: "gmail.com", count: 3 });
  });

  it("requires measurements and a datetime range before any network call", async () => {
    const cases: string[][] = [
      ["report", "MET1", "--since", "2026-01-01", "--until", "2026-02-01"],
      ["report", "MET1", "--measurements", "count"],
      ["report", "MET1", "--measurements", "median", "--since", "2026-01-01", "--until", "2026-02-01"],
    ];
    for (const args of cases) {
      const { ctx, calls } = contextFor();
      await expect(metricsCommand(args, ctx)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      expect(calls).toHaveLength(0);
    }
  });

  it("emits a definitive empty state for empty result data", async () => {
    const payload = {
      data: { type: "metric-aggregate", id: "agg3", attributes: { dates: [], data: [] }, links: {} },
    };
    const { ctx } = contextFor([payload]);
    const out = (await metricsCommand(
      ["report", "MET1", "--measurements", "count", "--since", "2026-01-01", "--until", "2026-02-01"],
      ctx,
    )) as Record<string, unknown>;
    expect(out["result"]).toBe("0 result rows for this query");
    expect(out["count"]).toBe(0);
  });
});

describe("metrics custom", () => {
  it("lists and gets custom metrics (definitions truncated until --full)", async () => {
    const listPayload = pageOf("custom-metric", [{ id: "CM1", name: "Combined purchases", created: "2026-01-01T00:00:00Z" }]);
    const { ctx: listCtx } = contextFor([listPayload]);
    const listOut = (await metricsCommand(["custom", "list"], listCtx)) as Record<string, unknown>;
    expect(listOut["result"] ?? "").not.toBe("0 custom metrics");
    const customs = listOut["custom_metrics"] as Array<Record<string, unknown>>;
    expect(customs[0]?.["name"]).toBe("Combined purchases");

    const longDefinition = { aggregation_method: "value", metric_groups: [{ metric_id: "M".repeat(1200) }] };
    const { ctx: getCtx } = contextFor([
      oneOf("custom-metric", { name: "Combined purchases", definition: longDefinition }, { id: "CM1" }),
    ]);
    const getOut = (await metricsCommand(["custom", "get", "CM1"], getCtx)) as Record<string, unknown>;
    const metric = getOut["custom_metric"] as Record<string, unknown>;
    expect(String(metric["definition"])).toContain("truncated");
  });

  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      metricsCommand(["custom", "create", "--name", "Combined purchases", "--definition", "{}"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);

    const del = contextFor();
    await expect(metricsCommand(["custom", "delete", "CM1"], del.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(del.calls).toHaveLength(0);
  });

  it("posts the spec-shaped CustomMetricCreateQuery body", async () => {
    const definition = { aggregation_method: "value", metric_groups: [{ metric_id: "AAAAAA" }] };
    const { ctx, calls } = contextFor([oneOf("custom-metric", { name: "Combined purchases" }, { id: "CM9" })]);
    const out = (await metricsCommand(
      ["custom", "create", "--name", "Combined purchases", "--definition", JSON.stringify(definition), "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/custom-metrics");
    expect(calls[0]?.body).toEqual({
      data: { type: "custom-metric", attributes: { name: "Combined purchases", definition } },
    });
    expect(out["created"]).toBe("CM9");
  });

  it("PATCHes name and/or definition after the gate", async () => {
    const { ctx, calls } = contextFor([oneOf("custom-metric", { name: "Renamed" }, { id: "CM1" })]);
    await metricsCommand(["custom", "update", "CM1", "--name", "Renamed", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/custom-metrics/CM1");
    expect(calls[0]?.body).toEqual({
      data: { type: "custom-metric", id: "CM1", attributes: { name: "Renamed" } },
    });

    const neither = contextFor();
    await expect(metricsCommand(["custom", "update", "CM1", "--confirm"], neither.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(neither.calls).toHaveLength(0);
  });
});

describe("metrics mapped", () => {
  it("lists mappings with metric and custom-metric targets", async () => {
    const payload = pageOf("mapped-metric", [
      {
        id: "revenue",
        updated: "2026-01-01T00:00:00Z",
        relationships: {
          metric: { data: { type: "metric", id: "MET1" } },
          "custom-metric": { data: { type: "custom-metric", id: "CM1" } },
        },
      },
    ]);
    const { ctx } = contextFor([payload]);
    const out = (await metricsCommand(["mapped", "list"], ctx)) as Record<string, unknown>;
    const mappings = out["mapped_metrics"] as Array<Record<string, unknown>>;
    expect(mappings[0]).toEqual({
      id: "revenue",
      metric_id: "MET1",
      custom_metric_id: "CM1",
      updated: "2026-01-01T00:00:00Z",
    });
  });

  it("rejects unknown mapping types before the network", async () => {
    const { ctx, calls } = contextFor();
    await expect(metricsCommand(["mapped", "get", "churn"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("is gated and PATCHes the spec-shaped relationships body", async () => {
    const gated = contextFor();
    await expect(metricsCommand(["mapped", "update", "revenue", "--metric-id", "MET9"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([
      oneOf(
        "mapped-metric",
        { updated: "2026-01-02T00:00:00Z" },
        {
          id: "revenue",
          relationships: { metric: { data: { type: "metric", id: "MET9" } } },
        },
      ),
    ]);
    const out = (await metricsCommand(
      ["mapped", "update", "revenue", "--metric-id", "MET9", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/mapped-metrics/revenue");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "mapped-metric",
        id: "revenue",
        relationships: { metric: { data: { type: "metric", id: "MET9" } } },
      },
    });
    expect(out["updated"]).toBe("revenue");
    expect((out["mapped_metric"] as Record<string, unknown>)["metric_id"]).toBe("MET9");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(metricsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
