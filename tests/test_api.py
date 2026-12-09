"""API parity, bounded transport, and privacy tests using synthetic inputs."""
import asyncio
from pathlib import Path

import pytest

pytest.importorskip("fastapi", reason="Install the optional api dependencies to run API tests.")
pytest.importorskip("httpx", reason="Install the optional api dependencies to run API tests.")
from fastapi.testclient import TestClient

from agrogenome_eval import api
from agrogenome_eval.sequence_analysis import analyze_fasta, analyze_sequence

DNA = "/api/v1/genomelab/analyze-dna"
FASTA = "/api/v1/genomelab/analyze-fasta"


@pytest.fixture
def client():
    with TestClient(api.app, base_url="http://127.0.0.1:8000",
                    raise_server_exceptions=False) as client:
        yield client


def assert_error(response, status):
    assert response.status_code == status
    assert set(response.json()) == {"error"}
    assert set(response.json()["error"]) == {"code", "message"}


def test_health(client):
    assert client.get("/api/v1/health").json() == {"status": "ok", "api_version": "1.0"}


@pytest.mark.parametrize("sequence", ["ACGT", "acgt", "aCgT", "A", "T", "GGC", "TTAA", "AAGC", "AGT"])
def test_dna_parity(client, sequence):
    response = client.post(DNA, json={"sequence": sequence})
    assert response.status_code == 200
    data = response.json()
    assert data["result"] == analyze_sequence(sequence)
    assert data["input_mode"] == "dna"
    assert data["api_schema_version"] == "1.0"
    assert data["engine_version"] == api.ENGINE_VERSION
    assert data["scientific_limitations"] == api.LIMITATIONS


@pytest.mark.parametrize("sequence", ["", "N", "R", "ACGU", "AC-G", "AC G", "AC\tG", "ACG\n", "123", ">id", " AC", "AC\vGT"])
def test_invalid_dna(client, sequence):
    assert_error(client.post(DNA, json={"sequence": sequence}), 422)


@pytest.mark.parametrize("payload", [{}, {"sequence": None}, {"sequence": 42},
                                    {"sequence": ["A"]}, {"sequence": True}, [],
                                    {"sequence": "AC", "path": "private.fa"}])
def test_schema(client, payload):
    assert_error(client.post(DNA, json=payload), 422)


@pytest.mark.parametrize("body", [b'{', b'null', b'"ACGT"', b'{"sequence":\xff}'])
def test_bad_json(client, body):
    assert_error(client.post(DNA, content=body, headers={"Content-Type": "application/json"}), 400 if b"\xff" in body else 422)


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
def test_fasta_parity(client, tmp_path, newline):
    content = newline.join(["", ">id_1  synthetic\tdescription  ", "aag", " \t", "c", ""]).encode()
    path = tmp_path / "reference.fa"
    path.write_bytes(content)
    response = client.post(FASTA, content=content, headers={"Content-Type": "application/octet-stream"})
    assert response.status_code == 200
    assert response.json()["result"] == analyze_fasta(path)
    assert response.json()["input_mode"] == "fasta"


@pytest.mark.parametrize("body", [b'', b'ACGT', b'>\nAC', b'> id\nAC', b'>>id\nAC',
                                 b'>id\x00bad\nAC', b'>id\nAC\xff', b'>id\nAC GT',
                                 b'>id\nAC\tGT', b'>one\nAC\n>two\nGT', b'>id\n',
                                 b'>id\nACGU', b'>id\nAC\vGT'])
def test_invalid_fasta(client, body):
    assert_error(client.post(FASTA, content=body, headers={"Content-Type": "application/octet-stream"}), 422)


@pytest.mark.parametrize("endpoint,media", [(DNA, "text/plain"), (FASTA, "application/json"),
                                           (FASTA, "multipart/form-data"), (DNA, "")])
def test_content_types(client, endpoint, media):
    assert_error(client.post(endpoint, content=b'AC', headers={"Content-Type": media}), 415)


@pytest.mark.parametrize("endpoint,media", [(DNA, "application/json"), (FASTA, "application/octet-stream")])
def test_oversized(client, endpoint, media):
    assert_error(client.post(endpoint, content=b'A' * (api.MAX_BODY_BYTES + 1),
                             headers={"Content-Type": media}), 413)


def test_boundary(client):
    body = b'>id\n' + b'A' * (api.MAX_BODY_BYTES - 4)
    assert client.post(FASTA, content=body, headers={"Content-Type": "application/octet-stream"}).status_code == 200


@pytest.mark.parametrize("declared", [None, b'1'])
def test_streamed_limit_before_processing(declared):
    sent = []
    chunks = iter([{"type": "http.request", "body": b'A' * api.MAX_BODY_BYTES, "more_body": True},
                   {"type": "http.request", "body": b'A', "more_body": False}])
    async def receive():
        return next(chunks)
    async def send(message):
        sent.append(message)
    async def forbidden_app(*args):
        pytest.fail("Oversized body reached processing")
    headers = [(b'host', b'127.0.0.1:8000'), (b'content-type', b'application/octet-stream')]
    if declared:
        headers.append((b'content-length', declared))
    asyncio.run(api.LocalRequestGuard(forbidden_app)(
        {"type": "http", "method": "POST", "path": FASTA, "headers": headers}, receive, send))
    assert sent[0]["status"] == 413


@pytest.mark.parametrize("headers,status", [({"Origin": "https://evil.example"}, 403),
    ({"Origin": "null"}, 403), ({"Host": "evil.example"}, 400),
    ({"Sec-Fetch-Site": "cross-site"}, 403), ({"Content-Encoding": "gzip"}, 415),
    ({"Content-Length": "oops"}, 400)])
def test_transport_protections(client, headers, status):
    assert_error(client.post(DNA, json={"sequence": "AC"}, headers=headers), status)


def test_allowed_origin_and_preflight(client):
    headers = {"Origin": "http://localhost:5173"}
    response = client.post(DNA, json={"sequence": "AC"}, headers=headers)
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == headers["Origin"]
    rejected = client.post(DNA, content=b"A", headers={**headers, "Content-Type": "text/plain"})
    assert_error(rejected, 415)
    assert rejected.headers["access-control-allow-origin"] == headers["Origin"]
    response = client.options(DNA, headers={**headers, "Access-Control-Request-Method": "POST",
                                            "Access-Control-Request-Headers": "content-type"})
    assert response.status_code == 200


@pytest.mark.parametrize("mode", ["success", "invalid", "unexpected", "write_error"])
def test_cleanup_and_safe_errors(client, monkeypatch, mode, caplog, capsys):
    paths = []
    original = api.analyze_fasta
    def inspect(path):
        paths.append(Path(path))
        if mode == "unexpected":
            raise OSError("private path /secret and confidential content")
        return original(path)
    monkeypatch.setattr(api, "analyze_fasta", inspect)
    if mode == "write_error":
        def fail_write(path, data):
            paths.append(path)
            raise OSError("private path /secret")
        monkeypatch.setattr(Path, "write_bytes", fail_write)
    body = b'>private_synthetic_marker\nACGTACG' if mode != "invalid" else b'>private_synthetic_marker\nNN'
    response = client.post(FASTA, content=body, headers={"Content-Type": "application/octet-stream"})
    expected = {"success": 200, "invalid": 422, "unexpected": 500, "write_error": 500}[mode]
    assert response.status_code == expected
    assert paths and all(not path.exists() and not path.parent.exists() for path in paths)
    if expected != 200:
        assert_error(response, expected)
        assert "private" not in response.text and "secret" not in response.text
    captured = capsys.readouterr()
    assert "private_synthetic_marker" not in caplog.text + captured.out + captured.err


def test_openapi_contract(client):
    schema = client.get("/openapi.json").json()
    assert schema["paths"][FASTA]["post"]["requestBody"]["content"].keys() == {"application/octet-stream"}
    assert "ErrorResponse" in schema["components"]["schemas"]

def test_raw_dna_not_logged_or_persisted(client, tmp_path, monkeypatch, caplog, capsys):
    monkeypatch.chdir(tmp_path)
    sequence = "AACCGGTTACGTTGCAACCCGGGTTT"
    assert client.post(DNA, json={"sequence": sequence}).status_code == 200
    assert_error(client.post(DNA, json={"sequence": sequence + "N"}), 422)
    assert list(tmp_path.iterdir()) == []
    captured = capsys.readouterr()
    assert sequence not in caplog.text + captured.out + captured.err


def test_disallowed_preflight(client):
    assert_error(client.options(DNA, headers={"Origin": "https://evil.example",
                                              "Access-Control-Request-Method": "POST"}), 403)
