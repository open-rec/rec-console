# Development and test

[OpenRec Console](../README.md)

Run backend tests from the repository root. The default suite uses local fixtures and temporary directories.

```shell
python -m pip install -r requirements.txt pytest
python -m pytest -q test
```

Backend application Python files (`rec_console/**/*.py`) use a 79-character
line limit and import ordering defined in `setup.cfg`. Install development tools
and Git hooks once per clone (Python 3.12 or later):

```shell
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-style.txt
make install-hooks
```

Both `pre-commit` and `pre-push` reject application Python changes that fail
isort, autopep8 or pycodestyle checks. Pre-commit checks staged content, including
partially staged files; it does not automatically stage or rewrite changes.
To format the application or check all files manually:

```shell
make format
make lint
```

Review and stage formatting changes before retrying a rejected commit. Hooks use
isolated environments with pinned tool versions. Keep the `.venv` used to install
pre-commit; reinstall hooks if that environment moves. New clones must install
the hooks themselves because Git does not distribute installed hooks.

The CI `Python style` job runs the same checks over all application Python files
on pull requests and pushes to `release/**`. Configure this check as
required in the remote branch protection/ruleset to block noncompliant merges.
Local hooks can be bypassed; CI reports failures after a push and cannot reject
the push itself. Frontend checks remain in the separate frontend build job.

Build or run the React/TypeScript frontend separately:

```shell
cd frontend
npm ci
npm test
npm run build
npm run dev
```

The production Dockerfile builds the frontend first and serves its static output from the FastAPI
application. CI tests Python 3.12 and builds the frontend with Node.js 22; the runtime build stage
currently uses Node.js 20.

## Database integration

SQLite runs in the default suite. Set `OPENREC_TEST_METADATA_URL` to a dedicated
PostgreSQL test database to exercise both backends. The test user needs permission
to create schemas. Each test creates and drops its own schema. CI supplies
PostgreSQL 15. Use `python -m pytest -q test/runtime test/catalog test/experiment`
for focused recovery and upgrade checks.

## Elasticsearch integration

The optional ES lifecycle regression can be run with `OPENREC_TEST_ES_URL`,
`OPENREC_TEST_ES_USER`, and `OPENREC_TEST_ES_PASSWORD` configured:
`pytest -q test/integration/test_recall_lifecycle.py`. It creates and removes only its unique test
index namespace.
