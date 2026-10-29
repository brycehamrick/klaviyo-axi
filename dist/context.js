import { resolveConfig } from "./lib/env.js";
import { createKlaviyoClient } from "./api/client.js";
export function createCommandContext(deps = {}) {
    const config = resolveConfig();
    const client = createKlaviyoClient(config, deps);
    return { config, client };
}
let cached;
export function getCommandContext() {
    cached ??= createCommandContext();
    return cached;
}
