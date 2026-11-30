#!/usr/bin/env python3
"""
Every route reachable without signing in must say why it is public.

WHAT THIS ENFORCES

proxy.ts gates exactly one prefix:

    const isAdminRoute = request.nextUrl.pathname.startsWith("/admin");
    if (isAdminRoute && !user) -> redirect to /login

So anything outside `/admin` is served to anyone on the internet. That is
correct for four routes and was an accident for two:

    app/page.tsx              a Sprint 1 component gallery headed
                              "Phase 3 - Component Check"
    app/test-connection/      rendered NEXT_PUBLIC_SUPABASE_URL and a live
                              database-reachability status to anonymous
                              visitors

Both shipped in the production build for eleven sprints. Neither was hidden;
nobody had a reason to look. This check gives the next one a reason.

A public route passes by carrying a `public-route:` comment with a reason.
The requirement is not "be in a list" but "explain yourself at the top of the
file", so the justification sits where someone adding a route will see it, and
shows up in the diff when the route changes.

WHY THE ALLOWLIST IS NOT IN THIS FILE

Three checks in this repo went stale because they carried hand-written name
lists, and the exclusions added to silence their false positives were exactly
where the false negatives hid. A fourth, written in Sprint 12 Batch B, passed
on 111 files while being incapable of failing. So the knowledge lives in the
routes, not here, and this file holds no path names at all except the one
prefix it reads out of proxy.ts.

The gated prefix is READ FROM proxy.ts rather than hardcoded. If someone
changes the proxy to gate `/app` instead of `/admin`, this check follows them
rather than quietly enforcing yesterday's boundary.
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "app"
PROXY_SOURCE = ROOT / "src" / "lib" / "supabase" / "middleware.ts"

MARKER = re.compile(r"public-route:\s*(?P<reason>\S.*)", re.IGNORECASE)

# `const isAdminRoute = request.nextUrl.pathname.startsWith("/admin");`
#
# The binding is captured along with the prefix, because the decision that
# denies access is written in terms of the NAME, not the string.
PREFIX_BINDING = re.compile(
    r"const\s+(?P<name>\w+)\s*=\s*[\w.]*pathname\.startsWith\(\s*[\"'](?P<prefix>/[\w-]*)[\"']\s*\)"
)

# `if (isAdminRoute && !user)` — in either order.
DENY_CONDITION = re.compile(
    r"if \(\s*(?:(?P<a>\w+)\s*&&\s*!\s*user|!\s*user\s*&&\s*(?P<b>\w+))\s*\)"
)

ROUTE_FILES = ("page.tsx", "route.ts", "page.ts", "route.tsx")

# How much of the file to look in. A marker belongs at the top; allowing the
# whole file would let an unrelated mention deep in a component pass a route.
HEAD_LINES = 40


def gated_prefixes() -> list[str]:
    """The prefixes the auth gate redirects on, read from the gate itself."""
    if not PROXY_SOURCE.is_file():
        return []

    text = PROXY_SOURCE.read_text(encoding="utf-8")

    # Follow the binding, not the proximity.
    #
    # Two earlier versions of this got it wrong in the same way. `/login` is
    # also matched by a startsWith, and it also redirects — but in the opposite
    # direction, when a user IS signed in. Looking for "redirect" near the
    # match classified /login as protected; looking for "!user" within 400
    # characters did too, because that window reached into the /admin branch
    # below it.
    #
    # Either mistake would silently skip a future `/login/<anything>`, which is
    # the exact failure mode this check exists to prevent. So: read which const
    # each prefix is bound to, then find the condition that denies access by
    # that name.
    bindings = {m.group("name"): m.group("prefix") for m in PREFIX_BINDING.finditer(text)}

    denied = set()
    for m in DENY_CONDITION.finditer(text):
        name = m.group("a") or m.group("b")
        if name in bindings:
            denied.add(bindings[name])

    return sorted(denied)


def route_url(path: pathlib.Path) -> str:
    """app/admin/users/page.tsx -> /admin/users"""
    rel = path.relative_to(APP).parent
    parts = [p for p in rel.parts if not (p.startswith("(") and p.endswith(")"))]
    return "/" + "/".join(parts) if parts else "/"


def main() -> int:
    if not APP.is_dir():
        print(f"check-public-routes: {APP} not found", file=sys.stderr)
        return 1

    prefixes = gated_prefixes()

    if not prefixes:
        print(
            "check-public-routes: could not read a gated prefix from\n"
            f"  {PROXY_SOURCE.relative_to(ROOT)}\n"
            "Refusing to pass: with no known gate this check cannot tell a public\n"
            "route from a protected one, and a check that cannot judge must fail\n"
            "rather than wave the build through.",
            file=sys.stderr,
        )
        return 1

    unmarked: list[tuple[str, pathlib.Path]] = []
    marked: list[tuple[str, str]] = []

    for path in sorted(APP.rglob("*")):
        if path.name not in ROUTE_FILES or not path.is_file():
            continue

        url = route_url(path)

        if any(url == p or url.startswith(p + "/") for p in prefixes):
            continue  # behind the auth gate

        head = "\n".join(path.read_text(encoding="utf-8").split("\n")[:HEAD_LINES])
        m = MARKER.search(head)

        if m and m.group("reason").strip(" */"):
            marked.append((url, m.group("reason").strip(" */")[:72]))
        else:
            unmarked.append((url, path))

    if not unmarked:
        print(
            f"check-public-routes: {len(marked)} public route(s), each stating why "
            f"(gate: {', '.join(prefixes)})."
        )
        for url, reason in marked:
            print(f"  {url:24} {reason}")
        return 0

    print(f"check-public-routes: {len(unmarked)} unexplained public route(s).\n")

    for url, path in unmarked:
        print(f"  {url}")
        print(f"    {path.relative_to(ROOT)}")
        print(
            "    -> served to anyone, with no sign-in. Either move it behind "
            f"{prefixes[0]}, or add a"
        )
        print("       `public-route: <why>` comment in the first 40 lines.\n")

    print(
        "proxy.ts gates only "
        + ", ".join(prefixes)
        + ". A page outside that is on the public internet,\n"
        "which is how a component gallery and a database-status page shipped to\n"
        "production for eleven sprints."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
