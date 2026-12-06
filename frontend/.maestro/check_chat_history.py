"""Verify E2E message persistence through the chat history API."""

import json
import os
from collections import Counter
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

EVENT_ID = "00000000-0000-4000-8000-000000000361"
EXPECTED = ("TG361 online", "TG361 offline")


def assert_unique_messages(fetch_page):
    counts = Counter()
    cursor = None
    seen = set()
    while True:
        page = fetch_page(cursor)
        counts.update(message["text"] for message in page["messages"])
        cursor = page["next_cursor"]
        if cursor is None:
            break
        if cursor in seen:
            raise AssertionError("Chat history repeated a pagination cursor")
        seen.add(cursor)
    for text in EXPECTED:
        if counts[text] != 1:
            raise AssertionError(f"Expected one persisted {text!r}, found {counts[text]}")


def main():
    base = os.environ.get("E2E_API_URL", "http://127.0.0.1:8000").rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"}:
        raise ValueError("The E2E history verifier requires a local HTTP backend")
    login = Request(
        f"{base}/api/auth/test-login",
        data=json.dumps({"role": "user"}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(login, timeout=10) as response:
        token = json.load(response)["access_token"]

    def fetch_page(cursor):
        query = {"limit": 50}
        if cursor is not None:
            query["before"] = cursor
        request = Request(
            f"{base}/api/events/{EVENT_ID}/chat/messages?{urlencode(query)}",
            headers={"Authorization": f"Bearer {token}"},
        )
        with urlopen(request, timeout=10) as response:
            return json.load(response)

    assert_unique_messages(fetch_page)
    print("Chat history contains exactly one online and one offline message")


if __name__ == "__main__":
    main()
