import { describe, expect, it } from "vitest";
import { eventsCommand } from "../src/commands/events.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

const EVENT_RELATIONSHIPS = {
  metric: { data: { type: "metric", id: "MET1" } },
  profile: { data: { type: "profile", id: "PRIJ" } },
};

describe("events list", () => {
  it("builds metric and datetime filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("event", [])]);
    await eventsCommand(["list", "--metric-id", "MET1", "--since", "2026-01-01"], ctx);
    expect(calls[0]?.path).toBe("/api/events");
    expect(calls[0]?.query?.["filter"]).toBe(
      'equals(metric_id,"MET1"),greater-or-equal(datetime,"2026-01-01T00:00:00Z")',
    );
  });

  it("ANDs profile and until filters and maps included metric names", async () => {
    const payload = {
      ...pageOf("event", [
        {
          id: "E1",
          datetime: "2026-01-02T03:04:05Z",
          event_properties: { Brand: "Kids Book" },
          relationships: EVENT_RELATIONSHIPS,
        },
      ]),
      included: [{ type: "metric", id: "MET1", attributes: { name: "Viewed Product" } }],
    };
    const { ctx, calls } = contextFor([payload]);
    const out = (await eventsCommand(
      ["list", "--profile-id", "PRIJ", "--until", "2026-02-01", "--include", "metric"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.query?.["filter"]).toBe(
      'equals(profile_id,"PRIJ"),less-or-equal(datetime,"2026-02-01T00:00:00Z")',
    );
    expect(calls[0]?.query?.["include"]).toBe("metric");
    const events = out["events"] as Array<Record<string, unknown>>;
    expect(events[0]?.["metric"]).toBe("Viewed Product");
    expect(events[0]?.["profile_id"]).toBe("PRIJ");
    expect(events[0]?.["datetime"]).toBe("2026-01-02T03:04:05Z");
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("event", [])]);
    const out = (await eventsCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 events");
  });
});

describe("events get", () => {
  it("includes the metric and renders properties", async () => {
    const payload = {
      ...oneOf(
        "event",
        { datetime: "2026-01-02T03:04:05Z", event_properties: { Brand: "Kids Book" } },
        { id: "E1", relationships: EVENT_RELATIONSHIPS },
      ),
      included: [{ type: "metric", id: "MET1", attributes: { name: "Viewed Product" } }],
    };
    const { ctx, calls } = contextFor([payload]);
    const out = (await eventsCommand(["get", "E1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/events/E1");
    expect(calls[0]?.query?.["include"]).toBe("metric");
    const event = out["event"] as Record<string, unknown>;
    expect(event["metric"]).toBe("Viewed Product");
    expect(event["profile_id"]).toBe("PRIJ");
    expect(event["properties"]).toEqual({ Brand: "Kids Book" });
  });
});

describe("events create", () => {
  it("requires --confirm before any network call (including email lookups)", async () => {
    const byId = contextFor();
    await expect(
      eventsCommand(["create", "--metric-name", "Viewed Product", "--profile-id", "PRIJ"], byId.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(byId.calls).toHaveLength(0);

    const byEmail = contextFor();
    await expect(
      eventsCommand(["create", "--metric-name", "Viewed Product", "--profile-email", "a@example.com"], byEmail.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(byEmail.calls).toHaveLength(0);
  });

  it("validates required flags without touching the network", async () => {
    const noMetric = contextFor();
    await expect(eventsCommand(["create", "--profile-id", "PRIJ", "--confirm"], noMetric.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(noMetric.calls).toHaveLength(0);

    const noProfile = contextFor();
    await expect(
      eventsCommand(["create", "--metric-name", "Viewed Product", "--confirm"], noProfile.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(noProfile.calls).toHaveLength(0);
  });

  it("posts the exact EventCreateQueryV2-shaped body", async () => {
    const { ctx, calls } = contextFor([oneOf("event", {}, { id: "E9" })]);
    const out = (await eventsCommand(
      [
        "create",
        "--metric-name",
        "Viewed Product",
        "--profile-id",
        "PRIJ",
        "--properties",
        '{"Brand":"Kids Book"}',
        "--time",
        "2026-01-02",
        "--value",
        "9.99",
        "--value-currency",
        "USD",
        "--unique-id",
        "evt-1",
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/events");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "event",
        attributes: {
          properties: { Brand: "Kids Book" },
          metric: { data: { type: "metric", attributes: { name: "Viewed Product" } } },
          profile: { data: { type: "profile", id: "PRIJ" } },
          time: "2026-01-02T00:00:00Z",
          value: 9.99,
          value_currency: "USD",
          unique_id: "evt-1",
        },
      },
    });
    expect(out["created"]).toBe("E9");
  });

  it("resolves --profile-email to an id only after the confirm gate", async () => {
    const { ctx, calls } = contextFor([
      pageOf("profile", [{ id: "PRIJ9" }]),
      oneOf("event", {}, { id: "E8" }),
    ]);
    await eventsCommand(
      ["create", "--metric-name", "Viewed Product", "--profile-email", "a@example.com", "--confirm"],
      ctx,
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.path).toBe("/api/profiles");
    expect(calls[0]?.query?.["filter"]).toBe('equals(email,"a@example.com")');
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.body).toEqual({
      data: {
        type: "event",
        attributes: {
          properties: {},
          metric: { data: { type: "metric", attributes: { name: "Viewed Product" } } },
          profile: { data: { type: "profile", id: "PRIJ9" } },
        },
      },
    });
  });

  it("fails NOT_FOUND when the email resolves to no profile", async () => {
    const { ctx, calls } = contextFor([pageOf("profile", [])]);
    await expect(
      eventsCommand(
        ["create", "--metric-name", "Viewed Product", "--profile-email", "nobody@example.com", "--confirm"],
        ctx,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(calls).toHaveLength(1);
  });
});

describe("events bulk-create", () => {
  it("is gated and validates entries before any network call", async () => {
    const gated = contextFor();
    await expect(
      eventsCommand([
        "bulk-create",
        "--events",
        '[{"profile_id":"P1","metric_name":"Viewed Product"}]',
      ], gated.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);

    const invalid = contextFor();
    await expect(
      eventsCommand([
        "bulk-create",
        "--events",
        '[{"profile_id":"P1"}]',
        "--confirm",
      ], invalid.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(invalid.calls).toHaveLength(0);
  });

  it("posts the spec-shaped event-bulk-create-job body grouped by profile", async () => {
    const { ctx, calls } = contextFor([oneOf("event-bulk-create-job", {}, { id: "JOB1" })]);
    const out = (await eventsCommand(
      [
        "bulk-create",
        "--events",
        JSON.stringify([
          { profile_id: "P1", metric_name: "Viewed Product", properties: { ProductID: 1111 } },
          { profile_email: "a@example.com", metric_name: "Placed Order", value: 9.99, time: "2026-01-02T03:04:05Z" },
        ]),
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/event-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "event-bulk-create-job",
        attributes: {
          "events-bulk-create": {
            data: [
              {
                type: "event-bulk-create",
                attributes: {
                  profile: { data: { type: "profile", id: "P1" } },
                  events: {
                    data: [
                      {
                        type: "event",
                        attributes: {
                          properties: { ProductID: 1111 },
                          metric: { data: { type: "metric", attributes: { name: "Viewed Product" } } },
                        },
                      },
                    ],
                  },
                },
              },
              {
                type: "event-bulk-create",
                attributes: {
                  profile: { data: { type: "profile", attributes: { email: "a@example.com" } } },
                  events: {
                    data: [
                      {
                        type: "event",
                        attributes: {
                          properties: {},
                          time: "2026-01-02T03:04:05Z",
                          value: 9.99,
                          metric: { data: { type: "metric", attributes: { name: "Placed Order" } } },
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    });
    expect(out["created_job"]).toBe("JOB1");
    expect(out["events"]).toBe(2);
    expect(out["profiles"]).toBe(2);
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(eventsCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
