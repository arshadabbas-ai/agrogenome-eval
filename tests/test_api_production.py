"""Synthetic production transport/security regressions; no network services."""
import asyncio
from dataclasses import replace
import json
import threading
import time

import pytest
from fastapi.testclient import TestClient
from agrogenome_eval import api
from agrogenome_eval.api_security import LocalRequestGuard, Settings
from agrogenome_eval.serve import server_options
from agrogenome_eval.sequence_analysis import analyze_sequence, analyze_fasta

DNA = "/api/v1/genomelab/analyze-dna"
FASTA = "/api/v1/genomelab/analyze-fasta"
PROD = Settings(environment="production", origins=("https://studio.genomelab.example",), hosts=("api.genomelab.example",))


def client(settings=PROD):
    return TestClient(api.create_app(settings), base_url="https://api.genomelab.example", raise_server_exceptions=False)


@pytest.mark.parametrize("setting", [dict(origins=()), dict(hosts=()), dict(origins=("*",)),
    dict(origins=("http://studio.genomelab.example",)), dict(origins=("https://studio.genomelab.example/path",)),
    dict(origins=("https://user:secret@studio.genomelab.example",)), dict(origins=("https://localhost",)),
    dict(hosts=("*.genomelab.example",)), dict(hosts=("api.genomelab.example:443",)),
    dict(hosts=("localhost",)), dict(forwarded_allow_ips="*"), dict(max_concurrency=0),
    dict(body_timeout=float("nan")), dict(analysis_timeout=26), dict(global_rate=0),
    dict(origins=("https://studio.genomelab.example?",)),
    dict(origins=("https://stu\tdio.genomelab.example",)),
    dict(origins=("https://studio.genomelab.example#",)),
    dict(forwarded_allow_ips="0.0.0.0/0"), dict(forwarded_allow_ips="::/0")])
def test_fail_closed_settings(setting):
    with pytest.raises(ValueError):
        replace(PROD, **setting)


def test_environment_requires_production_allowlists(monkeypatch):
    monkeypatch.setenv("GENOMELAB_ENV", "production")
    monkeypatch.delenv("GENOMELAB_ORIGINS", raising=False)
    monkeypatch.delenv("GENOMELAB_HOSTS", raising=False)
    with pytest.raises(ValueError):
        Settings.from_env()
    monkeypatch.setenv("GENOMELAB_ORIGINS", "https://studio.genomelab.example")
    monkeypatch.setenv("GENOMELAB_HOSTS", "api.genomelab.example")
    assert Settings.from_env() == PROD


@pytest.mark.parametrize("headers,status", [({"Origin":"https://evil.example"},403),
    ({"Origin":"null"},403), ({"Origin":"http://localhost:5173"},403),
    ({"Host":"evil.example"},400), ({"Host":"api.genomelab.example.evil.example"},400),
    ({"X-Forwarded-Host":"api.genomelab.example", "Host":"evil.example"},400)])
def test_exact_origin_host_and_no_forwarded_host_bypass(headers,status):
    with client() as c:
        response = c.post(DNA, json={"sequence":"AAGC"}, headers=headers)
        assert response.status_code == status
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"


def test_production_parity_cors_headers_and_cleanup(tmp_path):
    with client() as c:
        origin = {"Origin":PROD.origins[0]}
        for sequence in ("AAGC", "ACG", "acgt" * 12500):
            response = c.post(DNA, json={"sequence":sequence}, headers=origin)
            assert response.json()["result"] == analyze_sequence(sequence)
            assert response.headers["access-control-allow-origin"] == PROD.origins[0]
            assert "access-control-allow-credentials" not in response.headers
            assert response.headers["strict-transport-security"] == "max-age=31536000"
        data=b">synthetic  sample\r\nAAGC\r\n"
        path=tmp_path/"reference.fa"; path.write_bytes(data)
        response=c.post(FASTA,content=data,headers={**origin,"Content-Type":"application/octet-stream"})
        assert response.json()["result"] == analyze_fasta(path)
        assert c.get("/docs").status_code == 404
        assert c.get("/openapi.json").status_code == 404
        assert c.options(DNA,headers={**origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"}).status_code == 200
        response=c.post(DNA,content=b"A"*(api.MAX_BODY_BYTES+1),headers={**origin,"Content-Type":"application/json"})
        assert response.status_code == 413
        assert response.headers["access-control-allow-origin"] == PROD.origins[0]


def test_rate_limits_ignore_spoofed_forwarding_and_health_is_available(monkeypatch):
    now=[100.0]
    monkeypatch.setattr("agrogenome_eval.api_security.time.monotonic", lambda:now[0])
    with client(replace(PROD,client_rate=2,global_rate=3)) as c:
        for ip in ("192.0.2.1","192.0.2.2"):
            assert c.post(DNA,json={"sequence":"AAGC"},headers={"X-Forwarded-For":ip}).status_code == 200
        response=c.post(DNA,json={"sequence":"AAGC"},headers={"X-Forwarded-For":"192.0.2.3"})
        assert response.status_code == 429 and response.headers["retry-after"] == "60"
        assert c.get("/api/v1/health").status_code == 200
        now[0]=161
        assert c.post(DNA,json={"sequence":"AAGC"}).status_code == 200


def test_proxy_and_startup_policy(monkeypatch):
    monkeypatch.setenv("PORT","12345")
    options=server_options(PROD)
    assert options["host"] == "0.0.0.0" and options["port"] == 12345
    assert options["workers"] == 1 and options["limit_concurrency"] == 32
    assert options["access_log"] is False and options["proxy_headers"] is False
    assert options["log_level"] == "critical"
    trusted=server_options(replace(PROD,forwarded_allow_ips="192.0.2.0/24"))
    assert trusted["proxy_headers"] and trusted["forwarded_allow_ips"] == "192.0.2.0/24"
    monkeypatch.delenv("PORT")
    assert server_options(Settings())["host"] == "127.0.0.1"
    assert server_options(Settings())["port"] == 8000


def test_timeout_retains_capacity_until_work_and_fasta_cleanup_finish(monkeypatch):
    release=threading.Event(); started=threading.Event(); paths=[]
    original=api.analyze_fasta
    def slow(path):
        paths.append(path); started.set(); release.wait(3); return original(path)
    monkeypatch.setattr(api,"analyze_fasta",slow)
    try:
        with client(replace(PROD,max_concurrency=1,analysis_timeout=0.05)) as c:
            response=c.post(FASTA,content=b">synthetic\nACG",headers={"Content-Type":"application/octet-stream"})
            assert started.is_set() and response.status_code == 504
            assert response.json()["error"]["code"] == "analysis_timeout"
            assert c.post(DNA,json={"sequence":"ACG"}).status_code == 503
            assert c.get("/api/v1/health").status_code == 200
            release.set()
            for _ in range(100):
                response=c.post(DNA,json={"sequence":"ACG"})
                if response.status_code != 503: break
                time.sleep(0.01)
            assert response.status_code == 200
            assert all(not path.exists() and not path.parent.exists() for path in paths)
    finally:
        release.set()


def test_upload_deadline_and_streamed_limit():
    async def scenario(kind):
        sent=[]
        async def forbidden(*args): pytest.fail("Rejected transport reached application")
        guard=LocalRequestGuard(forbidden,replace(PROD,body_timeout=0.02))
        chunks=iter([{"type":"http.request","body":b"A"*api.MAX_BODY_BYTES,"more_body":True},
                     {"type":"http.request","body":b"A","more_body":False}])
        async def receive():
            if kind == "timeout": await asyncio.sleep(0.1)
            return next(chunks)
        async def send(message): sent.append(message)
        scope={"type":"http","method":"POST","path":FASTA,"headers":[(b"host",b"api.genomelab.example"),(b"content-type",b"application/octet-stream")]}
        await guard(scope,receive,send)
        assert sent[0]["status"] == (408 if kind == "timeout" else 413)
        assert guard.active == 0
    asyncio.run(scenario("timeout"));asyncio.run(scenario("large"))


def test_production_errors_do_not_disclose_content(monkeypatch,caplog,capsys):
    def fail(sequence): raise RuntimeError("secret path and DNA marker "+sequence)
    monkeypatch.setattr(api,"analyze_sequence",fail)
    with client() as c:
        response=c.post(DNA,json={"sequence":"AAGC"})
        assert response.status_code == 500
        assert "secret" not in response.text and "AAGC" not in response.text
    captured=capsys.readouterr()
    assert "DNA marker" not in caplog.text+captured.out+captured.err


def test_global_budget_applies_across_clients():
    import httpx
    async def scenario():
        application=api.create_app(replace(PROD,global_rate=2,client_rate=2))
        for index in range(3):
            transport=httpx.ASGITransport(app=application,client=(f"192.0.2.{index+1}",1234))
            async with httpx.AsyncClient(transport=transport,base_url="https://api.genomelab.example") as c:
                response=await c.post(DNA,json={"sequence":"ACG"})
                assert response.status_code == (200 if index < 2 else 429)
    asyncio.run(scenario())


@pytest.mark.parametrize("extra,status", [([(b"host",b"evil.example")],400),
    ([(b"origin",PROD.origins[0].encode()),(b"origin",b"https://evil.example")],403),
    ([(b"content-length",b"1"),(b"content-length",b"2")],400)])
def test_duplicate_transport_headers(extra,status):
    async def scenario():
        sent=[]
        async def forbidden(*args): pytest.fail("Rejected headers reached application")
        async def receive(): return {"type":"http.request","body":b"{}","more_body":False}
        async def send(message): sent.append(message)
        scope={"type":"http","method":"POST","path":DNA,
               "headers":[(b"host",b"api.genomelab.example"),(b"content-type",b"application/json")]+extra}
        await LocalRequestGuard(forbidden,PROD)(scope,receive,send)
        assert sent[0]["status"] == status
    asyncio.run(scenario())


def test_real_production_server_smoke(tmp_path):
    import os
    import socket
    import subprocess
    import sys
    import httpx
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
    env={k:v for k,v in os.environ.items() if not k.startswith("GENOMELAB_")}
    env.update(GENOMELAB_ENV="production",GENOMELAB_ORIGINS=PROD.origins[0],GENOMELAB_HOSTS=PROD.hosts[0],PORT=str(port))
    # Same supported launcher options; isolate the socket to loopback for this
    # test. Platform TLS termination is deliberately outside a local smoke test.
    code="from agrogenome_eval.api import app; from agrogenome_eval.api_security import Settings; from agrogenome_eval.serve import server_options; import uvicorn; opts=server_options(Settings.from_env()); opts['host']='127.0.0.1'; uvicorn.run(app, **opts)"
    process=subprocess.Popen([sys.executable,"-c",code],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}",headers={"Host":PROD.hosts[0],"Origin":PROD.origins[0]},trust_env=False,timeout=2) as c:
            for _ in range(100):
                try:
                    if c.get("/api/v1/health").status_code == 200: break
                except httpx.TransportError: pass
                assert process.poll() is None
                time.sleep(0.05)
            else: pytest.fail("Local production-style server did not start")
            response=c.post(DNA,json={"sequence":"ACG"})
            assert response.status_code == 200 and response.json()["result"] == analyze_sequence("ACG")
            content=b">synthetic_smoke\r\nAAGC\r\n"
            path=tmp_path/"smoke.fa";path.write_bytes(content)
            response=c.post(FASTA,content=content,headers={"Content-Type":"application/octet-stream"})
            assert response.json()["result"] == analyze_fasta(path)
            assert c.post(DNA,json={"sequence":"ACGN"}).status_code == 422
            assert c.get("/api/v1/health",headers={"Host":"evil.example"}).status_code == 400
            assert c.get("/api/v1/health",headers={"Origin":"https://evil.example"}).status_code == 403
    finally:
        process.terminate()
        stdout,stderr=process.communicate(timeout=10)
    assert stdout == b"" and stderr == b""


def test_proxy_middleware_cannot_use_untrusted_forwarding_to_evade_limits():
    import httpx
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware
    async def scenario(peer, values):
        application=ProxyHeadersMiddleware(api.create_app(replace(PROD,client_rate=2)), trusted_hosts=["192.0.2.10"])
        transport=httpx.ASGITransport(app=application,client=(peer,1234))
        async with httpx.AsyncClient(transport=transport,base_url="https://api.genomelab.example") as c:
            for index,value in enumerate(values):
                response=await c.post(DNA,json={"sequence":"ACG"},headers={"X-Forwarded-For":value})
                assert response.status_code == (200 if index < 2 else 429)
    # Direct, untrusted peer: ignore every asserted client IP.
    asyncio.run(scenario("198.51.100.20", ["203.0.113.1","203.0.113.2","203.0.113.3"]))
    # Trusted immediate proxy: take the rightmost untrusted hop, not an
    # attacker-supplied left prefix. Actual provider sanitization remains a gate.
    asyncio.run(scenario("192.0.2.10", [f"203.0.113.{i}, 198.51.100.20" for i in range(1,4)]))
