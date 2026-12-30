"""Isolate the control plane, including concurrent readers, for each test."""

import os
from uuid import uuid4

import pytest


@pytest.fixture(autouse=True)
def local_state(monkeypatch):
    # Never pick up a deployment URL when starting pytest from a console shell.
    monkeypatch.delenv("OPENREC_METADATA_URL", raising=False)
    monkeypatch.delenv("OPENREC_FACT_REPLICAS", raising=False)


@pytest.fixture(params=("sqlite", "postgres"))
def database(request, tmp_path, monkeypatch, local_state):
    monkeypatch.setenv("REC_CONSOLE_DATA_DIR", str(tmp_path))
    if request.param == "sqlite":
        monkeypatch.setenv("OPENREC_METADATA_URL", "sqlite")
        yield tmp_path
        return
    url = os.environ.get("OPENREC_TEST_METADATA_URL")
    if not url:
        pytest.skip("set OPENREC_TEST_METADATA_URL to an isolated test database")

    import psycopg
    from urllib.parse import urlsplit, urlunsplit, urlencode, parse_qsl

    schema = "console_test_" + uuid4().hex
    parts = urlsplit(url)
    options = dict(parse_qsl(parts.query), options="-csearch_path=" + schema)
    isolated = urlunsplit(parts._replace(query=urlencode(options)))
    with psycopg.connect(url, autocommit=True) as db:
        db.execute("CREATE SCHEMA " + schema)
        try:
            monkeypatch.setenv("OPENREC_METADATA_URL", isolated)
            yield tmp_path
        finally:
            db.execute("DROP SCHEMA " + schema + " CASCADE")
