"""What a bundled Python leaves behind once the packages of Cocoon are in it.

`pip` contains certifi, under MPL-2.0, and nothing is installed on the person's computer.
Files that name a folder of the computer that built it go too: they would ship its user name.
"""

from __future__ import annotations

import pathlib
import re
import shutil

_NAMES = (
    "__pycache__", "test", "tests", "idlelib", "tkinter", "turtle.py", "turtledemo",
    # What installs packages, and the copies of it that the standard library keeps.
    "pip", "pip-*.dist-info", "setuptools", "setuptools-*.dist-info", "pkg_resources",
    "_distutils_hack", "distutils-precedence.pth", "ensurepip",
    # Tcl and Tk, for windows that Cocoon never opens.
    "_tkinter*", "libtcl*", "libtk*", "tcl[0-9]*", "tk[0-9]*", "itcl[0-9]*", "thread[0-9]*",
    # What compiles extensions, or puts Python in another program. The macOS python has it all inside.
    "include", "pkgconfig", "config-3.*", "libpython3*.dylib",
)
_NEVER = ("pip", "setuptools", "certifi", "pymupdf", "fitz")


def _remove(path: pathlib.Path) -> None:
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def make_lean(py_env: pathlib.Path) -> None:
    """Removes what is named above, then refuses a Python that still holds what Cocoon must not ship."""
    for name in _NAMES:
        for found in list(py_env.rglob(name)):
            _remove(found)
    # The commands of the packages start with the path of the Python that installed them.
    for command in [*(py_env / "bin").glob("*"), *(py_env / "Lib" / "site-packages" / "bin").glob("*")]:
        if not re.fullmatch(r"python(3(\.\d+)?)?", command.name):
            _remove(command)
    home = str(pathlib.Path.home())
    for config in py_env.rglob("_sysconfigdata*.py"):
        text = config.read_text(encoding="utf-8")
        config.write_text(re.sub(re.escape(home) + r"[^\s'\"]*?/python/cpython-[^/\s'\"]+", "/install", text), encoding="utf-8")

    left = [path for path in py_env.rglob("*") if path.name.lower() in _NEVER]
    left += [path for path in py_env.rglob("*") if path.is_file() and home.encode() in path.read_bytes()]
    if left:
        raise RuntimeError("The bundled Python still holds " + ", ".join(sorted(str(path.relative_to(py_env)) for path in left)))
