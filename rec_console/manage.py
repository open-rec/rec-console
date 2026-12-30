"""Offline operations on the console database, without upstream writes."""

import argparse
import json

from rec_console.infrastructure.database import metadata, records
from rec_console.infrastructure.database.connection import query


def pending():
    with metadata.connection() as db:
        rows = db.execute("""
            SELECT id,kind,resource,action,version,actor,started_at
            FROM console_operations WHERE status='PENDING'
            ORDER BY started_at
        """)
        return [dict(id=r[0], kind=r[1], resource=r[2], action=r[3],
                     version=r[4], actor=r[5], started_at=r[6]) for r in rows]


def reject(key, actor, reason):
    """Close an unapplied intent while keeping its original attribution."""
    if not actor.strip() or not reason.strip():
        raise ValueError("Both actor and reason are required")
    with metadata.atomic() as db:
        row = query(db, """
            SELECT kind,resource,version FROM console_operations
            WHERE id=? AND status='PENDING'
        """, (key,)).fetchone()
        if not row:
            raise ValueError("No such pending operation")
        updated = query(db, """
            UPDATE console_operations SET status='REJECTED',finished_at=?
            WHERE id=? AND status='PENDING'
        """, (records.now(), key))
        if updated.rowcount != 1:
            raise ValueError("Operation has already been resolved")
        records.operation(db, row[0], row[1], "resolve",
                          dict(version=row[2], rejected_id=key),
                          status="CONFIRMED", actor=actor, reason=reason)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate", help="Initialize or verify SQL storage")
    commands.add_parser("pending", help="List unresolved publications")
    close = commands.add_parser(
        "reject", help="Stop writers and verify non-application first")
    close.add_argument("id")
    close.add_argument("--actor", required=True)
    close.add_argument("--reason", required=True)
    close.add_argument("--verified-unapplied", action="store_true",
                       required=True)
    args = parser.parse_args()
    if not metadata.url():
        parser.error("Set OPENREC_METADATA_URL to sqlite or a PostgreSQL URL")
    if args.command == "pending":
        print(json.dumps(pending(), ensure_ascii=False, indent=2))
    elif args.command == "migrate":
        with metadata.connection() as db:
            version, = db.execute("SELECT MAX(version) FROM console_schema"
                                  ).fetchone()
            print("Console schema", version)
    else:
        try:
            reject(args.id, args.actor, args.reason)
        except ValueError as error:
            parser.error(str(error))


if __name__ == "__main__":
    main()
