"""The packages of a bundled Python, the same on every system, and what it leaves behind once they are in it.

`pip` contains certifi, under MPL-2.0, and nothing is installed on the person's computer.
Files that name a folder of the computer that built it go too: they would ship its user name.
"""

from __future__ import annotations

import pathlib
import re
import shutil
import subprocess

from what_ships import names_the_builder

# For macOS and Linux. Windows takes the last 3.11 that python.org publishes ready to embed.
PYTHON_VERSION = "3.11.15"
_HERE = pathlib.Path(__file__).resolve().parent
# Run in the finished Python: all that our adapters load, and the engine that calculates formulas.
CHECK = (
    "import sys, docx, excel_mcp.calc.engine, lxml.etree, olefile, openpyxl, PIL.Image, pptx, pypdfium2, xlsxwriter; "
    "print(sys.version.split()[0], pypdfium2.PYPDFIUM_INFO)"
)

_NAMES = (
    "__pycache__", "test", "tests", "idlelib", "tkinter", "turtle.py", "turtledemo",
    # What installs packages, and the copies of it that the standard library keeps.
    "pip", "pip-*.dist-info", "setuptools", "setuptools-*.dist-info", "pkg_resources",
    "_distutils_hack", "distutils-precedence.pth", "ensurepip",
    # Tcl and Tk, for windows that Cocoon never opens.
    "_tkinter*", "libtcl*", "libtk*", "tcl[0-9]*", "tk[0-9]*", "itcl[0-9]*", "thread[0-9]*",
    # What compiles extensions, or puts Python in another program. The macOS python has it all inside.
    "include", "pkgconfig", "config-3.*", "libpython3*.dylib", "fetch_macholib",
)
# Loaded from files of their own: Berkeley DB, which is under a copyleft licence on Linux, and what only tests Python itself.
_MODULES = ("_dbm*", "_test*", "_ctypes_test*", "_xx*")
_NEVER = ("pip", "setuptools", "certifi", "pymupdf", "fitz")


def requirements() -> list[str]:
    """Every package that ships, as `name==version`."""
    lines = (_HERE / "requirements.in").read_text(encoding="utf-8").splitlines()
    return [line for line in lines if line and not line.startswith("#")]


def install_packages(target: list[str], wheelhouse: pathlib.Path | None = None) -> None:
    """Installs them as they were checked: the versions and the sums of requirements.txt, and nothing they would bring along."""
    uv = shutil.which("uv")
    if not uv:
        raise FileNotFoundError("uv is needed to build the bundled Python: https://docs.astral.sh/uv/")
    if wheelhouse is not None and not wheelhouse.is_dir():
        raise FileNotFoundError(f"Wheelhouse directory does not exist: {wheelhouse}")
    offline = ["--no-index", "--find-links", str(wheelhouse)] if wheelhouse else []
    command = [uv, "pip", "install", *target, *offline, "--no-deps", "--require-hashes", "--only-binary", ":all:", "-r", str(_HERE / "requirements.txt")]
    done = subprocess.run(command, text=True, capture_output=True)
    if done.returncode:
        raise RuntimeError(f"The packages of the bundled Python were not installed:\n{done.stderr}")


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
    for folder in list(py_env.rglob("lib-dynload")):
        for name in _MODULES:
            for found in list(folder.glob(name)):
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
    left += [path for path in py_env.rglob("*") if path.is_file() and names_the_builder(path.read_bytes())]
    if left:
        raise RuntimeError("The bundled Python still holds " + ", ".join(sorted(str(path.relative_to(py_env)) for path in left)))
