#!/usr/bin/env python3
"""
A failed query must not be returned as an empty result.

WHAT THIS ENFORCES

Sprint 9 set the rule and Sprint 12's plan repeats it:

    "If a query fails, show an error state. A failed query must not be
     represented as zero."

The project already has the convention that satisfies it, and most of the
query layer follows it:

    return null                 -> the read failed; render an error state
    return []                   -> the read worked and matched nothing
    return { ..., failed: true } -> for shapes where null means something else

This check fails when an error branch returns an empty collection or a zero
without signalling the failure somehow — because at that point "the database
is unreachable" and "your business has none of these" are the same value, and
the interface picks the wrong sentence.

WHY IT IS BUILT THIS WAY

Three earlier checks in this repo went stale because they carried a list of
names, and the exclusions added to silence their false positives were exactly
where the false negatives hid. So:

  * Nothing here is hand-listed. The rule is structural.
  * A site that genuinely should return empty on failure opts out with a
    marker comment AT THE SITE -- `empty-on-error:` followed by the reason.
    The exemption lives next to the code it exempts, so it shows up in the
    diff when the code changes, and a reviewer reads the reason rather than
    discovering a filename inside a Python file.
  * The marker must carry a reason. `empty-on-error:` alone does not pass,
    because a bare opt-out is how this check becomes decoration.

WHAT IT DELIBERATELY DOES NOT DO

It does not require every query to bind its `error`. There are ~37 reads in
this layer that never bind it, and nearly all are benign: `profiles` lookups
that decorate a name, `sales_settings` currency reads that fall back to AED.
Demanding a marker on each would be 37 lines of churn to say "a missing name
renders as Unknown".

The dangerous subset of those is checked separately below, scoped to the
modules where an unbound error changes an authorisation or a document rather
than a label. That scope is derived from the repo's own filename conventions
(`*-permissions.ts`, `*-export-queries.ts`), not from a list.
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
QUERY_DIR = ROOT / "src" / "lib" / "supabase"

# The marker that opts a site out, plus a reason. Checked for non-empty text.
MARKER = re.compile(r"empty-on-error:\s*(?P<reason>\S.*)", re.IGNORECASE)

# An error branch: `if (error)`, `if (result.error)`, `if (xError)`, `if (… .error)`.
#
# NOT re.VERBOSE. The first version of this pattern was, and VERBOSE strips
# literal whitespace — so `if \(` became `if\(`, which requires `if(` with no
# space. The code writes `if (error)`. The pattern therefore matched nothing at
# all, in any file, and this check reported "111 query modules, all failures
# signalled" while being incapable of failing. Only mutation-testing it found
# that; the passing run looked exactly like a clean codebase.
ERROR_BRANCH = re.compile(
    r"if\s*\(\s*(?:[\w.]*\berror\b[\w.]*|\w+Error\b|[\w.]+\.error\b)"
)

# The return inside such a branch. MULTILINE so `^` anchors per line.
#
# The first version called `.search(block, re.MULTILINE)` — passing the flag as
# the second positional argument, which is `pos`, a start offset. So it began
# searching at character 8 with `^` still anchored to the string start, and
# never matched. Flags belong in compile().
EMPTY_RETURN = re.compile(r"^\s*return\s+(?P<value>[^;]+);", re.MULTILINE)

# Anything that counts as signalling failure, inside a returned value.
SIGNALS = re.compile(
    r"""\bnull\b
      | \bfailed\b
      | \breadFailed\b
      | \berror\b
      | \bok:\s*false\b
      | \bcomplete:\s*false\b
      | \bbroken\(\)
      | figureFailed
      | \bkind:\s*["']failed["']""",
    re.VERBOSE,
)

# An empty collection / zero / zeroed object literal.
LOOKS_EMPTY = re.compile(
    r"""^\[\]
      | ^0$
      | ^\{\s*\}$
      | :\s*\[\]
      | :\s*0\b""",
    re.VERBOSE,
)

# Modules where an unbound error changes a decision or a document, not a label.
# Derived from the repo's own naming, so a new module of either kind is covered
# the moment it is named by the existing convention.
SENSITIVE_SUFFIXES = ("-permissions.ts", "-export-queries.ts")

# Destructuring that takes `data` and not `error`.
DATA_ONLY = re.compile(r"const \{\s*data(?:\s*:\s*\w+)?\s*\}\s*=\s*await")

# A comment line. Needed because this repo documents its own past defects by
# quoting them: inventory-queries.ts explains a bug by writing
# `const { data: statuses } = await …` inside a comment. A check that reads
# that as code reports the documentation as the defect. Found when the register
# generator for the Sprint 12 deferred list did exactly that.
COMMENT_LINE = re.compile(r"^\s*(?://|\*|/\*)")


def nearby(lines, index, before=14, after=8):
    """Text around a line, for finding a marker that sits above or inside."""
    lo = max(0, index - before)
    hi = min(len(lines), index + after)
    return "\n".join(lines[lo:hi])


def check_swallowed(path, lines, problems):
    """An error branch that returns empty without signalling."""
    for i, line in enumerate(lines):
        if COMMENT_LINE.match(line):
            continue
        if not ERROR_BRANCH.search(line):
            continue

        # The return belonging to this branch: the first one within a few lines.
        block = "\n".join(lines[i : i + 9])
        m = EMPTY_RETURN.search(block)
        if not m:
            continue

        value = " ".join(m.group("value").split())

        if not LOOKS_EMPTY.search(value):
            continue
        if SIGNALS.search(value):
            continue

        marker = MARKER.search(nearby(lines, i))
        if marker and marker.group("reason").strip(" */"):
            continue

        problems.append(
            (
                path,
                i + 1,
                f"error branch returns `{value[:58]}` with no failure signal",
                "return null, or add a `empty-on-error: <reason>` comment saying why empty is right here",
            )
        )


def check_unbound_in_sensitive_modules(path, lines, problems):
    """A query in a permissions or export module that never binds its error."""
    if not str(path).endswith(SENSITIVE_SUFFIXES):
        return

    for i, line in enumerate(lines):
        if COMMENT_LINE.match(line):
            continue
        if not DATA_ONLY.search(line):
            continue

        window = nearby(lines, i, before=2, after=14)
        if re.search(r"\berror\b", window):
            continue

        marker = MARKER.search(nearby(lines, i))
        if marker and marker.group("reason").strip(" */"):
            continue

        problems.append(
            (
                path,
                i + 1,
                "query in a permissions/export module does not bind its `error`",
                "destructure `error` and decide what failure means here — this module's result gates access or builds a file",
            )
        )


def main() -> int:
    if not QUERY_DIR.is_dir():
        print(f"check-query-failure-signalled: {QUERY_DIR} not found", file=sys.stderr)
        return 1

    problems: list[tuple[pathlib.Path, int, str, str]] = []
    scanned = 0

    for path in sorted(QUERY_DIR.glob("*.ts")):
        lines = path.read_text(encoding="utf-8").split("\n")
        scanned += 1
        check_swallowed(path, lines, problems)
        check_unbound_in_sensitive_modules(path, lines, problems)

    if not problems:
        print(f"check-query-failure-signalled: {scanned} query modules, all failures signalled.")
        return 0

    print(f"check-query-failure-signalled: {len(problems)} problem(s) in {scanned} modules.\n")

    for path, line, what, fix in problems:
        rel = path.relative_to(ROOT)
        print(f"  {rel}:{line}")
        print(f"    {what}")
        print(f"    -> {fix}\n")

    print(
        "A failed query returned as an empty result makes the interface say\n"
        '"there are none of these" when it means "I could not look".'
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
