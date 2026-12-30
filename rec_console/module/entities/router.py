"""HTTP routes for the entities module."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from rec_console.infrastructure.client.entities import EntityQueryClient
from rec_console.module.entities.search import ItemSearch, UserSearch, search

router = APIRouter()
EVENT_TYPES = ("click", "expose", "buy", "collect", "stay", "dislike")


def _require_entity(result):
    if result is None:
        raise HTTPException(status_code=404, detail="entity was not found")
    return result


@router.get("/api/entities/users")
def search_users(filters: Annotated[UserSearch, Query()]):
    return search("user", filters)


@router.get("/api/entities/items")
def search_items(filters: Annotated[ItemSearch, Query()]):
    return search("item", filters)


@router.get("/api/entities/users/{user_id}")
def query_user(user_id: str):
    return _require_entity(EntityQueryClient().user(user_id))


@router.get("/api/entities/items/{item_id}")
def query_item(item_id: str):
    return _require_entity(EntityQueryClient().item(item_id))


@router.get("/api/entities/events")
def query_events(
    user_id: str, scene: str, event_type: str, item_id: str = "",
    start_time: Annotated[int | None, Query(ge=0)] = None,
    end_time: Annotated[int | None, Query(ge=0)] = None,
):
    if (start_time is not None and end_time is not None
            and start_time > end_time):
        raise HTTPException(400, "开始时间不能晚于结束时间")
    client = EntityQueryClient()
    kinds = EVENT_TYPES if event_type == "*" else (event_type,)
    events = []
    for kind in kinds:
        rows = _require_entity(client.events(user_id, scene, kind))
        for row in rows:
            if item_id and row.get("id") != item_id:
                continue
            if start_time is not None and row["score"] < start_time:
                continue
            if end_time is not None and row["score"] > end_time:
                continue
            events.append(dict(row, event_type=kind)
                          if event_type == "*" else row)
    if event_type == "*":
        events.sort(key=lambda row: row["score"], reverse=True)
    return {
        "user_id": user_id,
        "scene": scene,
        "event_type": event_type,
        "events": events,
    }
