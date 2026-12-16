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
# Markers reserved by the model: a text carrying one is not sent to it.
_RESERVED = re.compile(r"<\||</?(?:think|answer)>", re.IGNORECASE)


class _Stoppable(Protocol):
    def stop(self) -> None: ...


def _exceeds_context(response: httpx.Response) -> bool:
    if response.status_code != 400:
        return False
    body = response.json()
    error = body.get("error") if isinstance(body, dict) else None
    return isinstance(error, dict) and error.get("type") == "exceed_context_size_error"


class LlamaTextClassifier:
    def __init__(self, client: httpx.Client, server: _Stoppable | None = None) -> None:
        self._client = client
        self._server = server

    def classify(self, text: str) -> TextPrediction:
        if is_spam(text):
            return TextPrediction(flagged=True, category="spam")
        if _RESERVED.search(text):
            return TextPrediction(flagged=True)
        output = self._ask(text)
        # A text that does not fit in the context cannot be evaluated.
        if output is None:
            return TextPrediction(flagged=True)
        # Anything but an explicit "safe" is flagged.
        if output.partition("\n")[0].strip() == "safe":
            return TextPrediction(flagged=False)
        answer = _ANSWER.search(output)
        return TextPrediction(
            flagged=True, category=_CATEGORIES[answer[1]] if answer else None
        )

    def _ask(self, text: str) -> str | None:
        """Return the output, or ``None`` if the text exceeds the context."""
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
        if _exceeds_context(response):
            return None
        response.raise_for_status()
        message = response.json()["choices"][0]["message"]
        parts = (message.get("reasoning_content"), message.get("content"))
        return " ".join(part or "" for part in parts).strip()

    def close(self) -> None:
        self._client.close()
        if self._server is not None:
            self._server.stop()
