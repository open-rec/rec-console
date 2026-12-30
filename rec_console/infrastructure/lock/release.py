"""Serialize release mutations for threads and workers sharing storage."""

import fcntl
from contextlib import contextmanager

from rec_console.infrastructure.database import metadata
from rec_console.infrastructure.lock import writer


@contextmanager
def release_lock(path):
    if metadata.postgres():
        # Replicas can mount the same data at different absolute paths.
        with writer.writer("/".join(path.parts[-2:])):
            yield
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as stream:
        fcntl.flock(stream.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(stream.fileno(), fcntl.LOCK_UN)
