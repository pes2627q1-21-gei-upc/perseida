"""Text classifier: spam rules, then Sing-Guard served by llama-server (TG-101)."""

import re
from typing import Protocol

import httpx

from app.classifiers import TextPrediction
from app.spam import is_spam

REQUEST_TIMEOUT_SECONDS = 60.0

_CATEGORIES = {
    "A": "sexual",
    "B": "crime_violence",
    "C": "unethical",
    "D": "cybersecurity",
    "E": "agent_safety",
    "F": "political",
    "G": "animal_abuse",
}
_ANSWER = re.compile(r"<answer>([A-G])\.")


class _Stoppable(Protocol):
    def stop(self) -> None: ...


class LlamaTextClassifier:
    def __init__(self, client: httpx.Client, server: _Stoppable | None = None) -> None:
        self._client = client
        self._server = server

    def classify(self, text: str) -> TextPrediction:
        if is_spam(text):
            return TextPrediction(flagged=True, category="spam")
        output = self._ask(text)
        # Anything but an explicit "safe" is flagged.
        if output.partition("\n")[0].strip() == "safe":
            return TextPrediction(flagged=False)
        answer = _ANSWER.search(output)
        return TextPrediction(
            flagged=True, category=_CATEGORIES[answer[1]] if answer else None
        )

    def _ask(self, text: str) -> str:
        response = self._client.post(
            "/v1/chat/completions",
            json={
                "messages": [
                    {"role": "user", "content": [{"type": "text", "text": text}]}
                ],
                "max_tokens": 8,
                "temperature": 0,
                "chat_template_kwargs": {
                    "thinking_type": "fast",
                    "enable_thinking": False,
                },
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        message = response.json()["choices"][0]["message"]
        parts = (message.get("reasoning_content"), message.get("content"))
        return " ".join(part or "" for part in parts).strip()

    def close(self) -> None:
        self._client.close()
        if self._server is not None:
            self._server.stop()
