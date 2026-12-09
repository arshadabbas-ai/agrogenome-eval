"""Supported privacy-preserving launcher; one process owns the abuse budgets."""
import os
import uvicorn
from .api_security import Settings


def server_options(settings):
    production = settings.environment == "production"
    port = int(os.getenv("PORT", "10000" if production else "8000"))
    if not 1 <= port <= 65535:
        raise ValueError("PORT must be a valid TCP port.")
    return dict(host="0.0.0.0" if production else "127.0.0.1", port=port,
                workers=1, access_log=False, log_level="critical", server_header=False,
                proxy_headers=bool(settings.forwarded_allow_ips),
                forwarded_allow_ips=settings.forwarded_allow_ips,
                limit_concurrency=32, backlog=32, timeout_keep_alive=5,
                timeout_graceful_shutdown=25)


def main():
    settings = Settings.from_env()
    from .api import create_app
    uvicorn.run(create_app(settings), **server_options(settings))


if __name__ == "__main__":
    main()
