"""Access the migrated console database with short transactions."""

from contextlib import contextmanager
from contextvars import ContextVar

from rec_console.config.settings import metadata_url as url
from rec_console.infrastructure.database.connection import connect as _connect
from rec_console.infrastructure.database.connection import postgres
from rec_console.infrastructure.database.migration import ensure
from rec_console.infrastructure.database.transaction import transaction

__all__ = ["atomic", "connection", "url", "postgres", "writer_session"]
_session = ContextVar("console_session", default=None)


@contextmanager
def connection():
    if (active := _session.get()) is not None:
        yield active
        return
    db = _connect()
    try:
        ensure(db)
        yield db
    finally:
        db.close()


@contextmanager
def writer_session():
    """Use the lock-owning PG session for each independent commit."""
    with connection() as db:
        token = _session.set(db)
        try:
            yield db
        finally:
            _session.reset(token)


@contextmanager
def atomic():
    with connection() as db, transaction(db):
        yield db
