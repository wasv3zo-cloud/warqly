"""The desktop app's engine answers only requests that carry its secret key."""
from fastapi.testclient import TestClient

from app.db import init_db
from app.main import AccessKey, app

init_db()

guarded = TestClient(AccessKey(app, key="s3cret"))


def test_key_is_required():
    for path in ("/health", "/wrong/health", "/s3cretX/health", "/s3cret"):
        assert guarded.get(path).status_code == 403


def test_key_opens_the_api():
    assert guarded.get("/s3cret/health").json()["ok"]
    assert guarded.post("/s3cret/tasks", json={"tool": "merge-pdf"}).status_code == 201
