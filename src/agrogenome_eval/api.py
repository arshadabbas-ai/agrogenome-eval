"""GenomeLab HTTP adapter; scientific behavior lives in sequence_analysis."""
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal

from fastapi import APIRouter, Body, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, StrictStr
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware

from .sequence_analysis import analyze_fasta, analyze_sequence
from .api_security import Settings, LocalRequestGuard, error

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


router = APIRouter()


async def invalid_request(request: Request, exc: RequestValidationError):
    return error(422, "invalid_request", "Request does not match the documented schema.")


async def http_error(request: Request, exc: HTTPException):
    return error(exc.status_code, "http_error", "Request could not be handled.")


async def internal_error(request: Request, exc: Exception):
    return error(500, "internal_error", "Analysis could not be completed.")


@router.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok", "api_version": SCHEMA_VERSION}


@router.post("/api/v1/genomelab/analyze-dna", response_model=DNAResponse)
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


@router.post("/api/v1/genomelab/analyze-fasta", response_model=FastaResponse)
async def fasta(data: bytes = Body(media_type="application/octet-stream")):
    try:
        return FastaResponse(result=await run_in_threadpool(_analyze_upload, data))
    except ValueError:
        return error(422, "invalid_fasta", "Expected one valid UTF-8 FASTA record with unambiguous DNA.")


def create_app(settings=None):
    settings = settings or Settings.from_env()
    application = FastAPI(title="GenomeLab API", version=SCHEMA_VERSION, debug=False,
                          docs_url="/docs" if settings.environment == "development" else None,
                          redoc_url=None,
                          openapi_url="/openapi.json" if settings.environment == "development" else None,
                          responses={status: {"model": ErrorResponse} for status in
                                     (400, 403, 408, 413, 415, 422, 429, 500, 503, 504)})
    application.include_router(router)
    application.add_exception_handler(RequestValidationError, invalid_request)
    application.add_exception_handler(HTTPException, http_error)
    application.add_exception_handler(Exception, internal_error)
    application.add_middleware(CORSMiddleware, allow_origins=list(settings.origins),
                               allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
                               allow_credentials=False)
    application.add_middleware(LocalRequestGuard, settings=settings)
    return application


app = create_app()


if __name__ == "__main__":
    from .serve import main
    main()
