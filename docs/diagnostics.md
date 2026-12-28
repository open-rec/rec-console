# Entity diagnostics

[OpenRec Console](../README.md)

**实体排查** shows user and item fields, extension attributes and the original JSON.
Use **ID 直查** for the current record in Redis. **条件检索** finds IDs using the
active Elasticsearch text-search aliases in either mode. Each page checks up to
10 candidates against rec-server and excludes missing or mismatched records.
Use the returned `next` cursor (`after_scene` and `after_id` together) even when a
page has no matching rows. Index refreshes can lag online writes.

| Entity | Criteria |
| --- | --- |
| User | Name, country, city, tag and scene. The scene describes index membership. |
| Item | Title, category, tag and scene. |
| Event | User and scene, a type or `*` for the six common types, optional exact item ID and inclusive start/end times in Unix seconds. |

Name and title require indexed terms and a case-insensitive substring match
in the current record. Tags and other profile fields match exact values
ignoring case. Scenes and IDs are case-sensitive. Open a user's events from a
search result to carry over the indexed scene. The browser converts local times
to Unix seconds. Redis stores one timestamp per item in each user, scene and
type combination. Use Hive history for event counts.
