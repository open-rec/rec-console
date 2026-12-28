"""Cached client for Spark-backed business analytics."""

import os
import threading
import time

from rec_console.infrastructure.http import (
    Timeout,
    UpstreamError,
    request_json,
)


class AnalyticsError(UpstreamError):
    pass


class AnalyticsClient:
    _cache = {}
    _lock = threading.Lock()

    def __init__(self, runner_url=None, ttl=None):
        self.runner_url = (
            runner_url or os.environ.get(
                "REC_ALGORITHM_URL",
                "http://rec-algorithm-runner:8090")).rstrip("/")
        self.ttl = int(ttl if ttl is not None else os.environ.get(
            "ANALYTICS_CACHE_SECONDS", "300"))

    def query(self, date_from, date_to, scene="", refresh=False):
        key = (self.runner_url, date_from, date_to, scene)

        def cached_result():
            cached = self._cache.get(key)
            if (not refresh and cached
                    and time.monotonic() - cached[0] < self.ttl):
                return dict(cached[1], cached=True)
            return None

        if cached := cached_result():
            return cached
        with self._lock:
            if cached := cached_result():
                return cached
            result = request_json(
                self.runner_url + "/jobs/analytics", method="POST",
                service="analytics runner", timeout=Timeout.SPARK_ANALYTICS,
                payload={"date_from": date_from,
                         "date_to": date_to, "scene": scene},
                error_type=AnalyticsError,
            )
            analytics = result.get("analytics")
            if (result.get("status") != "success"
                    or not isinstance(analytics, dict) or not analytics):
                raise AnalyticsError(
                    "analytics runner returned an invalid result")
            self._cache[key] = (time.monotonic(), analytics)
            return dict(analytics, cached=False)

    def experiment(self, date_from, date_to, ab_id, revision):
        result = request_json(
            self.runner_url + "/jobs/analytics", method="POST",
            service="experiment report", timeout=Timeout.SPARK_ANALYTICS,
            payload=dict(date_from=date_from, date_to=date_to,
                         ab_id=ab_id, revision=revision),
            error_type=AnalyticsError,
        )
        report = result.get("analytics") or {}
        if (result.get("status") != "success" or report.get("ab_id") != ab_id
                or report.get("revision") != revision
                or set(report.get("groups", {})) != {"A", "B"}):
            raise AnalyticsError("unexpected experiment report")
        return report["groups"]
