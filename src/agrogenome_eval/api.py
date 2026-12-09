"""Local-only GenomeLab adapter; scientific behavior lives in sequence_analysis."""
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from fastapi import Body, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StrictStr
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware

from .sequence_analysis import analyze_fasta, analyze_sequence

MAX_BODY_BYTES = 1024 * 1024
SCHEMA_VERSION = "1.0"
ENGINE_VERSION = version("agrogenome-eval")
LIMITATIONS = [
    "Unambiguous A/C/G/T DNA only; exactly one record for FASTA.",
    "Descriptive sequence facts only; no species, phenotype, function, or clinical inference.",
    "Complement retains input order (3-prime to 5-prime); reverse complement is 5-prime to 3-prime.",
]
ORIGINS = [f"http://{host}:{port}" for host in ("localhost", "127.0.0.1")
           for port in (5173, 8000)]
HOSTS = {"localhost", "127.0.0.1", "localhost:8000", "127.0.0.1:8000"}


class DNAInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sequence: StrictStr


class Analysis(BaseModel):
    sequence: str
    length: int
    nucleotide_counts: dict[str, int]
    gc_percentage: float
    complement: str
    reverse_complement: str


class FastaAnalysis(Analysis):
    record_id: str
    description: str


class DNAResponse(BaseModel):
    api_schema_version: Literal["1.0"] = SCHEMA_VERSION
    input_mode: Literal["dna"] = "dna"
    engine_version: str = ENGINE_VERSION
    scientific_limitations: list[str] = LIMITATIONS
    result: Analysis


class FastaResponse(DNAResponse):
    input_mode: Literal["fasta"] = "fasta"
    result: FastaAnalysis


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


def error(status, code, message):
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


class LocalRequestGuard:
    """Bound actual streamed bytes before JSON parsing or scientific processing."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {}
        for key, value in scope["headers"]:
            headers.setdefault(key, []).append(value.decode("latin-1"))

        async def reject(status, code, message):
            response = error(status, code, message)
            allowed_origin = headers.get(b"origin", [])
            if len(allowed_origin) == 1 and allowed_origin[0] in ORIGINS:
                response.headers["Access-Control-Allow-Origin"] = allowed_origin[0]
                response.headers["Vary"] = "Origin"
            await response(scope, receive, send)

        if len(headers.get(b"host", [])) != 1 or headers[b"host"][0] not in HOSTS:
            return await reject(400, "invalid_host", "Use the local API host on port 8000.")
        origins = headers.get(b"origin", [])
        if len(origins) > 1 or (origins and origins[0] not in ORIGINS):
            return await reject(403, "forbidden_origin", "Origin is not allowed.")
        if not origins and headers.get(b"sec-fetch-site") == ["cross-site"]:
            return await reject(403, "forbidden_origin", "Cross-site requests are not allowed.")
        if b"content-encoding" in headers:
            return await reject(415, "unsupported_media_type", "Encoded request bodies are unsupported.")
        lengths = headers.get(b"content-length", [])
        if lengths:
            if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdecimal():
                return await reject(400, "invalid_length", "Invalid Content-Length.")
            # Avoid converting arbitrarily long attacker-controlled integers.
            if len(lengths[0].lstrip("0")) > 7 or int(lengths[0].lstrip("0") or "0") > MAX_BODY_BYTES:
                return await reject(413, "body_too_large", "Request body exceeds 1048576 bytes.")
        expected = {"/api/v1/genomelab/analyze-dna": "application/json",
                    "/api/v1/genomelab/analyze-fasta": "application/octet-stream"}
        if scope["method"] == "POST" and scope["path"] in expected:
            types = headers.get(b"content-type", [])
            if len(types) != 1 or types[0].split(";", 1)[0].strip().lower() != expected[scope["path"]]:
                return await reject(415, "unsupported_media_type", "Unsupported Content-Type.")
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > MAX_BODY_BYTES:
                return await reject(413, "body_too_large", "Request body exceeds 1048576 bytes.")
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        async def replay():
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)


app = FastAPI(title="GenomeLab local development API", version=SCHEMA_VERSION,
              debug=False, responses={status: {"model": ErrorResponse} for status in
                                      (400, 403, 413, 415, 422, 500)})
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS,
                   allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
                   allow_credentials=False)
app.add_middleware(LocalRequestGuard)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    return error(422, "invalid_request", "Request does not match the documented schema.")


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return error(exc.status_code, "http_error", "Request could not be handled.")


@app.exception_handler(Exception)
async def internal_error(request: Request, exc: Exception):
    return error(500, "internal_error", "Analysis could not be completed.")


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok", "api_version": SCHEMA_VERSION}


@app.post("/api/v1/genomelab/analyze-dna", response_model=DNAResponse)
def dna(payload: DNAInput):
    try:
        return DNAResponse(result=analyze_sequence(payload.sequence))
    except ValueError:
        return error(422, "invalid_dna", "DNA must be nonempty A/C/G/T only, without whitespace.")


def _analyze_upload(data: bytes):
    with TemporaryDirectory(prefix="genomelab-") as directory:
        path = Path(directory) / "record.fa"
        path.write_bytes(data)
        return analyze_fasta(path)


@app.post("/api/v1/genomelab/analyze-fasta", response_model=FastaResponse)
async def fasta(data: bytes = Body(media_type="application/octet-stream")):
    try:
        return FastaResponse(result=await run_in_threadpool(_analyze_upload, data))
    except ValueError:
        return error(422, "invalid_fasta", "Expected one valid UTF-8 FASTA record with unambiguous DNA.")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, access_log=False, log_level="critical")
