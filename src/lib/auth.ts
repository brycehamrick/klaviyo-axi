import { AxiError } from "axi-sdk-js";
import type { CommandContext } from "../context.js";

/** Fail fast with actionable guidance when KLAVIYO_API_KEY is not set. */
export function requireApiKey(ctx: CommandContext, commandPath: string): void {
  if (ctx.config.apiKey === undefined) {
    throw new AxiError(
      `${commandPath} requires KLAVIYO_API_KEY`,
      "AUTH_REQUIRED",
      [
        "Create a private API key at Klaviyo > Settings > Configurations > API Keys",
        "https://www.klaviyo.com/settings/account/api-keys",
        "Export it: export KLAVIYO_API_KEY=... (or put it in ./.env)",
      ],
    );
  }
}

/** Fail fast for /client endpoints, which authenticate with the public site id. */
export function requirePublicKey(ctx: CommandContext, commandPath: string): void {
  if (ctx.config.publicKey === undefined) {
    throw new AxiError(
      `${commandPath} requires KLAVIYO_PUBLIC_KEY (your 6-character site id)`,
      "AUTH_REQUIRED",
      [
        "Find it at Klaviyo > Settings > API Keys > Public API Key",
        "Export it: export KLAVIYO_PUBLIC_KEY=... (or put it in ./.env)",
      ],
    );
  }
}
