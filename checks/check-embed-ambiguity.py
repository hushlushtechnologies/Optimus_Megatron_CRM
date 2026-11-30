#!/usr/bin/env python3
"""
A PostgREST embed must name its foreign key when more than one could match.

WHAT HAPPENED

`sql/19-sprint-11-role-management.sql` added two columns:

    alter table public.roles
      add column if not exists created_by uuid references public.profiles (id) ...,
      add column if not exists updated_by uuid references public.profiles (id) ...;

Harmless in isolation. But it meant three foreign keys now connect `profiles`
and `roles`:

    profiles_role_id_fkey     profiles(role_id) -> roles(id)      the real one
    roles_created_by_fkey     roles(created_by) -> profiles(id)    new
    roles_updated_by_fkey     roles(updated_by) -> profiles(id)    new

PostgREST will not guess between them. Every `profiles` query embedding
`roles(...)` started failing with:

    PGRST201  Could not embed because more than one relationship was found
              for 'profiles' and 'roles'

Ten query sites, across the staff module, the admin gate, getCurrentProfile
and the module-permission fallback. The whole admin area was unreachable:
`currentStaffGate` could not read a profile, so every signed-in person was
refused at the door — including the Super Admin who had just run the
migration.

NOTHING IN THE BUILD CAUGHT IT

`tsc` passed, 29 test files passed, 31 checkers passed, `next build`
compiled. It cannot be caught by any of them: the ambiguity exists in the
database's foreign keys, the embed is a string literal, and the failure only
appears when a real PostgREST answers. The migration and the query that
broke are in different files written in different weeks.

So this check reads the migrations to find the ambiguity, and the queries to
find who is exposed to it. It is the one combination that could have caught
it before a deploy.

WHAT IT ENFORCES

For any pair of tables connected by more than one foreign key, an embed
between them must be disambiguated:

    .select("roles(name)")                       refused
    .select("roles!profiles_role_id_fkey(name)")  fine

The pairs are derived from `sql/`, not listed here. Add a third FK between
two other tables tomorrow and this check starts guarding those embeds on its
own.

ITS BLIND SPOT, STATED PLAINLY

It only knows about foreign keys declared in `sql/`. Phase 1 found that 76 of
the ~113 tables this app reads are not defined in this repository, so a pair
made ambiguous by an out-of-repo foreign key is invisible to this check. It
would not have caught this bug if `sql/19` had been written in the Supabase
dashboard like the Sprints 1-7 migrations were. The schema snapshot that
Phase 2's fix list asks for would close that gap too.
"""

import pathlib
import re
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
SQL_DIR = ROOT / "sql"
CODE_DIRS = (ROOT / "app", ROOT / "src")

# `references public.profiles (id)` / `references profiles(id)`
INLINE_REF = re.compile(
    r"\breferences\s+(?:public\.)?(?P<parent>[a-z_][a-z0-9_]*)\s*\(", re.IGNORECASE
)

# `foreign key (col) references public.other (id)`
TABLE_REF = re.compile(
    r"foreign\s+key\s*\([^)]*\)\s*references\s+(?:public\.)?(?P<parent>[a-z_][a-z0-9_]*)\s*\(",
    re.IGNORECASE,
)

CREATE_TABLE = re.compile(
    r"create\s+table(?:\s+if\s+not\s+exists)?\s+(?:public\.)?(?P<name>[a-z_][a-z0-9_]*)",
    re.IGNORECASE,
)
ALTER_TABLE = re.compile(
    r"alter\s+table(?:\s+if\s+exists)?\s+(?:public\.)?(?P<name>[a-z_][a-z0-9_]*)",
    re.IGNORECASE,
)

# `.from("profiles")`
FROM_CALL = re.compile(r'\.from\(\s*"(?P<table>\w+)"')

# An embed inside a select string: `roles(name)`, `location:locations(name)`.
# `!` means already disambiguated.
EMBED = re.compile(r'(?<![\w!])(?:(?P<alias>\w+)\s*:\s*)?(?P<table>[a-z_][a-z0-9_]*)\s*\(')

COMMENT_LINE = re.compile(r"^\s*(?://|\*|/\*|--|\|)")

# Not embeds: these appear inside select strings or near them as plain calls.
NOT_TABLES = {
    "select", "count", "sum", "avg", "min", "max", "coalesce", "exact", "head",
    "eq", "in", "is", "not", "or", "and", "order", "limit", "range", "single",
    "maybeSingle", "from", "rpc", "filter", "gte", "lte", "lt", "gt", "ilike",
    "like", "match", "contains", "overlaps", "textSearch", "csv", "then",
}


def fk_pairs() -> dict[tuple[str, str], set[str]]:
    """{(child, parent): {column-ish evidence}} from every migration."""
    edges: dict[tuple[str, str], set[str]] = defaultdict(set)

    if not SQL_DIR.is_dir():
        return edges

    for path in sorted(SQL_DIR.glob("*.sql")):
        current = None
        for raw in path.read_text(encoding="utf-8").split("\n"):
            line = raw.split("--")[0]

            m = CREATE_TABLE.search(line) or ALTER_TABLE.search(line)
            if m:
                current = m.group("name").lower()

            if not current:
                continue

            for ref in list(INLINE_REF.finditer(line)) + list(TABLE_REF.finditer(line)):
                parent = ref.group("parent").lower()
                if parent == current:
                    continue  # self-reference: never ambiguous with another table
                # Evidence is the column named on this line, when there is one.
                col = re.match(r"\s*(?:add\s+column(?:\s+if\s+not\s+exists)?\s+)?(\w+)", line)
                edges[(current, parent)].add(col.group(1).lower() if col else line.strip()[:28])

    return edges


def ambiguous_pairs(edges: dict[tuple[str, str], set[str]]) -> dict[frozenset[str], int]:
    """Unordered table pairs joined by more than one foreign key, either way."""
    counts: dict[frozenset[str], int] = defaultdict(int)

    for (child, parent), cols in edges.items():
        counts[frozenset((child, parent))] += len(cols)

    return {pair: n for pair, n in counts.items() if n > 1 and len(pair) == 2}


def main() -> int:
    edges = fk_pairs()

    if not edges:
        print(
            f"check-embed-ambiguity: found no foreign keys in {SQL_DIR.name}/.\n"
            "Refusing to pass: with no edges read, every embed would look safe\n"
            "and this check would be decoration.",
            file=sys.stderr,
        )
        return 1

    pairs = ambiguous_pairs(edges)
    problems: list[tuple[str, int, str, str, str]] = []

    for base in CODE_DIRS:
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*.ts")) + sorted(base.rglob("*.tsx")):
            lines = path.read_text(encoding="utf-8").split("\n")
            parent_table: str | None = None

            for i, line in enumerate(lines):
                if COMMENT_LINE.match(line):
                    continue

                m = FROM_CALL.search(line)
                if m:
                    parent_table = m.group("table").lower()

                if not parent_table or ".select(" not in line and "(" not in line:
                    continue

                for em in EMBED.finditer(line):
                    embedded = em.group("table").lower()
                    if embedded in NOT_TABLES or embedded == parent_table:
                        continue
                    if frozenset((parent_table, embedded)) not in pairs:
                        continue
                    # Already disambiguated?
                    start = em.start("table")
                    if "!" in line[start : start + len(embedded) + 40].split("(")[0]:
                        continue

                    problems.append(
                        (
                            str(path.relative_to(ROOT)),
                            i + 1,
                            parent_table,
                            embedded,
                            line.strip()[:72],
                        )
                    )

    pair_text = ", ".join(" <-> ".join(sorted(p)) for p in sorted(pairs, key=lambda s: sorted(s)))

    if not problems:
        print(
            f"check-embed-ambiguity: {len(pairs)} ambiguous table pair(s) "
            f"({pair_text or 'none'}); every embed names its foreign key."
        )
        return 0

    print(f"check-embed-ambiguity: {len(problems)} ambiguous embed(s).\n")

    for path, line, parent, embedded, code in problems:
        print(f"  {path}:{line}")
        print(f"    {code}")
        print(
            f"    -> `{parent}` and `{embedded}` are joined by more than one foreign key,\n"
            f"       so PostgREST refuses to guess: PGRST201. Name the key, e.g.\n"
            f"       `{embedded}!{parent}_<column>_fkey(...)`.\n"
        )

    print(
        "This fails at runtime for every request that makes the query, and\n"
        "nothing else in the build can see it: tsc does not read the schema and\n"
        "the embed is a string."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
