import { describe, expect, it } from "vitest";
import { segmentsCommand } from "../src/commands/segments.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

const DEFINITION = JSON.stringify({
  condition_groups: [{ conditions: [{ type: "profile-property" }] }],
});

describe("segments list", () => {
  it("builds spec filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("segment", [])]);
    await segmentsCommand(
      [
        "list",
        "--name-exact",
        "VIP Buyers",
        "--ids",
        "S1,S2",
        "--is-active",
        "true",
        "--is-starred",
        "true",
        "--created-after",
        "2026-01-01",
      ],
      ctx,
    );
    expect(calls[0]?.path).toBe("/api/segments");
    expect(calls[0]?.query?.["filter"]).toBe(
      'equals(name,"VIP Buyers"),any(id,["S1","S2"]),equals(is_active,true),equals(is_starred,true),greater-than(created,"2026-01-01T00:00:00Z")',
    );
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("segment", [])]);
    const out = (await segmentsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 segments");
    expect(out["count"]).toBe(0);
  });

  it("rejects page sizes above Klaviyo's segment max of 10", async () => {
    const { ctx, calls } = contextFor();
    await expect(segmentsCommand(["list", "--limit", "50"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("segments get", () => {
  it("fetches one segment with encoded id and profile_count", async () => {
    const { ctx, calls } = contextFor([
      oneOf("segment", { name: "VIP Buyers", is_active: true, created: "2026-02-03T00:00:00Z" }, { id: "S1" }),
    ]);
    const out = (await segmentsCommand(["get", "S1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/segments/S1");
    expect(calls[0]?.query?.["additional-fields[segment]"]).toBe("profile_count");
    const segment = out["segment"] as Record<string, unknown>;
    expect(segment["name"]).toBe("VIP Buyers");
    expect(segment["is_active"]).toBe(true);
  });
});

describe("segments create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(segmentsCommand(["create", "--name", "Smoke", "--definition", DEFINITION], ctx)).rejects
      .toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts the exact JSON:API body", async () => {
    const { ctx, calls } = contextFor([oneOf("segment", { name: "Smoke" }, { id: "S9" })]);
    const out = (await segmentsCommand(
      ["create", "--name", "Smoke", "--definition", DEFINITION, "--starred", "true", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/segments");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "segment",
        attributes: {
          name: "Smoke",
          definition: { condition_groups: [{ conditions: [{ type: "profile-property" }] }] },
          is_starred: true,
        },
      },
    });
    expect(out["created"]).toBe("S9");
  });

  it("rejects definitions without condition_groups", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      segmentsCommand(["create", "--name", "Smoke", "--definition", '{"nope":1}', "--confirm"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });
});

describe("segments report", () => {
  it("posts the SegmentValuesRequestDTO body and returns rows", async () => {
    const { ctx, calls } = contextFor([
      {
        data: {
          type: "segment-values-report",
          attributes: {
            results: [{ groupings: { segment_id: "S1" }, statistics: { total_members: 42 } }],
          },
        },
      },
    ]);
    const out = (await segmentsCommand(
      ["report", "S1", "--statistics", "total_members,members_added", "--timeframe", "last_90_days"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/segment-values-reports");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "segment-values-report",
        attributes: {
          statistics: ["total_members", "members_added"],
          timeframe: { key: "last_90_days" },
          filter: 'equals(segment_id,"S1")',
        },
      },
    });
    expect(out["count"]).toBe(1);
  });

  it("requires known statistics values", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      segmentsCommand(["report", "S1", "--statistics", "bogus_statistic"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });
});

describe("segments delete", () => {
  it("requires --confirm and DELETEs the segment", async () => {
    const gated = contextFor();
    await expect(segmentsCommand(["delete", "S1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    await segmentsCommand(["delete", "S1", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/segments/S1");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(segmentsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
