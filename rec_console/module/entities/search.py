"""Discover IDs in the active BM25 index, verify fields against live data."""

from typing import Annotated

from elasticsearch import ApiError, NotFoundError, TransportError
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from rec_console.infrastructure.client.entities import EntityQueryClient
from rec_console.module.recall.service import create_manager

PAGE_SIZE = 10
Text = Annotated[str, Field(max_length=256)]


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    scene: Text = ""
    tag: Text = ""
    after_scene: Text = ""
    after_id: Text = ""

    @model_validator(mode="after")
    def validate_filters(self):
        if bool(self.after_scene) != bool(self.after_id):
            raise ValueError("分页参数不完整")
        if not self.terms() and not self.scene:
            raise ValueError("请提供场景或至少一个检索字段")
        return self

    def terms(self):
        return {k: v for k, v in self.model_dump().items()
                if k not in ("scene", "after_scene", "after_id") and v}

    def matches(self, record):
        for key, value in self.terms().items():
            expected = value.casefold()
            if key == "tag":
                tags = record.get("tags") or []
                if isinstance(tags, str):
                    tags = tags.split(",")
                if expected not in {str(t).strip().casefold() for t in tags}:
                    return False
            elif key in ("name", "title"):
                if expected not in str(record.get(key) or "").casefold():
                    return False
            elif str(record.get(key) or "").casefold() != expected:
                return False
        return True


class UserSearch(Search):
    name: Text = ""
    country: Text = ""
    city: Text = ""


class ItemSearch(Search):
    title: Text = ""
    category: Text = ""


def candidates(kind, filters):
    manager = create_manager()
    alias = manager.alias_name(kind + "-search")
    clauses = [{"match": {"text": {"query": term, "operator": "and"}}}
               for term in filters.terms().values()]
    if filters.scene:
        clauses.append({"term": {"scene": filters.scene}})
    args = {}
    if filters.after_id:
        args["search_after"] = [filters.after_scene, filters.after_id]
    try:
        result = manager.client.search(
            index=alias, query={"bool": {"filter": clauses}},
            sort=[{"scene": "asc"}, {kind: "asc"}],
            source=[kind, "scene"], size=PAGE_SIZE + 1,
            track_total_hits=False, allow_partial_search_results=False,
            timeout="3s", **args)
        if result.get("timed_out"):
            raise HTTPException(504, "搜索超时，请缩小查询范围")
        return [hit["_source"] for hit in result["hits"]["hits"]]
    except NotFoundError as error:
        raise HTTPException(503, "未找到生效的搜索索引，可按 ID 查询") from error
    except (ApiError, TransportError) as error:
        raise HTTPException(502, "搜索索引不可用，可按 ID 查询") from error
    finally:
        manager.client.close()


def search(kind, filters):
    # The text index combines several fields. Check each field before
    # displaying a hit, and never scan Redis to find additional matches.
    hits = candidates(kind, filters)
    page = hits[:PAGE_SIZE]
    client = EntityQueryClient()
    lookup = client.user if kind == "user" else client.item
    fields = (("name", "country", "city") if kind == "user"
              else ("title", "category", "status"))
    rows = []
    missing = 0
    for hit in page:
        record = lookup(hit[kind])
        if not record:
            missing += 1
            continue
        if kind == "item" and record.get("scene") != hit["scene"]:
            continue
        if filters.matches(record):
            rows.append(dict(id=hit[kind], scene=hit["scene"],
                             **{key: record.get(key) for key in fields}))
    cursor = None
    if len(hits) > PAGE_SIZE:
        cursor = dict(after_scene=page[-1]["scene"], after_id=page[-1][kind])
    return dict(rows=rows, checked=len(page), missing=missing, next=cursor)
