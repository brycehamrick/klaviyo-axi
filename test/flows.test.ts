import { describe, expect, it } from "vitest";
import { flowsCommand } from "../src/commands/flows.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("flows list", () => {
  it("builds contains(name,...) from --name-contains", async () => {
    const { ctx, calls } = contextFor([pageOf("flow", [])]);
    await flowsCommand(["list", "--name-contains", "welcome"], ctx);
    expect(calls[0]?.path).toBe("/api/flows");
    expect(calls[0]?.query?.["filter"]).toBe('contains(name,"welcome")');
  });

  it("combines status, archived, and ids convenience filters", async () => {
    const { ctx, calls } = contextFor([pageOf("flow", [])]);
    await flowsCommand(["list", "--status", "live", "--archived", "false", "--ids", "F1,F2"], ctx);
    expect(calls[0]?.query?.["filter"]).toBe(
      'any(id,["F1","F2"]),equals(status,"live"),equals(archived,false)',
    );
  });

  it("rejects --limit above the endpoint's page max of 50", async () => {
    const { ctx, calls } = contextFor();
    await expect(flowsCommand(["list", "--limit", "100"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("flow", [])]);
    const out = (await flowsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 flows");
  });
});

describe("flows get", () => {
  it("fetches one flow with encoded id and tag ids", async () => {
    const { ctx, calls } = contextFor([
      oneOf(
        "flow",
        { name: "Welcome series", status: "live", trigger_type: "Metric" },
        {
          id: "F1",
          relationships: { tags: { data: [{ type: "tag", id: "T1" }] } },
        },
      ),
    ]);
    const out = (await flowsCommand(["get", "F1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/flows/F1");
    const flow = out["flow"] as Record<string, unknown>;
    expect(flow["name"]).toBe("Welcome series");
    expect(flow["trigger_type"]).toBe("Metric");
    expect(out["tag_ids"]).toEqual(["T1"]);
  });

  it("URL-encodes ids in paths", async () => {
    const { ctx, calls } = contextFor([oneOf("flow", { name: "x" }, { id: "a b" })]);
    await flowsCommand(["get", "a b"], ctx);
    expect(calls[0]?.path).toBe("/api/flows/a%20b");
  });
});

describe("flows actions/messages", () => {
  it("pages flow actions with page[size]", async () => {
    const { ctx, calls } = contextFor([
      pageOf("flow-action", [{ id: "A1", definition: { type: "send-email" } }], { nextCursor: "c1" }),
    ]);
    const out = (await flowsCommand(["actions", "F1", "--limit", "50"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/flows/F1/flow-actions");
    expect(calls[0]?.query?.["page[size]"]).toBe(50);
    const actions = out["actions"] as Array<Record<string, unknown>>;
    expect(actions[0]?.["type"]).toBe("send-email");
    expect(out["count"]).toBe("1+");
  });

  it("lists flow messages of an action", async () => {
    const { ctx, calls } = contextFor([
      pageOf("flow-message", [{ id: "M1", channel: "email", definition: { name: "Welcome email" } }]),
    ]);
    const out = (await flowsCommand(["messages", "A1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/flow-actions/A1/flow-messages");
    const messages = out["messages"] as Array<Record<string, unknown>>;
    expect(messages[0]?.["name"]).toBe("Welcome email");
  });
});

describe("flows report / series (read-only POST)", () => {
  it("posts a flow-values-report body with statistics, timeframe, and flow filter", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "flow-values-report",
          attributes: {
            results: [
              { groupings: { flow_id: "F1" }, statistics: { opens: 123, open_rate: 0.82 } },
            ],
          },
        },
      },
    ]);
    const out = (await flowsCommand(
      ["report", "F1", "--statistics", "opens,open_rate", "--conversion-metric-id", "CV1", "--timeframe", "last_30_days"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/flow-values-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "flow-values-report",
        attributes: {
          statistics: ["opens", "open_rate"],
          timeframe: { key: "last_30_days" },
          conversion_metric_id: "CV1",
          filter: 'equals(flow_id,"F1")',
        },
      },
    });
    const rows = out["rows"] as Array<Record<string, unknown>>;
    expect(rows[0]).toEqual({ flow_id: "F1", opens: 123, open_rate: 0.82 });
  });

  it("builds a custom timeframe from --since/--until and and()s the raw filter", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "flow-series-report",
          attributes: {
            date_times: ["2026-01-05T00:00:00Z", "2026-01-12T00:00:00Z"],
            results: [{ groupings: { flow_id: "F1" }, statistics: { opens: [10, 20] } }],
          },
        },
      },
    ]);
    const out = (await flowsCommand(
      [
        "series",
        "F1",
        "--statistics",
        "opens",
        "--conversion-metric-id",
        "CV1",
        "--interval",
        "weekly",
        "--since",
        "2026-01-01",
        "--until",
        "2026-02-01",
        "--filter",
        'contains-any(send_channel,["email"])',
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/flow-series-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "flow-series-report",
        attributes: {
          statistics: ["opens"],
          timeframe: { start: "2026-01-01T00:00:00Z", end: "2026-02-01T00:00:00Z" },
          conversion_metric_id: "CV1",
          filter: 'and(equals(flow_id,"F1"),contains-any(send_channel,["email"]))',
          interval: "weekly",
        },
      },
    });
    const rows = out["rows"] as Array<Record<string, unknown>>;
    expect(rows).toEqual([
      { flow_id: "F1", date: "2026-01-05T00:00:00Z", opens: 10 },
      { flow_id: "F1", date: "2026-01-12T00:00:00Z", opens: 20 },
    ]);
  });

  it("requires statistics, conversion metric, timeframe, and (series) interval before any call", async () => {
    const cases: string[][] = [
      ["report", "F1", "--conversion-metric-id", "CV1", "--timeframe", "last_30_days"],
      ["report", "F1", "--statistics", "opens", "--timeframe", "last_30_days"],
      ["report", "F1", "--statistics", "opens", "--conversion-metric-id", "CV1"],
      ["series", "F1", "--statistics", "opens", "--conversion-metric-id", "CV1", "--timeframe", "last_30_days"],
    ];
    for (const args of cases) {
      const { ctx, calls } = contextFor();
      await expect(flowsCommand(args, ctx)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      expect(calls).toHaveLength(0);
    }
  });

  it("emits a definitive empty state when there are no result rows", async () => {
    const { ctx } = contextFor([
      { data: { type: "flow-values-report", attributes: { results: [] } } },
    ]);
    const out = (await flowsCommand(
      ["report", "F1", "--statistics", "opens", "--conversion-metric-id", "CV1", "--timeframe", "this_month"],
      ctx,
    )) as Record<string, unknown>;
    expect(out["result"]).toBe("0 values result rows for this flow");
    expect(out["count"]).toBe(0);
  });
});

describe("flows update (status)", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(flowsCommand(["update", "F1", "--status", "draft"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("requires --status and PATCHes the spec-shaped FlowUpdateQuery body", async () => {
    const missingStatus = contextFor();
    await expect(flowsCommand(["update", "F1", "--confirm"], missingStatus.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(missingStatus.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([oneOf("flow", { status: "draft" }, { id: "F1" })]);
    const out = (await flowsCommand(["update", "F1", "--status", "draft", "--confirm"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/flows/F1");
    expect(calls[0]?.body).toEqual({
      data: { type: "flow", id: "F1", attributes: { status: "draft" } },
    });
    expect(out["updated"]).toBe("F1");
    expect(out["status"]).toBe("draft");
  });

  it("rejects statuses outside the spec enum", async () => {
    const { ctx, calls } = contextFor();
    await expect(flowsCommand(["update", "F1", "--status", "paused"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("flows action update", () => {
  it("requires --confirm and PATCHes the encoded definition", async () => {
    const gated = contextFor();
    await expect(
      flowsCommand(["action", "update", "A1", "--definition", '{"type":"time-delay"}'], gated.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([oneOf("flow-action", { definition: { type: "time-delay" } }, { id: "A1" })]);
    await flowsCommand(
      ["action", "update", "A1", "--definition", '{"type":"time-delay"}', "--confirm"],
      ctx,
    );
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/flow-actions/A1");
    expect(calls[0]?.body).toEqual({
      data: { type: "flow-action", id: "A1", attributes: { definition: { type: "time-delay" } } },
    });
  });
});

describe("flows delete", () => {
  it("is gated and DELETEs with a loud confirm preview", async () => {
    const gated = contextFor();
    await expect(flowsCommand(["delete", "F1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("--confirm"),
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await flowsCommand(["delete", "F1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/flows/F1");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(flowsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
