"""Fail closed before sending HTTP requests in an E2E process."""

import httpx


class NoExternalHttp(httpx.AsyncBaseTransport):
    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(
            "External HTTP is disabled in E2E mode", request=request
        )


def e2e_transport(enabled: bool) -> httpx.AsyncBaseTransport | None:
    return NoExternalHttp() if enabled else None
