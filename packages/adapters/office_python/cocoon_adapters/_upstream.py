"""Explicit upstream repo & asset path locators and safe adapter loader."""

from __future__ import annotations

import importlib
import os
import sys
import types
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class UpstreamPaths:
    cocoon_root: Path
    workspace_root: Path
    repos_dir: Path
    tessdata_dir: Path
    excel_mcp_src: Path
    google_workspace_mcp: Path
    ms_365_mcp: Path
    playwright_mcp: Path


def locate_upstream_paths() -> UpstreamPaths:
    """Resolve Cocoon root, upstream `repos/` directory, and bundled `tessdata`."""
    here = Path(__file__).resolve()
    bundled_py_root = here.parents[1]
    bundled_excel_pkg = bundled_py_root / "excel_mcp"
    bundled_tessdata = here.parents[2] / "tessdata" if len(here.parents) > 2 else Path("")

    cocoon_root = here.parents[4] if len(here.parents) > 4 else bundled_py_root
    workspace_root = cocoon_root.parent
    repos_dir = Path(os.environ.get("COCOON_REPOS_DIR", str(workspace_root / "repos")))
    default_tessdata = (
        bundled_tessdata
        if bundled_tessdata.is_dir()
        else cocoon_root / "packages" / "desktop" / "assets" / "tessdata"
    )
    tessdata_dir = Path(os.environ.get("COCOON_TESSDATA_DIR", str(default_tessdata)))
    excel_mcp_src = (
        bundled_py_root
        if bundled_excel_pkg.is_dir()
        else repos_dir / "excel-mcp-server-main" / "src"
    )
    return UpstreamPaths(
        cocoon_root=cocoon_root,
        workspace_root=workspace_root,
        repos_dir=repos_dir,
        tessdata_dir=tessdata_dir,
        excel_mcp_src=excel_mcp_src,
        google_workspace_mcp=repos_dir / "google_workspace_mcp-main",
        ms_365_mcp=repos_dir / "ms-365-mcp-server-main",
        playwright_mcp=repos_dir / "playwright-mcp-main",
    )


@dataclass(frozen=True)
class ExcelMcpHandle:
    available: bool
    version: str
    engine_cls: Any
    functions_registry: dict[str, Any]
    check_formula: Any
    blocked_functions: frozenset[str]
    unsafe_formula_error: type[Exception]
    invalid_formula_error: type[Exception]
    uncalculable_error: type[Exception]
    excel_error_cls: type[Any]


_EXCEL_MCP_CACHE: ExcelMcpHandle | None = None


def _import_excel_mcp_handle() -> ExcelMcpHandle:
    engine_mod = importlib.import_module("excel_mcp.calc.engine")
    registry_mod = importlib.import_module("excel_mcp.calc.registry")
    values_mod = importlib.import_module("excel_mcp.calc.values")
    formulas_mod = importlib.import_module("excel_mcp.formulas")
    errors_mod = importlib.import_module("excel_mcp.errors")
    version = getattr(sys.modules.get("excel_mcp"), "__version__", None)
    if not version:
        try:
            from importlib.metadata import version as dist_version

            version = dist_version("excel-mcp-server")
        except Exception:
            version = "2.5.3"
    return ExcelMcpHandle(
        available=True,
        version=str(version),
        engine_cls=engine_mod.Engine,
        functions_registry=registry_mod.FUNCTIONS,
        check_formula=formulas_mod.check_formula,
        blocked_functions=formulas_mod.BLOCKED_FUNCTIONS,
        unsafe_formula_error=errors_mod.UnsafeFormulaError,
        invalid_formula_error=errors_mod.InvalidFormulaError,
        uncalculable_error=values_mod.UncalculableError,
        excel_error_cls=values_mod.ExcelError,
    )


def load_excel_mcp() -> ExcelMcpHandle:
    """Safely load upstream `excel_mcp` (2.5.3+, MIT) from bundled source, repo checkout, or site-packages."""
    global _EXCEL_MCP_CACHE
    if _EXCEL_MCP_CACHE is not None:
        return _EXCEL_MCP_CACHE

    paths = locate_upstream_paths()
    src_dir = paths.excel_mcp_src
    pkg_dir = src_dir / "excel_mcp"

    if pkg_dir.is_dir():
        src_str = str(src_dir)
        if src_str not in sys.path:
            sys.path.insert(0, src_str)
        if "excel_mcp" not in sys.modules:
            # Upstream __init__.py calls importlib.metadata.version("excel-mcp-server"),
            # which fails when loaded directly from source without editable install.
            pkg = types.ModuleType("excel_mcp")
            pkg.__path__ = [str(pkg_dir)]  # type: ignore[attr-defined]
            pkg.__file__ = str(pkg_dir / "__init__.py")
            pkg.__version__ = "2.5.3"  # type: ignore[attr-defined]
            sys.modules["excel_mcp"] = pkg
        try:
            _EXCEL_MCP_CACHE = _import_excel_mcp_handle()
            return _EXCEL_MCP_CACHE
        except Exception:
            sys.modules.pop("excel_mcp", None)

    try:
        _EXCEL_MCP_CACHE = _import_excel_mcp_handle()
        return _EXCEL_MCP_CACHE
    except Exception:
        pass

    _EXCEL_MCP_CACHE = ExcelMcpHandle(
        available=False,
        version="fallback",
        engine_cls=None,
        functions_registry={},
        check_formula=None,
        blocked_functions=frozenset(
            {
                "WEBSERVICE",
                "FILTERXML",
                "DDE",
                "RTD",
                "CALL",
                "REGISTER",
                "IMPORTDATA",
                "IMPORTXML",
                "IMPORTHTML",
                "IMPORTRANGE",
                "STOCKHISTORY",
                "PY",
                "COPILOT",
            }
        ),
        unsafe_formula_error=ValueError,
        invalid_formula_error=ValueError,
        uncalculable_error=RuntimeError,
        excel_error_cls=object,
    )
    return _EXCEL_MCP_CACHE
