"""Create an Elasticsearch connection using console settings."""

from elasticsearch import Elasticsearch

from rec_console.config.settings import setting


def connect():
    verify = setting("ES_VERIFY_CERTS").lower() == "true"
    return Elasticsearch(
        [setting("ES_HOST")],
        basic_auth=(
            setting("ES_USER"),
            setting("ES_PASSWORD"),
        ),
        verify_certs=verify,
    )
