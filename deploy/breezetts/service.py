"""Authenticate the upstream inference API without changing its model runtime."""

import hmac
import os

from breeze_infer import api


class ServiceKey:
    def __init__(self, app, key: str):
        self.app = app
        self.key = key.encode("utf-8")

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] != "/health":
            headers = dict(scope.get("headers", []))
            if not hmac.compare_digest(headers.get(b"xi-api-key", b""), self.key):
                await send({"type": "http.response.start", "status": 401,
                            "headers": [(b"content-type", b"application/json")]})
                await send({"type": "http.response.body", "body": b'{"error":"unauthorized"}'})
                return
        await self.app(scope, receive, send)


def main():
    # ITT_API_KEY supports an in-place transition from the existing local service.
    key = os.environ.get("BREEZE_TTS_SERVICE_KEY") or os.environ.get("ITT_API_KEY", "")
    if len(key) < 20:
        raise SystemExit("A service key of at least 20 characters is required")
    api.app.add_middleware(ServiceKey, key=key)
    api.main()


if __name__ == "__main__":
    main()
