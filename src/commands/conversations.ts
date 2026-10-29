import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import type { CommandContext } from "../context.js";

export const CONVERSATIONS_HELP = `klaviyo-axi conversations - send messages into SMS/web conversations

subcommands (write, require --confirm):
  conversations message <conversation-id> --body <text>
                                  send a message into an existing conversation

reading conversations:
  There is NO direct conversation GET endpoint. Conversations are read through
  the profile relationship:
    klaviyo-axi profiles conversations <profile-id>

examples:
  klaviyo-axi profiles conversations <profile-id>
  klaviyo-axi conversations message <conversation-id> --body "Your order shipped!" --confirm`;

const MESSAGE_FLAGS: Record<string, FlagDefinition> = {
  body: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

export async function conversationsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "message":
      return conversationsMessage(rest, ctx);
    case "get": {
      // No direct conversation GET exists; validate the id then route agents
      // to the profile relationship view.
      const commandPath = "klaviyo-axi conversations get";
      const { values, positionals } = parseFlags(rest, commandPath, {
        json: { type: "boolean" },
      });
      requirePositional(positionals, 0, "conversation-id", commandPath);
      forbidExtraPositionals(positionals, 1, commandPath);
      const out = compact({
        help_text:
          "Klaviyo has no direct conversation GET endpoint. Conversations are read via the profile relationship: run `klaviyo-axi profiles conversations <profile-id>`.",
        help: [
          "Run `klaviyo-axi profiles conversations <profile-id>` to read conversation threads",
          "Run `klaviyo-axi conversations message <conversation-id> --body <text> --confirm` to reply",
        ],
      });
      return renderResult(out, values["json"] === true);
    }
    case undefined:
    case "--help":
    case "help":
      return { help_text: CONVERSATIONS_HELP };
    default:
      throw new AxiError(
        `unknown conversations subcommand: ${sub} (valid: message)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi conversations --help` to see subcommands"],
      );
  }
}

async function conversationsMessage(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi conversations message";
  const { values, positionals } = parseFlags(args, commandPath, MESSAGE_FLAGS);
  const conversationId = requirePositional(positionals, 0, "conversation-id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const body = requireString(values, "body", commandPath);
  const json = values["json"] === true;
  if (body === undefined) {
    throw new AxiError("conversations message requires --body <text>", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `send a message to the human on the other end of conversation ${conversationId}: "${body.slice(0, 80)}"`,
  );

  await ctx.client.request("POST", "/api/conversation-messages", {
    body: {
      data: {
        type: "conversation-message",
        attributes: { body },
        relationships: {
          conversation: { data: { type: "conversation", id: conversationId } },
        },
      },
    },
  });
  const out = compact({
    sent: conversationId,
    help: [
      "Run `klaviyo-axi profiles conversations <profile-id>` to read the thread",
      "Delivery is accepted asynchronously (HTTP 202)",
    ],
  });
  return renderResult(out, json);
}
