"""Versioned control-plane documents with a one-time import of legacy JSON."""
import fcntl
import json
import os
import sqlite3
from contextlib import contextmanager
from functools import wraps

from rec_console.config import data_directory


def url():
    return os.environ.get("OPENREC_METADATA_URL", "")


def postgres():
    return url().startswith(("postgresql://", "postgres://"))


def _connect():
    if postgres():
        import psycopg
        return psycopg.connect(url(), connect_timeout=4, autocommit=True)
    if url() != "sqlite":
        raise ValueError("Expected sqlite or PostgreSQL metadata URL")
    root = data_directory()
    root.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(root / "metadata.sqlite", timeout=10,
                           isolation_level=None)


def _query(db, sql, args=()):
    return db.execute(sql.replace("?", "%s") if postgres() else sql, args)


def _key(path):
    return path.relative_to(data_directory()).as_posix()


def _initialize(db):
    # Import and marker commit together. Never resurrect removed pending files.
    db.execute("BEGIN" if postgres() else "BEGIN IMMEDIATE")
    try:
        if postgres():
            db.execute("SELECT pg_advisory_xact_lock(260001)")
        db.execute("CREATE TABLE IF NOT EXISTS openrec_documents "
                   "(name TEXT PRIMARY KEY, body TEXT NOT NULL)")
        if not db.execute("SELECT 1 FROM openrec_documents "
                          "WHERE name='@schema1'").fetchone():
            for area in ("serving_graph", "experiments", "models"):
                for path in (data_directory() / area).rglob("*.json"):
                    body = path.read_text(encoding="utf-8")
                    json.loads(body)
                    _query(db, "INSERT INTO openrec_documents VALUES(?,?) "
                           "ON CONFLICT(name) DO NOTHING", (_key(path), body))
            db.execute("INSERT INTO openrec_documents VALUES('@schema1','1')")
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise


@contextmanager
def connection():
    db = _connect()
    try:
        if postgres():
            ready = db.execute(
                "SELECT to_regclass('openrec_documents')").fetchone()[0]
        else:
            ready = db.execute("SELECT 1 FROM sqlite_master WHERE "
                               "name='openrec_documents'").fetchone()
        if not ready:
            _initialize(db)
        yield db
    finally:
        db.close()


def read(path):
    if not url():
        return json.loads(path.read_text(encoding="utf-8"))
    with connection() as db:
        row = _query(db, "SELECT body FROM openrec_documents WHERE name=?",
                     (_key(path),)).fetchone()
        if not row:
            raise FileNotFoundError(path)
        return json.loads(row[0])


def exists(path):
    if not url():
        return path.exists()
    with connection() as db:
        return bool(_query(db, "SELECT 1 FROM openrec_documents WHERE name=?",
                           (_key(path),)).fetchone())


def documents(path, pattern):
    if not url():
        return path.glob(pattern)
    prefix = _key(path) + "/"
    with connection() as db:
        rows = _query(db, "SELECT name FROM openrec_documents "
                      "WHERE substr(name,1,?)=?", (len(prefix), prefix))
        files = [data_directory() / row[0] for row in rows]
    return [p for p in files if p.parent == path and p.match(pattern)]


def write(path, value):
    with connection() as db:
        _query(db, "INSERT INTO openrec_documents(name,body) VALUES(?,?) "
               "ON CONFLICT(name) DO UPDATE SET body=excluded.body",
               (_key(path), json.dumps(value, ensure_ascii=False)))


def remove(path):
    if not url():
        path.unlink(missing_ok=True)
        return
    with connection() as db:
        _query(db, "DELETE FROM openrec_documents WHERE name=?", (_key(path),))


@contextmanager
def writer(name="serving"):
    # Session lock spans a remote call. Pending intents commit BEFORE the RPC.
    if postgres():
        with connection() as db:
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
