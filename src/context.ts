import { resolveConfig, type KlaviyoConfig } from "./lib/env.js";
import { createKlaviyoClient, type KlaviyoClient, type KlaviyoClientDeps } from "./api/client.js";

/**
 * Shared command context. Commands receive it lazily so `--help` and version
 * probing never construct a client. Tests construct their own with an
 * injected fetch implementation.
 */

export interface CommandContext {
  config: KlaviyoConfig;
  client: KlaviyoClient;
}

export function createCommandContext(deps: KlaviyoClientDeps = {}): CommandContext {
  const config = resolveConfig();
  const client = createKlaviyoClient(config, deps);
  return { config, client };
}

let cached: CommandContext | undefined;

export function getCommandContext(): CommandContext {
  cached ??= createCommandContext();
  return cached;
}
