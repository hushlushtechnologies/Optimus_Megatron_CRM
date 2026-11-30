#!/usr/bin/env python3
"""
Every database function the app calls should be defined in this repository.

WHY

The application calls 52 Postgres functions by name. 33 of them are not
defined anywhere in sql/ — they were created directly in the Supabase
dashboard during Sprints 1 to 7 and exist only in the live database.

One of the 33 is `get_my_permissions`, which every permission decision in the
app reads. sql/16 documents a one-line change to it but never creates it, so
the function itself has never been visible here.

They are not peripheral. They are the business logic of the most
consequential workflows in the CRM:

    convert_reservation_to_deal     a reservation becomes a sale
    save_deal_pricing               the agreed price is set
    approve_deal_discount           a discount is approved
    transition_sales_deal           a deal changes state
    issue_sales_document            a document is issued against a payment
    prepare_delivery / complete_delivery
    create_vehicle_reservation
    complete_test_drive
    get_sales_summary / get_payment_summary

So the rules governing sales, pricing, discounts, delivery, reservations and
test drives cannot be read, reviewed or reasoned about by anyone working in
this repository. Sprint 12's plan asks, in Phase 10, to verify that "users
cannot bypass module permissions" and warns "do not assume a role is
authorized based only on its name." For these 32 functions there is nothing
to inspect.

It also means the Phase 15 migration manifest cannot be written, a staging
database cannot be built from source, and Phase 16 has no schema version to
roll back to.

HOW THIS IS ENFORCED

As a ratchet, the same way audit-a11y.py pins its icon backlog.

The 33 are a fact about the project today and not something a check should
block the build over. But a 34th would be a new function written straight
into the dashboard — a decision worth making deliberately rather than by
habit — so the count is pinned. Adding one fails. Bringing some into the
repo and lowering the number is how the backlog shrinks, and if the count
drops without the pin moving, this says so, so the number cannot quietly
drift out of date.

The way to clear most of it in one go is a schema dump:

    pg_dump --schema-only --no-owner --no-privileges "$DATABASE_URL" \\
      > sql/00-live-schema-snapshot.sql

That also answers the open `security_invoker` question on the ten views the
app reads, which is Sprint 12 audit finding C3.
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SQL_DIR = ROOT / "sql"
CODE_DIRS = (ROOT / "app", ROOT / "src")

# ---------------------------------------------------------------------------
# Pinned backlog: functions the app calls that sql/ does not define.
#
# Sprint 12 Phase 2: 33. Lower this as functions come into the repo.
# ---------------------------------------------------------------------------
UNDEFINED_RPC_BACKLOG = 33

RPC_CALL = re.compile(r'\.rpc\(\s*"(?P<name>[a-z_][a-z0-9_]*)"')

# `create function foo`, `create or replace function public.foo`
SQL_FUNCTION = re.compile(
    r"create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(?P<name>[a-z_][a-z0-9_]*)",
    re.IGNORECASE,
)

COMMENT_LINE = re.compile(r"^\s*(?://|\*|/\*|--)")


def called_functions() -> dict[str, list[str]]:
    """Every function name passed to .rpc(), and where from."""
    found: dict[str, list[str]] = {}

    for base in CODE_DIRS:
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*.ts")) + sorted(base.rglob("*.tsx")):
            for i, line in enumerate(path.read_text(encoding="utf-8").split("\n")):
                # A documented example of a call is not a call. This repo
                # quotes its own code in comments freely.
                if COMMENT_LINE.match(line):
                    continue
                for m in RPC_CALL.finditer(line):
                    found.setdefault(m.group("name"), []).append(
                        f"{path.relative_to(ROOT)}:{i + 1}"
                    )

    return found


def defined_functions() -> set[str]:
    """Every function sql/ creates."""
    names: set[str] = set()

    if not SQL_DIR.is_dir():
        return names

    for path in sorted(SQL_DIR.glob("*.sql")):
        text = path.read_text(encoding="utf-8")
        # Strip single-line SQL comments so a function named in a comment
        # does not count as defined. Block comments are rare here.
        stripped = "\n".join(
            line for line in text.split("\n") if not line.lstrip().startswith("--")
        )
        names.update(m.group("name").lower() for m in SQL_FUNCTION.finditer(stripped))

    return names


def main() -> int:
    called = called_functions()

    if not called:
        print(
            "check-rpc-definitions: found no .rpc() calls at all.\n"
            "Refusing to pass: this check cannot judge a codebase it failed to\n"
            "read, and 'no calls found' is far more likely to be a broken scan\n"
            "than an app that stopped using the database.",
            file=sys.stderr,
        )
        return 1

    defined = defined_functions()

    if not defined:
        print(
            f"check-rpc-definitions: read no function definitions from {SQL_DIR.name}/.\n"
            "Refusing to pass: with nothing to compare against, every call would\n"
            "look undefined and the count would be meaningless.",
            file=sys.stderr,
        )
        return 1

    missing = sorted(name for name in called if name not in defined)
    count = len(missing)

    print(
        f"check-rpc-definitions: {len(called)} function(s) called, "
        f"{len(called) - count} defined in {SQL_DIR.name}/, {count} not."
    )

    if count > UNDEFINED_RPC_BACKLOG:
        print()
        print(
            f"{count} undefined — {count - UNDEFINED_RPC_BACKLOG} MORE than the "
            f"pinned backlog of {UNDEFINED_RPC_BACKLOG}.\n"
        )

        # All of them, not a guess at which is new.
        #
        # The first version printed `missing[-(count - BACKLOG):]` — the last
        # few alphabetically — under a heading claiming they were the
        # newcomers. Adding a function called `some_new_dashboard_function`
        # made it report `void_sales_document`, which is alphabetically last
        # and had been there for sprints. The check failed correctly and then
        # sent the reader to the wrong file.
        #
        # Nothing here can know which name is new without storing a list, and
        # a stored list is the staleness trap this repo has been bitten by
        # three times. So: print the set, say the pinned ones are expected,
        # and let `git diff` identify the addition — which it does instantly.
        for name in missing:
            sites = ", ".join(called[name][:2])
            print(f"  {name:34} {sites}")

        print()
        print(
            f"{UNDEFINED_RPC_BACKLOG} of these are the known Sprint 1-7 backlog.\n"
            "`git diff` on this commit shows which .rpc() call was added."
        )
        print()

        print(
            "A function that lives only in the Supabase dashboard cannot be read,\n"
            "reviewed, migrated or rolled back. Either add its definition to sql/,\n"
            "or write the logic in the application where it can be seen."
        )
        return 1

    if count < UNDEFINED_RPC_BACKLOG:
        print()
        print(
            f"{count} undefined — {UNDEFINED_RPC_BACKLOG - count} FEWER than the "
            f"pinned backlog of {UNDEFINED_RPC_BACKLOG}."
        )
        print(f"  Good. Lower UNDEFINED_RPC_BACKLOG to {count} so the gain is held.")
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
