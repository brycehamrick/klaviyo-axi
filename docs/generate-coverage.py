"""Regenerate docs/endpoint-coverage.md from the Klaviyo OpenAPI spec.

Usage: python3 docs/generate-coverage.py /path/to/stable.json
The spec is fetched from https://github.com/klaviyo/openapi (openapi/stable.json).
"""

import importlib.util
import json
import sys
from collections import defaultdict

_spec = importlib.util.spec_from_file_location("endpoint_mapping", "docs/endpoint-mapping.py")
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
MAPPING = _mod.MAPPING  # noqa: E402


def main(spec_path: str) -> None:
    spec = json.load(open(spec_path))
    revision = spec["info"]["version"]

    groups: dict[str, list[tuple[str, str, str, str]]] = defaultdict(list)
    dedicated = inline = escape = 0
    missing = []

    for path, methods in sorted(spec["paths"].items()):
        for method, op in methods.items():
            if method not in ("get", "post", "put", "patch", "delete"):
                continue
            oid = op.get("operationId", "?")
            surface = MAPPING.get(oid)
            if surface is None:
                missing.append(oid)
                surface = "api"
            if surface.startswith("inline:"):
                kind = "inline"
                inline += 1
            elif surface.startswith("api"):
                kind = "escape"
                escape += 1
            else:
                kind = "dedicated"
                dedicated += 1
            parts = path.strip("/").split("/")
            group = parts[1] if parts[0] in ("api", "client") else parts[0]
            groups[group].append((method.upper(), path, oid, surface))

    total = dedicated + inline + escape
    out = []
    out.append("# Endpoint coverage")
    out.append("")
    out.append(
        f"Every operation in the Klaviyo OpenAPI spec (revision **{revision}**, "
        f"{total} operations) is reachable through this CLI. Operations are either "
        "exposed through a dedicated, agent-ergonomic subcommand, surfaced inline "
        "by a related read (relationship-id endpoints), or reachable through the "
        "`klaviyo-axi api` raw escape hatch."
    )
    out.append("")
    out.append(f"- **{dedicated}** operations with dedicated subcommands")
    out.append(f"- **{inline}** operations surfaced inline by parent reads (id lists, includes)")
    out.append(f"- **{escape}** operations via the `api` escape hatch (or Klaviyo UI)")
    out.append("")
    out.append(
        "Column meanings: **surface** is the `klaviyo-axi` command (or `api` for the "
        "raw escape hatch). `inline:` entries mean the data is already part of "
        "another command's output."
    )
    out.append("")

    for group in sorted(groups):
        ops = groups[group]
        nd = sum(1 for _, _, _, s in ops if not s.startswith("api") and not s.startswith("inline"))
        out.append(f"## `{group}` ({len(ops)} ops, {nd} dedicated)")
        out.append("")
        out.append("| Method | Path | Operation | Surface |")
        out.append("| --- | --- | --- | --- |")
        for method, path, oid, surface in ops:
            out.append(f"| `{method}` | `{path}` | `{oid}` | `{surface}` |")
        out.append("")

    if missing:
        out.append("## Unmapped operation ids (mapped to `api`)")
        out.append("")
        for oid in missing:
            out.append(f"- `{oid}`")
        out.append("")

    open("docs/endpoint-coverage.md", "w").write("\n".join(out) + "\n")
    print(f"wrote docs/endpoint-coverage.md: {total} ops, {dedicated} dedicated, {inline} inline, {escape} escape, {len(missing)} unmapped")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/klaviyo-stable.json")
