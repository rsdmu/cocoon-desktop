"""Cocoon local Python adapters for Excel, PowerPoint, PDF/OCR, search and email."""

from importlib import import_module
from typing import Any, Callable


def on_use(module: str, name: str) -> Callable[..., Any]:
    """A tool of this package that is loaded when it is called: the libraries of every kind of file took half a second at each start."""
    return lambda *args, **options: getattr(import_module(f"{__name__}.{module}"), name)(*args, **options)
