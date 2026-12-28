from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from rec_console.module.entities import router, search


def test_search_validates_scene_and_cursor():
    with pytest.raises(ValidationError):
        search.UserSearch(name=" ", tag="")
    with pytest.raises(ValidationError):
        search.UserSearch(city="LA", after_scene="s")
    with pytest.raises(ValidationError):
        search.ItemSearch(country="US")
    assert search.ItemSearch(scene=" s ").scene == "s"


def test_fetch_only_active_search_candidates_and_advance_by_scene_id(monkeypatch):
    manager = Mock()
    manager.alias_name.return_value = "current-user-search"
    manager.client.search.return_value = {"hits": {"hits": []}}
    monkeypatch.setattr(search, "create_manager", lambda: manager)
    filters = search.UserSearch(scene="s", tag="music", city="York",
                                after_scene="s", after_id="u0")
    assert search.candidates("user", filters) == []
    manager.alias_name.assert_called_once_with("user-search")
    args = manager.client.search.call_args.kwargs
    assert args["index"] == "current-user-search"
    assert args["size"] == 11 and args["source"] == ["user", "scene"]
    assert args["sort"] == [{"scene": "asc"}, {"user": "asc"}]
    assert args["search_after"] == ["s", "u0"]
    assert {"term": {"scene": "s"}} in args["query"]["bool"]["filter"]
    assert len(args["query"]["bool"]["filter"]) == 3
    manager.client.close.assert_called_once()
    manager.client.search.return_value = {"timed_out": True}
    with pytest.raises(HTTPException) as error:
        search.candidates("user", filters)
    assert error.value.status_code == 504
    assert manager.client.close.call_count == 2


def test_pagination_counts_candidates_not_matches_and_omits_private_fields(monkeypatch):
    hits = [{"scene": "s", "user": str(i)} for i in range(11)]
    monkeypatch.setattr(search, "candidates", lambda *_: hits)
    client = Mock()
    client.user.side_effect = [
        dict(name="Ben", country="US", city="York", tags=["art"], phone="omitted"),
        dict(name="York", city="other"), None,
    ] + [dict(city="other")] * 7
    monkeypatch.setattr(search, "EntityQueryClient", lambda: client)
    result = search.search("user", search.UserSearch(city="york"))
    assert result == dict(rows=[dict(id="0", scene="s", name="Ben",
                                     country="US", city="York")],
                          checked=10, missing=1,
                          next=dict(after_scene="s", after_id="9"))
    assert client.user.call_count == 10
    assert search.UserSearch(tag="Art").matches(dict(tags=["art"]))


def test_item_matches_live_fields_and_excludes_changed_scene(monkeypatch):
    hits = [{"scene": "s", "item": str(i)} for i in range(3)]
    monkeypatch.setattr(search, "candidates", lambda *_: hits)
    client = Mock()
    item = dict(title="Red book", category="Paper", tags="a, B", scene="s", status=0)
    client.item.side_effect = [item, dict(item, scene="new"), dict(item, tags="ab")]
    monkeypatch.setattr(search, "EntityQueryClient", lambda: client)
    filters = search.ItemSearch(title="book", category="paper", tag="b")
    result = search.search("item", filters)
    assert result["rows"] == [dict(id="0", title="Red book", category="Paper",
                                   scene="s", status=0)]
    assert result["next"] is None


def test_event_scope_filter_order_and_legacy_response(monkeypatch):
    records = {"click": [dict(id="i", score=9), dict(id="other", score=11)],
               "buy": [dict(id="i", score=12)], "stay": [dict(id="i", score=13)]}
    client = Mock()
    client.events.side_effect = lambda user, scene, kind: records.get(kind, [])
    monkeypatch.setattr(router, "EntityQueryClient", lambda: client)
    assert router.query_events("u", "s", "click")["events"] == records["click"]
    result = router.query_events("u", "s", "*", "i", start_time=9, end_time=12)
    assert result["events"] == [dict(id="i", score=12, event_type="buy"),
                                dict(id="i", score=9, event_type="click")]
    with pytest.raises(HTTPException) as error:
        router.query_events("u", "s", "click", start_time=2, end_time=1)
    assert error.value.status_code == 400
    assert client.events.call_count == 7
