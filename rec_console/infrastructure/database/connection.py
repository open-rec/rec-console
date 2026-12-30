"""One short-lived connection per unit of work."""

import sqlite3

from rec_console.config.settings import data_directory, metadata_url


def postgres():
    return metadata_url().startswith(("postgresql://", "postgres://"))


def connect():
    if postgres():
        import psycopg
        return psycopg.connect(metadata_url(), connect_timeout=4,
                               autocommit=True)
    if metadata_url() != "sqlite":
        raise ValueError("Expected sqlite or PostgreSQL metadata URL")
    root = data_directory()
    root.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(root / "metadata.sqlite", timeout=10,
                           isolation_level=None)


def query(db, sql, args=()):
    return db.execute(sql.replace("?", "%s") if postgres() else sql, args)
