"""The calculation of formulas, by the package `excel-mcp-server` (MIT). It is loaded when a sheet asks for it."""

from __future__ import annotations

import functools
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ExcelMcpHandle:
    version: str
    engine_cls: Any
    functions_registry: dict[str, Any]
    check_formula: Any
    blocked_functions: frozenset[str]
    unsafe_formula_error: type[Exception]
    invalid_formula_error: type[Exception]
    uncalculable_error: type[Exception]
    excel_error_cls: type[Any]


@functools.cache
def load_excel_mcp() -> ExcelMcpHandle:
    import excel_mcp
    from excel_mcp import errors, formulas
    from excel_mcp.calc import engine, registry, values

    return ExcelMcpHandle(
        version=excel_mcp.__version__,
        engine_cls=engine.Engine,
        functions_registry=registry.FUNCTIONS,
        check_formula=formulas.check_formula,
        blocked_functions=formulas.BLOCKED_FUNCTIONS,
        unsafe_formula_error=errors.UnsafeFormulaError,
        invalid_formula_error=errors.InvalidFormulaError,
        uncalculable_error=values.UncalculableError,
        excel_error_cls=values.ExcelError,
    )
