"""Request attribution supplied by the operator or trusted gateway."""
from contextvars import ContextVar

actor = ContextVar("actor", default="console")
reason = ContextVar("reason", default="")
