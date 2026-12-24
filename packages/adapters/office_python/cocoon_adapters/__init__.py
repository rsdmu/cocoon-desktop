"""Cocoon local Python adapters for Excel, PowerPoint, PDF/OCR, search and email."""

from cocoon_adapters.docs_ocr import (
    MAX_OCR_PAGES_PER_BATCH,
    OcrExecutionError,
    extract_document,
    resolve_tessdata_dir,
    run_tesseract_ocr,
)
from cocoon_adapters.email_adapter import (
    build_rfc5322_bytes,
    email_draft,
    email_export_eml,
    email_prepare_reply,
    email_rewrite,
    email_summarize,
)
from cocoon_adapters.excel_adapter import (
    DECLARED_COMMON_FORMULAS,
    SUPPORTED_CHART_TYPES,
    UnsafeExcelFormulaError,
    excel_create_or_edit,
    excel_evaluate_formulas,
    excel_read,
)
from cocoon_adapters.local_search import (
    MAX_CHUNK_CHARS,
    PERMISSIVE_EMBEDDING_LICENSES,
    PERMISSIVE_EMBEDDING_MODELS,
    EmbeddingLicenseError,
    LocalSearchIndex,
    validate_embedding_model,
)
from cocoon_adapters.mcp_server import AdapterRuntime, CocoonMcpServer
from cocoon_adapters.pptx_adapter import (
    SUPPORTED_PPTX_CHARTS,
    pptx_create_or_edit,
    pptx_read,
)

__all__ = [
    "AdapterRuntime",
    "CocoonMcpServer",
    "DECLARED_COMMON_FORMULAS",
    "EmbeddingLicenseError",
    "LocalSearchIndex",
    "MAX_CHUNK_CHARS",
    "MAX_OCR_PAGES_PER_BATCH",
    "OcrExecutionError",
    "PERMISSIVE_EMBEDDING_LICENSES",
    "PERMISSIVE_EMBEDDING_MODELS",
    "SUPPORTED_CHART_TYPES",
    "SUPPORTED_PPTX_CHARTS",
    "UnsafeExcelFormulaError",
    "build_rfc5322_bytes",
    "email_draft",
    "email_export_eml",
    "email_prepare_reply",
    "email_rewrite",
    "email_summarize",
    "excel_create_or_edit",
    "excel_evaluate_formulas",
    "excel_read",
    "extract_document",
    "pptx_create_or_edit",
    "pptx_read",
    "resolve_tessdata_dir",
    "run_tesseract_ocr",
    "validate_embedding_model",
]
