CREATE TABLE IF NOT EXISTS console_schema (
    version INTEGER PRIMARY KEY, installed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS openrec_documents (
    name TEXT PRIMARY KEY, body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS console_catalog (
    kind TEXT NOT NULL, resource TEXT NOT NULL, version TEXT NOT NULL,
    digest TEXT NOT NULL, source TEXT NOT NULL, registered_at TEXT NOT NULL,
    definition TEXT NOT NULL,
    PRIMARY KEY (kind, resource, version, digest)
);
CREATE INDEX IF NOT EXISTS console_catalog_history
    ON console_catalog (kind, resource, registered_at DESC);
CREATE TABLE IF NOT EXISTS console_runtime (
    kind TEXT NOT NULL, resource TEXT NOT NULL, version TEXT NOT NULL,
    digest TEXT NOT NULL, confirmed_at TEXT NOT NULL, body TEXT NOT NULL,
    observed_version TEXT, observed_digest TEXT, observed_at TEXT,
    PRIMARY KEY (kind, resource)
);
CREATE TABLE IF NOT EXISTS console_operations (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, resource TEXT NOT NULL,
    action TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL,
    version TEXT NOT NULL, previous_version TEXT, status TEXT NOT NULL,
    started_at TEXT NOT NULL, finished_at TEXT, payload TEXT NOT NULL,
    CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS console_one_pending
    ON console_operations(kind, resource) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS console_operation_history
    ON console_operations(kind, resource, started_at DESC);
CREATE TABLE IF NOT EXISTS console_experiments (
    ab_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, version INTEGER NOT NULL,
    state TEXT NOT NULL, scene TEXT NOT NULL, body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS console_reports (
    ab_id TEXT NOT NULL, revision INTEGER NOT NULL, report_id TEXT NOT NULL,
    as_of BIGINT NOT NULL, body TEXT NOT NULL,
    PRIMARY KEY (ab_id, revision, report_id)
);
