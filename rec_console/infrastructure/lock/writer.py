"""Serialize replica writes without holding transactions across RPCs."""

import fcntl
from contextlib import contextmanager
from functools import wraps

from rec_console.config import data_directory
from rec_console.infrastructure.database.metadata import (
    postgres,
    url,
    writer_session,
)


@contextmanager
def writer(name="serving"):
    # Session lock spans a remote call. Pending intents commit BEFORE the RPC.
    if postgres():
        with writer_session() as db:
            db.execute("SET lock_timeout = '15s'")
            db.execute("SELECT pg_advisory_lock(hashtext(%s))", (name,))
            yield
    elif url():
        directory = data_directory()
        directory.mkdir(parents=True, exist_ok=True)
        with (directory / ".serving.lock").open("a") as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            yield
    else:
        yield


def serialized(handler):
    @wraps(handler)
    def run(*args, **kwargs):
        with writer():
            return handler(*args, **kwargs)
    return run
