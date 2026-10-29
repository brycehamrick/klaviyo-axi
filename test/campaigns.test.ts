import { describe, expect, it } from "vitest";
import { campaignsCommand } from "../src/commands/campaigns.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("campaigns list", () => {
  it("builds spec filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("campaign", [])]);
    await campaignsCommand(
      ["list", "--name-contains", "Fall Sale", "--ids", "C1,C2", "--archived", "false"],
      ctx,
    );
    expect(calls[0]?.path).toBe("/api/campaigns");
    expect(calls[0]?.query?.["filter"]).toBe(
      'contains(name,"Fall Sale"),any(id,["C1","C2"]),equals(archived,false)',
    );
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("campaign", [])]);
    const out = (await campaignsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 campaigns");
    expect(out["count"]).toBe(0);
  });

  it("maps definition attributes into rows", async () => {
    const { ctx } = contextFor([
      pageOf("campaign", [
        { id: "C1", created_at: "2026-02-01T00:00:00Z", definition: { name: "Fall Sale", archived: false } },
      ]),
    ]);
    const out = (await campaignsCommand(["list"], ctx)) as Record<string, unknown>;
    const rows = out["campaigns"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["id"]).toBe("C1");
    expect(rows[0]?.["name"]).toBe("Fall Sale");
    expect(rows[0]?.["created_at"]).toBe("2026-02-01T00:00:00Z");
  });
});

describe("campaigns messages", () => {
  it("lists message rows with status and send_time from the definition", async () => {
    const { ctx, calls } = contextFor([
      pageOf("campaign-message", [
        {
          id: "M1",
          definition: { name: "Fall Sale Email", status: "draft", send_options: { send_time: "2026-11-01T09:00:00Z" } },
        },
      ]),
    ]);
    const out = (await campaignsCommand(["messages", "C1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/campaigns/C1/campaign-messages");
    const rows = out["messages"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["status"]).toBe("draft");
    expect(rows[0]?.["send_time"]).toBe("2026-11-01T09:00:00Z");
  });
});

describe("campaigns message get", () => {
  const payload = {
    data: {
      type: "campaign-message",
      id: "M1",
      attributes: {
        created: "2026-02-01T00:00:00Z",
        updated: "2026-02-01T00:00:00Z",
        definition: { name: "Fall Sale Email", status: "draft" },
      },
    },
    included: [
      {
        type: "campaign-variation",
        id: "V1",
        attributes: {
          definition: {
            name: "Variation A",
            details: { channel: "sms", body: "y".repeat(400), subject: "s".repeat(400) },
          },
        },
      },
    ],
  };

  it("truncates long content with a --full hint", async () => {
    const { ctx, calls } = contextFor([payload]);
    const out = (await campaignsCommand(["message", "get", "M1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/campaign-messages/M1");
    expect(calls[0]?.query?.["include"]).toBe("campaign-variations");
    const variations = out["variations"] as Array<Record<string, unknown>>;
    expect(String(variations[0]?.["body"])).toContain("(truncated");
  });

  it("--full disables truncation", async () => {
    const { ctx } = contextFor([payload]);
    const out = (await campaignsCommand(["message", "get", "M1", "--full"], ctx)) as Record<string, unknown>;
    const variations = out["variations"] as Array<Record<string, unknown>>;
    expect(variations[0]?.["body"]).toBe("y".repeat(400));
  });
});

describe("campaigns clone", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(campaignsCommand(["clone", "C1", "--name", "Copy"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts the exact CampaignCloneQuery body", async () => {
    const { ctx, calls } = contextFor([
      oneOf("campaign", { definition: { name: "Copy" } }, { id: "C9" }),
    ]);
    const out = (await campaignsCommand(["clone", "C1", "--name", "Copy", "--confirm"], ctx)) as Record<
      string,
      unknown
    >;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/campaign-clone");
    expect(calls[0]?.body).toEqual({
      data: { type: "campaign", id: "C1", attributes: { name: "Copy" } },
    });
    expect(out["cloned"]).toBe("C9");
  });
});

describe("campaigns send", () => {
  it("gates with a loud live-audience warning and zero calls without --confirm", async () => {
    const { ctx, calls } = contextFor();
    const error = await campaignsCommand(["send", "C1"], ctx).catch((e: Error & { suggestions?: string[] }) => e);
    expect(error).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
    const text = `${error.message} ${(error.suggestions ?? []).join(" ")}`;
    expect(text).toMatch(/audience|live|email/i);
  });

  it("posts the CampaignSendJobCreateQuery body with --confirm", async () => {
    const { ctx, calls } = contextFor([
      { data: { type: "campaign-send-job", id: "C1", attributes: { status: "processing" } } },
    ]);
    const out = (await campaignsCommand(["send", "C1", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/campaign-send-jobs");
    expect(calls[0]?.body).toEqual({ data: { type: "campaign-send-job", id: "C1" } });
    const job = out["send_job"] as Record<string, unknown>;
    expect(job["status"]).toBe("processing");
  });
});

describe("campaigns message schedule", () => {
  it("gates loudly before any network call", async () => {
    const { ctx, calls } = contextFor();
    const error = await campaignsCommand(
      ["message", "schedule", "M1", "--at", "2026-11-01T09:00:00Z"],
      ctx,
    ).catch((e: Error & { suggestions?: string[] }) => e);
    expect(error).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
    const text = `${error.message} ${(error.suggestions ?? []).join(" ")}`;
    expect(text).toMatch(/audience|live|email/i);
  });

  it("posts the exact CampaignMessageScheduleQuery body", async () => {
    const { ctx, calls } = contextFor([
      { data: { type: "campaign-message-schedule", id: "M1", attributes: {} } },
    ]);
    await campaignsCommand(["message", "schedule", "M1", "--at", "2026-11-01T09:00:00Z", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/campaign-message-schedule");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "campaign-message-schedule",
        attributes: { strategy: "static", send_time: "2026-11-01T09:00:00Z" },
        relationships: { "campaign-message": { data: { type: "campaign-message", id: "M1" } } },
      },
    });
  });
});

describe("campaigns cancel", () => {
  it("PATCHes the cancel action with --confirm only", async () => {
    const gated = contextFor();
    await expect(campaignsCommand(["cancel", "C1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([
      { data: { type: "campaign-send-job", id: "C1", attributes: { status: "cancelled" } } },
    ]);
    const out = (await campaignsCommand(["cancel", "C1", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/campaign-send-jobs/C1");
    expect(calls[0]?.body).toEqual({
      data: { type: "campaign-send-job", id: "C1", attributes: { action: "cancel" } },
    });
    expect(out["cancelled"]).toBe("C1");
  });
});

describe("campaigns report", () => {
  it("posts the CampaignValuesRequestDTO body", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "campaign-values-report",
          attributes: {
            results: [{ groupings: { campaign_id: "C1" }, statistics: { recipients: 250 } }],
          },
        },
      },
    ]);
    const out = (await campaignsCommand(
      ["report", "C1", "--statistics", "recipients,open_rate", "--conversion-metric-id", "MET1"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/campaign-values-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "campaign-values-report",
        attributes: {
          statistics: ["recipients", "open_rate"],
          timeframe: { key: "last_30_days" },
          conversion_metric_id: "MET1",
          filter: 'equals(campaign_id,"C1")',
        },
      },
    });
    expect(out["count"]).toBe(1);
  });

  it("requires the conversion metric id", async () => {
    const { ctx, calls } = contextFor();
    await expect(campaignsCommand(["report", "C1", "--statistics", "recipients"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("unknown subcommand", () => {
  it("fails loud at both dispatch levels", async () => {
    const { ctx } = contextFor();
    await expect(campaignsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(campaignsCommand(["message", "frobnicate", "M1"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
