"""Transport policy only; no genomic calculations or content logging."""
import asyncio
from collections import deque
from dataclasses import dataclass
import ipaddress
import os
import re
import time
from urllib.parse import urlsplit

from starlette.responses import JSONResponse

MAX_BODY_BYTES = 1024 * 1024
LOCAL_ORIGINS = tuple(f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 8000))
LOCAL_HOSTS = ("localhost", "127.0.0.1", "localhost:8000", "127.0.0.1:8000")
ANALYSIS_PATHS = {"/api/v1/genomelab/analyze-dna": "application/json",
                  "/api/v1/genomelab/analyze-fasta": "application/octet-stream"}
HOST_PATTERN = re.compile(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$")


def error(status, code, message):
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def https_origin(value):
    try:
        parsed = urlsplit(value)
        if (parsed.scheme != "https" or not parsed.hostname or value != f"https://{parsed.hostname}"
                or not HOST_PATTERN.fullmatch(parsed.hostname)
                or parsed.username or parsed.password or parsed.port not in (None, 443)
                or parsed.path or parsed.query or parsed.fragment or parsed.netloc != parsed.hostname
                or parsed.hostname in ("localhost",) or parsed.hostname.endswith(".localhost")):
            raise ValueError
    except ValueError:
        raise ValueError("Production origins must be exact HTTPS origins without paths, credentials or ports.") from None
    return value


@dataclass(frozen=True)
class Settings:
    environment: str = "development"
    origins: tuple[str, ...] = LOCAL_ORIGINS
    hosts: tuple[str, ...] = LOCAL_HOSTS
    max_concurrency: int = 2
    body_timeout: float = 10
    analysis_timeout: float = 20
    global_rate: int = 30
    client_rate: int = 10
    forwarded_allow_ips: str = ""

    def __post_init__(self):
        if self.environment not in ("development", "production"):
            raise ValueError("GENOMELAB_ENV must be development or production.")
        if not 1 <= self.max_concurrency <= 8 or not 0 < self.body_timeout <= 30 or not 0 < self.analysis_timeout <= 25:
            raise ValueError("Invalid concurrency or timeout budget.")
        if not 1 <= self.client_rate <= self.global_rate <= 1000:
            raise ValueError("Invalid rate budget.")
        if self.environment == "production":
            if not self.origins or not self.hosts:
                raise ValueError("Production requires GENOMELAB_ORIGINS and GENOMELAB_HOSTS.")
            for origin in self.origins:
                https_origin(origin)
            for host in self.hosts:
                if not HOST_PATTERN.fullmatch(host) or host.endswith(".localhost"):
                    raise ValueError("Production hosts must be exact DNS hostnames without ports or wildcards.")
        for item in self.forwarded_allow_ips.split(","):
            if item.strip():
                network = ipaddress.ip_network(item.strip(), strict=False)
                if network.prefixlen == 0:
                    raise ValueError("Trust-all proxy networks are forbidden.")

    @classmethod
    def from_env(cls):
        environment = os.getenv("GENOMELAB_ENV", "development")
        def values(name):
            return tuple(item.strip() for item in os.getenv(name, "").split(",") if item.strip())
        return cls(environment=environment,
                   origins=values("GENOMELAB_ORIGINS") if environment == "production" else LOCAL_ORIGINS,
                   hosts=values("GENOMELAB_HOSTS") if environment == "production" else LOCAL_HOSTS,
                   max_concurrency=int(os.getenv("GENOMELAB_MAX_CONCURRENCY", "2")),
                   body_timeout=float(os.getenv("GENOMELAB_BODY_TIMEOUT", "10")),
                   analysis_timeout=float(os.getenv("GENOMELAB_ANALYSIS_TIMEOUT", "20")),
                   global_rate=int(os.getenv("GENOMELAB_GLOBAL_RATE", "30")),
                   client_rate=int(os.getenv("GENOMELAB_CLIENT_RATE", "10")),
                   forwarded_allow_ips=os.getenv("GENOMELAB_FORWARDED_ALLOW_IPS", ""))


class LocalRequestGuard:
    """Bound transport and in-flight work; reject before parsing input.

    The historical name remains import-compatible. Rate state is process-local.
    Timed-out work retains its slot until it actually finishes (threads cannot
    be safely killed). Nothing stores input content beyond the active request.
    """
    def __init__(self, app, settings=None):
        self.app = app
        self.settings = settings or Settings()
        self.active = 0
        self.events = deque()
        self.tasks = set()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {}
        for key, value in scope["headers"]:
            headers.setdefault(key, []).append(value.decode("latin-1"))
        settings = self.settings

        async def secured_send(message):
            if message["type"] == "http.response.start":
                extra = [(b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff"),
                         (b"referrer-policy", b"no-referrer"), (b"x-frame-options", b"DENY"),
                         (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"),
                         (b"permissions-policy", b"camera=(), microphone=(), geolocation=()")]
                if settings.environment == "production":
                    extra.append((b"strict-transport-security", b"max-age=31536000"))
                origins = headers.get(b"origin", [])
                if len(origins) == 1 and origins[0] in settings.origins:
                    extra += [(b"access-control-allow-origin", origins[0].encode()), (b"vary", b"Origin")]
                names = {key for key, _ in extra}
                message = {**message, "headers": [(k, v) for k, v in message.get("headers", []) if k not in names] + extra}
            await send(message)

        async def reject(status, code, message):
            response = error(status, code, message)
            if status in (429, 503):
                response.headers["Retry-After"] = "60" if status == 429 else "1"
            await response(scope, receive, secured_send)

        if len(headers.get(b"host", [])) != 1 or headers[b"host"][0] not in settings.hosts:
            return await reject(400, "invalid_host", "Host is not allowed.")
        origins = headers.get(b"origin", [])
        if len(origins) > 1 or (origins and origins[0] not in settings.origins):
            return await reject(403, "forbidden_origin", "Origin is not allowed.")
        if not origins and headers.get(b"sec-fetch-site") == ["cross-site"]:
            return await reject(403, "forbidden_origin", "Cross-site requests are not allowed.")
        if b"content-encoding" in headers:
            return await reject(415, "unsupported_media_type", "Encoded request bodies are unsupported.")
        lengths = headers.get(b"content-length", [])
        if lengths:
            if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdecimal():
                return await reject(400, "invalid_length", "Invalid Content-Length.")
            if len(lengths[0].lstrip("0")) > 7 or int(lengths[0].lstrip("0") or "0") > MAX_BODY_BYTES:
                return await reject(413, "body_too_large", "Request body exceeds 1048576 bytes.")
        analysis = scope["method"] == "POST" and scope["path"] in ANALYSIS_PATHS
        if analysis:
            types = headers.get(b"content-type", [])
            if len(types) != 1 or types[0].split(";", 1)[0].strip().lower() != ANALYSIS_PATHS[scope["path"]]:
                return await reject(415, "unsupported_media_type", "Unsupported Content-Type.")
            if settings.environment == "production":
                now = time.monotonic()
                while self.events and self.events[0][0] <= now - 60:
                    self.events.popleft()
                peer = (scope.get("client") or ("unknown", 0))[0]
                if len(self.events) >= settings.global_rate or sum(client == peer for _, client in self.events) >= settings.client_rate:
                    return await reject(429, "rate_limited", "Analysis request budget exceeded. Try again later.")
                self.events.append((now, peer))
            if self.active >= settings.max_concurrency:
                return await reject(503, "busy", "Analysis capacity is busy. Try again later.")
            self.active += 1
        transferred = False
        try:
            body = bytearray()
            deadline = asyncio.get_running_loop().time() + settings.body_timeout
            while True:
                remaining = deadline - asyncio.get_running_loop().time()
                if remaining <= 0:
                    return await reject(408, "request_timeout", "Request body deadline exceeded.")
                try:
                    message = await asyncio.wait_for(receive(), remaining)
                except asyncio.TimeoutError:
                    return await reject(408, "request_timeout", "Request body deadline exceeded.")
                if message["type"] == "http.disconnect":
                    return
                chunk = message.get("body", b"")
                if len(body) + len(chunk) > MAX_BODY_BYTES:
                    return await reject(413, "body_too_large", "Request body exceeds 1048576 bytes.")
                body.extend(chunk)
                if not message.get("more_body", False):
                    break
            replayed = False
            async def replay():
                nonlocal replayed
                if replayed:
                    return await receive()
                replayed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            if not analysis:
                return await self.app(scope, replay, secured_send)
            messages = []
            async def capture(message):
                messages.append(message)
            async def run():
                try:
                    await self.app(scope, replay, capture)
                except Exception:
                    messages.clear()
                    await error(500, "internal_error", "Analysis could not be completed.")(scope, replay, capture)
                finally:
                    self.active -= 1
            task = asyncio.create_task(run())
            transferred = True
            self.tasks.add(task)
            task.add_done_callback(self.tasks.discard)
            try:
                await asyncio.wait_for(asyncio.shield(task), settings.analysis_timeout)
            except asyncio.TimeoutError:
                return await reject(504, "analysis_timeout", "Analysis response deadline exceeded.")
            for message in messages:
                await secured_send(message)
        finally:
            if analysis and not transferred:
                self.active -= 1
