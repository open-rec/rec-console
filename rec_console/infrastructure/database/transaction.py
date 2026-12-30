"""Never keep a database transaction open across a service call."""

from contextlib import contextmanager

from rec_console.infrastructure.database.connection import postgres


@contextmanager
def transaction(db):
    db.execute("BEGIN" if postgres() else "BEGIN IMMEDIATE")
    try:
        yield db
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise
