import { describe, expect, it } from "vitest";
import { webhooksCommand } from "../src/commands/webhooks.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("webhooks list", () => {
  it("maps rows to id/name/endpoint/enabled/topics", async () => {
    const { ctx, calls } = contextFor([
      pageOf("webhook", [
        {
          id: "WH1",
          name: "SMS events",
          endpoint_url: "https://www.example.com/very/long/webhook/path/that/is/truncated",
          enabled: true,
          relationships: {
            "webhook-topics": {
              data: [{ type: "webhook-topic", id: "event:klaviyo.sent_sms" }],
            },
          },
        },
      ]),
    ]);
    const out = (await webhooksCommand(["list"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/webhooks");
    const rows = out["webhooks"] as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({ id: "WH1", name: "SMS events", enabled: "yes" });
    expect(rows[0]?.["topics"]).toBe("event:klaviyo.sent_sms");
    // Long endpoint URLs are truncated with an ellipsis, never shown whole.
    expect(rows[0]?.["endpoint"]).toMatch(/\u2026$/);
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("webhook", [])]);
    const out = (await webhooksCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 webhooks");
    expect(out["count"]).toBe(0);
  });
});

describe("webhooks get", () => {
  it("fetches one webhook with its topics", async () => {
    const { ctx, calls } = contextFor([
      oneOf(
        "webhook",
        { name: "SMS events", endpoint_url: "https://www.example.com/hook", enabled: true },
        {
          id: "WH1",
          relationships: {
            "webhook-topics": {
              data: [
                { type: "webhook-topic", id: "event:klaviyo.sent_sms" },
                { type: "webhook-topic", id: "event:klaviyo.received_sms" },
              ],
            },
          },
        },
      ),
    ]);
    const out = (await webhooksCommand(["get", "WH1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.path).toBe("/api/webhooks/WH1");
    expect(out["topics"]).toEqual(["event:klaviyo.sent_sms", "event:klaviyo.received_sms"]);
  });
});

describe("webhooks topics", () => {
  it("lists topic ids and one topic by id", async () => {
    const topics = contextFor([pageOf("webhook-topic", [{ id: "event:klaviyo.sent_sms" }])]);
    const out = (await webhooksCommand(["topics"], topics.ctx)) as Record<string, unknown>;
    const rows = out["topics"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["topic"]).toBe("event:klaviyo.sent_sms");

    const one = contextFor([oneOf("webhook-topic", {}, { id: "event:klaviyo.sent_sms" })]);
    const oneOut = (await webhooksCommand(["topic", "get", "event:klaviyo.sent_sms"], one.ctx)) as Record<string, unknown>;
    const oneCalls = one.calls;
    expect(oneCalls[0]?.path).toBe(`/api/webhook-topics/${encodeURIComponent("event:klaviyo.sent_sms")}`);
    const topic = oneOut["topic"] as Record<string, unknown>;
    expect(topic["id"]).toBe("event:klaviyo.sent_sms");
  });

  it("emits a definitive empty state for topics", async () => {
    const { ctx } = contextFor([pageOf("webhook-topic", [])]);
    const out = (await webhooksCommand(["topics"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 webhook topics available to this account");
  });
});

describe("webhooks create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    const p = webhooksCommand(
      ["create", "--name", "My Webhook", "--url", "https://www.example.com/hook", "--secret", "shh", "--topic", "event:klaviyo.sent_sms"],
      ctx,
    );
    await expect(p).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(calls).toHaveLength(0);
  });

  it("requires name, url, secret, and topic (spec-required fields)", async () => {
    const missingSecret = contextFor();
    await expect(
      webhooksCommand(["create", "--name", "n", "--url", "https://www.example.com/hook", "--topic", "event:klaviyo.sent_sms", "--confirm"], missingSecret.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(missingSecret.calls).toHaveLength(0);

    const missingTopic = contextFor();
    await expect(
      webhooksCommand(["create", "--name", "n", "--url", "https://www.example.com/hook", "--secret", "shh", "--confirm"], missingTopic.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(missingTopic.calls).toHaveLength(0);
  });

  it("posts the exact WebhookCreateQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("webhook", { name: "My Webhook", endpoint_url: "https://www.example.com/hook" }, { id: "WH9" })]);
    const out = (await webhooksCommand(
      [
        "create",
        "--name", "My Webhook",
        "--url", "https://www.example.com/hook",
        "--secret", "shh-secret",
        "--description", "A webhook for sms events",
        "--topic", "event:klaviyo.sent_sms,event:klaviyo.received_sms",
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/webhooks");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "webhook",
        attributes: {
          name: "My Webhook",
          description: "A webhook for sms events",
          endpoint_url: "https://www.example.com/hook",
          secret_key: "shh-secret",
        },
        relationships: {
          "webhook-topics": {
            data: [
              { type: "webhook-topic", id: "event:klaviyo.sent_sms" },
              { type: "webhook-topic", id: "event:klaviyo.received_sms" },
            ],
          },
        },
      },
    });
    expect(out["created"]).toBe("WH9");
  });
});

describe("webhooks update", () => {
  it("makes zero calls without --confirm", async () => {
    const { ctx, calls } = contextFor();
    await expect(webhooksCommand(["update", "WH1", "--enabled", "false"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("sends the exact WebhookPartialUpdateQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("webhook", { name: "My Webhook", enabled: false }, { id: "WH1" })]);
    await webhooksCommand(["update", "WH1", "--enabled", "false", "--url", "https://www.example.com/new", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/webhooks/WH1");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "webhook",
        id: "WH1",
        attributes: { endpoint_url: "https://www.example.com/new", enabled: false },
      },
    });
  });
});

describe("webhooks delete", () => {
  it("requires --confirm and DELETEs the webhook", async () => {
    const gated = contextFor();
    await expect(webhooksCommand(["delete", "WH1"], gated.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(gated.calls).toHaveLength(0);

    const { ctx, calls } = contextFor([null]);
    const out = (await webhooksCommand(["delete", "WH1", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.path).toBe("/api/webhooks/WH1");
    expect(out["deleted"]).toBe("WH1");
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(webhooksCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(webhooksCommand(["topic", "frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
