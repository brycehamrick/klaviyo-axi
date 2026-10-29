import { describe, expect, it } from "vitest";
import { profilesCommand, resolveProfileIdByEmail } from "../src/commands/profiles.js";
import { contextFor, pageOf, oneOf } from "./helpers.js";

describe("profiles list", () => {
  it("builds equals/any filters from convenience flags", async () => {
    const { ctx, calls } = contextFor([pageOf("profile", [])]);
    await profilesCommand(["list", "--email", "person@example.com", "--ids", "P1,P2"], ctx);
    expect(calls[0]?.path).toBe("/api/profiles");
    expect(calls[0]?.query?.["filter"]).toBe('equals(email,"person@example.com"),any(id,["P1","P2"])');
  });

  it("expands date flags into greater-than/less-than on created/updated", async () => {
    const { ctx, calls } = contextFor([pageOf("profile", [])]);
    await profilesCommand(
      ["list", "--created-after", "2026-01-01", "--updated-before", "2026-03-01T12:00:00Z"],
      ctx,
    );
    expect(calls[0]?.query?.["filter"]).toBe(
      'greater-than(created,"2026-01-01T00:00:00Z"),less-than(updated,"2026-03-01T12:00:00Z")',
    );
  });

  it("emits a definitive empty state", async () => {
    const { ctx } = contextFor([pageOf("profile", [])]);
    const out = (await profilesCommand(["list"], ctx)) as Record<string, unknown>;
    expect(out["result"]).toBe("0 profiles");
  });

  it("reports rows with joined names and a next cursor", async () => {
    const { ctx } = contextFor([
      pageOf(
        "profile",
        [{ id: "P1", email: "person@example.com", first_name: "Ada", last_name: "Lovelace" }],
        { nextCursor: "cur9" },
      ),
    ]);
    const out = (await profilesCommand(["list"], ctx)) as Record<string, unknown>;
    const rows = out["profiles"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["name"]).toBe("Ada Lovelace");
    expect(out["count"]).toBe("1+");
    expect((out["help"] as string[])[0]).toContain("--cursor cur9");
  });
});

describe("profiles get", () => {
  it("parses attributes into compact output", async () => {
    const { ctx, calls } = contextFor([
      oneOf(
        "profile",
        {
          email: "person@example.com",
          first_name: "Ada",
          last_name: "Lovelace",
          organization: "Example Corp",
          created: "2026-01-01T00:00:00Z",
          updated: "2026-02-01T00:00:00Z",
          location: { city: "London", country: "UK" },
          properties: { plan: "pro" },
        },
        { id: "P1" },
      ),
    ]);
    const out = (await profilesCommand(["get", "P1"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/profiles/P1");
    expect(calls[0]?.query?.["include"]).toBe("lists,segments");
    const profile = out["profile"] as Record<string, unknown>;
    expect(profile["id"]).toBe("P1");
    expect(profile["email"]).toBe("person@example.com");
    expect(profile["first_name"]).toBe("Ada");
    expect(profile["organization"]).toBe("Example Corp");
    expect(profile["location"]).toContain("London");
    expect(profile["properties"]).toContain("pro");
  });

  it("requests and renders predictive analytics with --predictive", async () => {
    const { ctx, calls } = contextFor([
      oneOf(
        "profile",
        {
          email: "person@example.com",
          predictive_analytics: {
            historic_clv: 125.5,
            total_clv: 200,
            ranked_channel_affinity: [
              { channel: "email", rank: 1, priority: "high" },
              { channel: "sms", rank: 2, priority: "medium" },
              { channel: "push", rank: 3, priority: "low" },
            ],
          },
        },
        { id: "P1" },
      ),
    ]);
    const out = (await profilesCommand(["get", "P1", "--predictive"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.query?.["additional-fields[profile]"]).toBe("predictive_analytics");
    const pa = out["predictive_analytics"] as Record<string, unknown>;
    expect(pa["historic_clv"]).toBe(125.5);
    expect(String(pa["ranked_channel_affinity"])).toContain("email");
    expect(String(pa["ranked_channel_affinity"])).toContain("…");
  });
});

describe("profiles create", () => {
  it("requires --confirm before any network call", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      profilesCommand(["create", "--email", "person@example.com"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("requires --email", async () => {
    const { ctx, calls } = contextFor();
    await expect(profilesCommand(["create", "--confirm"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(calls).toHaveLength(0);
  });

  it("posts the exact JSON:API body with --confirm", async () => {
    const { ctx, calls } = contextFor([oneOf("profile", { email: "person@example.com" }, { id: "P9" })]);
    const out = (await profilesCommand(
      [
        "create",
        "--email",
        "person@example.com",
        "--first-name",
        "Ada",
        "--last-name",
        "Lovelace",
        "--properties",
        '{"plan":"pro"}',
        "--confirm",
      ],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profiles");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile",
        attributes: {
          email: "person@example.com",
          first_name: "Ada",
          last_name: "Lovelace",
          properties: { plan: "pro" },
        },
      },
    });
    expect(out["created"]).toBe("P9");
  });
});

describe("profiles update / upsert", () => {
  it("requires a change flag and --confirm, with zero calls otherwise", async () => {
    const noFlags = contextFor();
    await expect(profilesCommand(["update", "P1", "--confirm"], noFlags.ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(noFlags.calls).toHaveLength(0);

    const gated = contextFor();
    await expect(
      profilesCommand(["update", "P1", "--first-name", "Ada"], gated.ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(gated.calls).toHaveLength(0);
  });

  it("PATCHes the profile with a JSON:API body", async () => {
    const { ctx, calls } = contextFor([oneOf("profile", { first_name: "Ada" }, { id: "P1" })]);
    await profilesCommand(["update", "P1", "--first-name", "Ada", "--phone-number", "+15550001111", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.path).toBe("/api/profiles/P1");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile",
        id: "P1",
        attributes: { first_name: "Ada", phone_number: "+15550001111" },
      },
    });
  });

  it("upserts via /api/profile-import after the gate", async () => {
    const { ctx, calls } = contextFor([oneOf("profile", { email: "person@example.com" }, { id: "P2" })]);
    const out = (await profilesCommand(
      ["upsert", "--email", "person@example.com", "--organization", "Example Corp", "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profile-import");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile",
        attributes: { email: "person@example.com", organization: "Example Corp" },
      },
    });
    expect(out["upserted"]).toBe("P2");
  });
});

describe("profiles merge", () => {
  it("posts a ProfileMergeQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("profile", {}, { id: "P1" })]);
    await profilesCommand(["merge", "--primary-id", "P1", "--profile-ids", "P2,P3", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profile-merge");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile-merge",
        id: "P1",
        relationships: {
          profiles: { data: [{ type: "profile", id: "P2" }, { type: "profile", id: "P3" }] },
        },
      },
    });
  });
});

describe("profiles subscribe", () => {
  it("gates before any call and mentions email marketing consent", async () => {
    const { ctx, calls } = contextFor();
    const error = await profilesCommand(
      ["subscribe", "--list-id", "L1", "--emails", "person@example.com"],
      ctx,
    ).catch((e: { code?: string; suggestions?: string[] }) => e);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect((error.suggestions ?? []).join(" ").toLowerCase()).toContain("email marketing consent");
    expect(calls).toHaveLength(0);
  });

  it("posts a SubscriptionCreateJobCreateQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("profile-subscription-bulk-create-job", { status: "queued" }, { id: "J1" })]);
    await profilesCommand(
      [
        "subscribe",
        "--list-id",
        "L1",
        "--emails",
        "person@example.com,other@example.com",
        "--consent-source",
        "Marketing Event",
        "--confirm",
      ],
      ctx,
    );
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profile-subscription-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "Marketing Event",
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email: "person@example.com",
                  subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
                },
              },
              {
                type: "profile",
                attributes: {
                  email: "other@example.com",
                  subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
                },
              },
            ],
          },
        },
        relationships: { list: { data: { type: "list", id: "L1" } } },
      },
    });
  });

  it("posts UNSUBSCRIBED consent for unsubscribe", async () => {
    const { ctx, calls } = contextFor([{}]);
    await profilesCommand(["unsubscribe", "--list-id", "L1", "--emails", "person@example.com", "--confirm"], ctx);
    expect(calls[0]?.path).toBe("/api/profile-subscription-bulk-delete-jobs");
    const body = calls[0]?.body as { data: { type: string; attributes: { profiles: { data: unknown[] } } } };
    expect(body.data.type).toBe("profile-subscription-bulk-delete-job");
    expect(JSON.stringify(body.data.attributes.profiles.data)).toContain("UNSUBSCRIBED");
  });
});

describe("profiles suppress", () => {
  it("gates with account-wide language and zero calls", async () => {
    const { ctx, calls } = contextFor();
    const error = await profilesCommand(["suppress", "--emails", "person@example.com"], ctx).catch(
      (e: { code?: string; suggestions?: string[] }) => e,
    );
    expect(error.code).toBe("VALIDATION_ERROR");
    expect((error.suggestions ?? []).join(" ").toLowerCase()).toContain("entire account");
    expect(calls).toHaveLength(0);
  });

  it("posts a SuppressionCreateJobCreateQuery body", async () => {
    const { ctx, calls } = contextFor([oneOf("profile-suppression-bulk-create-job", { status: "queued" }, { id: "J2" })]);
    await profilesCommand(["suppress", "--emails", "person@example.com", "--confirm"], ctx);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profile-suppression-bulk-create-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile-suppression-bulk-create-job",
        attributes: {
          profiles: {
            data: [{ type: "profile", attributes: { email: "person@example.com" } }],
          },
        },
      },
    });
  });
});

describe("profiles bulk-import + import-jobs", () => {
  it("validates --profiles is a JSON array before gating", async () => {
    const { ctx, calls } = contextFor();
    await expect(
      profilesCommand(["bulk-import", "--list-id", "L1", "--profiles", '{"email":"x@example.com"}', "--confirm"], ctx),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(calls).toHaveLength(0);
  });

  it("posts a ProfileImportJobCreateQuery body and reports the job", async () => {
    const { ctx, calls } = contextFor([
      oneOf("profile-bulk-import-job", { status: "queued", total_count: 1 }, { id: "J3" }),
    ]);
    const out = (await profilesCommand(
      ["bulk-import", "--list-id", "L1", "--profiles", '[{"email":"person@example.com"}]', "--confirm"],
      ctx,
    )) as Record<string, unknown>;
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/api/profile-bulk-import-jobs");
    expect(calls[0]?.body).toEqual({
      data: {
        type: "profile-bulk-import-job",
        attributes: {
          profiles: {
            data: [{ type: "profile", attributes: { email: "person@example.com" } }],
          },
        },
        relationships: { lists: { data: [{ type: "list", id: "L1" }] } },
      },
    });
    expect(out["job_id"]).toBe("J3");
  });

  it("lists import jobs with a status convenience filter", async () => {
    const { ctx, calls } = contextFor([pageOf("profile-bulk-import-job", [])]);
    const out = (await profilesCommand(["import-jobs", "list", "--status", "queued"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/profile-bulk-import-jobs");
    expect(calls[0]?.query?.["filter"]).toBe('equals(status,"queued")');
    expect(out["result"]).toBe("0 import jobs");
  });

  it("gets one job and its errors", async () => {
    const { ctx, calls } = contextFor([
      oneOf("profile-bulk-import-job", { status: "complete", total_count: 2, failed_count: 1 }, { id: "J3" }),
      pageOf("import-error", [
        {
          id: "E1",
          code: "invalid",
          title: "Invalid input",
          detail:
            "The payload provided in the request is invalid because the email attribute is missing on the profile at index 0 and several other required attributes were not supplied either.",
        },
      ]),
    ]);
    const job = (await profilesCommand(["import-jobs", "get", "J3"], ctx)) as Record<string, unknown>;
    expect(calls[0]?.path).toBe("/api/profile-bulk-import-jobs/J3");
    expect((job["job"] as Record<string, unknown>)["status"]).toBe("complete");

    const errors = (await profilesCommand(["import-jobs", "errors", "J3"], ctx)) as Record<string, unknown>;
    expect(calls[1]?.path).toBe("/api/profile-bulk-import-jobs/J3/import-errors");
    const rows = errors["errors"] as Array<Record<string, unknown>>;
    expect(rows[0]?.["code"]).toBe("invalid");
    expect(rows[0]?.["detail"]).toContain("…");
  });
});

describe("profiles delete (GDPR)", () => {
  it("gates loudly with zero calls, including no email lookup", async () => {
    const { ctx, calls } = contextFor();
    const error = await profilesCommand(["delete", "person@example.com"], ctx).catch(
      (e: { code?: string; message?: string }) => e,
    );
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(String(error.message)).toMatch(/irreversibly/i);
    expect(String(error.message)).toContain("beyond removing");
    expect(calls).toHaveLength(0);
  });

  it("resolves the email after the gate, then posts a deletion job", async () => {
    const { ctx, calls } = contextFor([
      pageOf("profile", [{ id: "P1", email: "person@example.com" }]),
      oneOf("data-privacy-deletion-job", {}, { id: "D1" }),
    ]);
    const out = (await profilesCommand(["delete", "person@example.com", "--confirm"], ctx)) as Record<string, unknown>;
    expect(calls).toHaveLength(2);
    expect(calls[0]?.path).toBe("/api/profiles");
    expect(calls[0]?.query?.["filter"]).toBe('equals(email,"person@example.com")');
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.path).toBe("/api/data-privacy-deletion-jobs");
    expect(calls[1]?.body).toEqual({
      data: {
        type: "data-privacy-deletion-job",
        attributes: {
          profile: { data: { type: "profile", id: "P1", attributes: { email: "person@example.com" } } },
        },
      },
    });
    expect(out["profile_id"]).toBe("P1");
  });
});

describe("resolveProfileIdByEmail", () => {
  it("resolves the first matching profile id", async () => {
    const { ctx, calls } = contextFor([pageOf("profile", [{ id: "P7", email: "person@example.com" }])]);
    const id = await resolveProfileIdByEmail(ctx, "person@example.com", "klaviyo-axi test");
    expect(id).toBe("P7");
    expect(calls[0]?.query?.["filter"]).toBe('equals(email,"person@example.com")');
  });

  it("throws NOT_FOUND when nothing matches", async () => {
    const { ctx } = contextFor([pageOf("profile", [])]);
    await expect(
      resolveProfileIdByEmail(ctx, "missing@example.com", "klaviyo-axi test"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("unknown subcommand", () => {
  it("fails loud with the valid set", async () => {
    const { ctx } = contextFor();
    await expect(profilesCommand(["frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(profilesCommand(["import-jobs", "frobnicate"], ctx)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
