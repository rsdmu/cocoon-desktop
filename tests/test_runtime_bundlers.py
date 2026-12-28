"""Cross-platform tests for Windows & Linux zero-dependency runtime bundlers and staging."""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import stat
import subprocess
import sys
import time

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
PACKAGING_DIR = REPO_ROOT / "packaging"
if str(PACKAGING_DIR) not in sys.path:
    sys.path.insert(0, str(PACKAGING_DIR))

import bundle_runtimes_linux as linux_bundler
import bundle_runtimes_windows as win_bundler
import engine_parts
import lean_python
import node_runtime
import stage_bundle
import what_ships


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def test_windows_patch_embeddable_pth_and_idempotency(tmp_path: pathlib.Path) -> None:
    py_env = tmp_path / "python_env"
    py_env.mkdir()
    pth = py_env / "python311._pth"
    pth.write_text("python311.zip\n.\n\n# Uncomment to run site.main()\n#import site\n", encoding="utf-8")

    assert win_bundler.patch_embeddable_pth(py_env) == pth
    lines = pth.read_text(encoding="utf-8").splitlines()
    assert lines == [
        "python311.zip",
        ".",
        "",
        "# Uncomment to run site.main()",
        r"..\python_runtime",
        r"Lib\site-packages",
        "import site",
    ]
    win_bundler.patch_embeddable_pth(py_env)
    assert pth.read_text(encoding="utf-8").splitlines() == lines


def test_windows_vc_redist_dll_collection_into_python_env_and_bin(tmp_path: pathlib.Path) -> None:
    vc_src = tmp_path / "vc_src"
    vc_src.mkdir()
    for name in ("VCRUNTIME140.DLL", "vcruntime140_1.dll", "MSVCP140.dll", "concrt140.dll", "VCOMP140.dll"):
        (vc_src / name).write_bytes(f"mock-{name.lower()}".encode("utf-8"))

    out_root = tmp_path / "windows-x64-selfcontained"
    info = win_bundler.bundle_vc_redist_dlls(out_root, vc_redist_dir=vc_src)
    assert set(info["dlls"]) == set(win_bundler.VC_REDIST_DLLS)
    for dll in win_bundler.VC_REDIST_DLLS:
        py_dll, bin_dll = out_root / "python_env" / dll, out_root / "bin" / dll
        assert py_dll.is_file() and bin_dll.is_file()
        assert py_dll.read_bytes() == bin_dll.read_bytes()

    incomplete = tmp_path / "vc_incomplete"
    incomplete.mkdir()
    (incomplete / "vcruntime140.dll").write_bytes(b"only-one")
    with pytest.raises(FileNotFoundError, match="msvcp140.dll"):
        win_bundler.bundle_vc_redist_dlls(tmp_path / "out_fail", vc_redist_dir=incomplete)


def test_windows_tesseract_and_sibling_dll_staging(tmp_path: pathlib.Path) -> None:
    tess_src = tmp_path / "Tesseract-OCR"
    tess_src.mkdir()
    (tess_src / "tesseract.exe").write_bytes(b"MZ-tesseract")
    (tess_src / "leptonica-1.84.1.dll").write_bytes(b"MZ-leptonica")
    (tess_src / "LIBPNG16.DLL").write_bytes(b"MZ-libpng")
    (tess_src / "README.txt").write_text("ignore non-dll", encoding="utf-8")

    out_root = tmp_path / "win_out"
    info = win_bundler.bundle_windows_tesseract(out_root, tesseract_dir=tess_src)
    assert info["dllCount"] == 2
    assert (out_root / "bin" / "tesseract.exe").read_bytes() == b"MZ-tesseract"
    assert (out_root / "bin" / "leptonica-1.84.1.dll").read_bytes() == b"MZ-leptonica"
    assert (out_root / "bin" / "LIBPNG16.DLL").read_bytes() == b"MZ-libpng"
    assert not (out_root / "bin" / "README.txt").exists()


def test_windows_manifest_sha256_and_verify_failure(tmp_path: pathlib.Path) -> None:
    out_root = tmp_path / "win_manifest_out"
    (out_root / "bin").mkdir(parents=True)
    (out_root / "python_env").mkdir(parents=True)
    py_bytes, dll_bytes = b"MZ-python-embed-3.11.9", b"MZ-vcruntime140"
    (out_root / "python_env" / "python.exe").write_bytes(py_bytes)
    (out_root / "bin" / "vcruntime140.dll").write_bytes(dll_bytes)

    manifest = win_bundler.write_runtime_manifest(out_root, arch="x64")
    loaded = json.loads((out_root / "runtime-bundle-manifest.json").read_text(encoding="utf-8"))
    assert loaded == manifest and loaded["platform"] == "windows-x64"
    assert loaded["requiredPythonPackages"] == lean_python.requirements()
    by_path = {entry["path"]: entry["sha256"] for entry in loaded["files"]}
    assert by_path["python_env/python.exe"] == _sha256_bytes(py_bytes)
    assert by_path["bin/vcruntime140.dll"] == _sha256_bytes(dll_bytes)

    with pytest.raises(ValueError, match="SHA-256 mismatch"):
        win_bundler.verify_sha256(out_root / "python_env" / "python.exe", "0" * 64)


def test_windows_dry_run_cli(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "should-not-be-created"
    cmd = [sys.executable, str(PACKAGING_DIR / "bundle_runtimes_windows.py"), "--arch", "arm64", "--out", str(target), "--dry-run"]
    res = subprocess.run(cmd, check=True, capture_output=True, text=True)
    plan = json.loads(res.stdout)
    assert plan["dryRun"] is True and plan["platform"] == "windows-arm64"
    assert plan["pythonEmbedAsset"]["filename"] == "python-3.11.9-embed-arm64.zip"
    assert len(plan["pythonEmbedAsset"]["sha256"]) == 64
    assert plan["requiredPythonPackages"] == lean_python.requirements()
    assert not target.exists()


def test_linux_core_system_lib_exclusion_filter() -> None:
    excluded = (
        "libc.so.6", "libc.so", "libm.so.6", "libpthread.so.0", "libdl.so.2",
        "librt.so.1", "ld-linux-x86-64.so.2", "ld-linux-aarch64.so.1",
        "linux-vdso.so.1", "libresolv.so.2", "/lib64/ld-linux-x86-64.so.2",
    )
    for lib in excluded:
        assert linux_bundler.is_excluded_system_lib(lib), f"Expected system lib excluded: {lib}"

    kept = (
        "libtesseract.so.5", "libleptonica.so.6", "libcrypto.so.3",
        "libcurl.so.4", "libmpfr.so.6", "libpng16.so.16", "libstdc++.so.6",
    )
    for lib in kept:
        assert not linux_bundler.is_excluded_system_lib(lib), f"Unexpectedly excluded app lib: {lib}"


def test_linux_parse_ldd_output_and_wrapper_fallback(tmp_path: pathlib.Path) -> None:
    sys_libs = tmp_path / "sys_libs"
    sys_libs.mkdir()
    lib_tess, lib_lept, lib_png = sys_libs / "libtesseract.so.5", sys_libs / "libleptonica.so.6", sys_libs / "libpng16.so.16"
    for p in (lib_tess, lib_lept, lib_png):
        p.write_bytes(f"ELF-{p.name}".encode("utf-8"))

    sample_ldd = (
        f"\tlinux-vdso.so.1 (0x00007ffe12340000)\n"
        f"\tlibtesseract.so.5 => {lib_tess} (0x00007f0000100000)\n"
        f"\tlibm.so.6 => /lib/x86_64-linux-gnu/libm.so.6 (0x00007f0000200000)\n"
        f"\tlibc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x00007f0000300000)\n"
        f"\tlibpthread.so.0 => /lib/x86_64-linux-gnu/libpthread.so.0 (0x00007f0000350000)\n"
        f"\tlibdl.so.2 => /lib/x86_64-linux-gnu/libdl.so.2 (0x00007f0000360000)\n"
        f"\tlibrt.so.1 => /lib/x86_64-linux-gnu/librt.so.1 (0x00007f0000370000)\n"
        f"\tlibresolv.so.2 => /lib/x86_64-linux-gnu/libresolv.so.2 (0x00007f0000380000)\n"
        f"\tlibmissing.so.1 => not found\n"
        f"\t/lib64/ld-linux-x86-64.so.2 (0x00007f0000400000)\n"
    )
    assert linux_bundler.parse_ldd_output(sample_ldd) == [("libtesseract.so.5", lib_tess)]

    fake_tess = tmp_path / "host_tesseract"
    fake_tess.write_text("#!/bin/sh\nprintf '%s|%s\\n' \"$LD_LIBRARY_PATH\" \"$*\"\n", encoding="utf-8")
    fake_tess.chmod(0o755)
    ldd_graph = {
        fake_tess.resolve(): sample_ldd,
        lib_tess.resolve(): f"\tlibleptonica.so.6 => {lib_lept} (0x1)\n\tlibc.so.6 => /lib/libc.so.6 (0x2)\n",
        lib_lept.resolve(): f"\tlibpng16.so.16 => {lib_png} (0x3)\n\tlibm.so.6 => /lib/libm.so.6 (0x4)\n",
        lib_png.resolve(): "\tlibc.so.6 => /lib/libc.so.6 (0x5)\n",
    }

    out_root = tmp_path / "linux-x64-selfcontained"
    info = linux_bundler.bundle_relocatable_tesseract(
        out_root,
        tesseract_bin=fake_tess,
        ldd_runner=lambda path: ldd_graph[path.resolve()],
        patchelf_bin="",
    )
    assert info["relocationMode"] == "wrapper"
    assert info["bundledSharedLibs"] == ["libleptonica.so.6", "libpng16.so.16", "libtesseract.so.5"]
    wrapper, payload = out_root / "bin" / "tesseract", out_root / "bin" / "tesseract.bin"
    assert wrapper.is_file() and payload.is_file()
    assert wrapper.read_bytes().startswith(b"#!/bin/sh\n")

    if os.name != "nt":
        assert bool(wrapper.stat().st_mode & stat.S_IXUSR)
        run = subprocess.run(["env", "-i", "PATH=/usr/bin:/bin", str(wrapper), "--version"], check=True, capture_output=True, text=True)
        ld_path, forwarded_args = run.stdout.strip().split("|", 1)
        assert pathlib.Path(ld_path).resolve() == (out_root / "lib").resolve()
        assert forwarded_args == "--version"

        # Also verify patchelf mode invokes --set-rpath $ORIGIN on libs and $ORIGIN/../lib on tesseract
        patchelf_log = tmp_path / "patchelf.log"
        fake_patchelf = tmp_path / "fake_patchelf"
        fake_patchelf.write_text(f'#!/bin/sh\nprintf "%s\\n" "$*" >> "{patchelf_log}"\n', encoding="utf-8")
        fake_patchelf.chmod(0o755)
        pe_out = tmp_path / "linux-patchelf-out"
        pe_info = linux_bundler.bundle_relocatable_tesseract(
            pe_out, tesseract_bin=fake_tess, ldd_runner=lambda path: ldd_graph[path.resolve()], patchelf_bin=str(fake_patchelf),
        )
        assert pe_info["relocationMode"] == "patchelf"
        assert not (pe_out / "bin" / "tesseract.bin").exists()
        log_lines = patchelf_log.read_text(encoding="utf-8").splitlines()
        assert any("--set-rpath $ORIGIN/../lib" in ln and ln.endswith("/bin/tesseract") for ln in log_lines)
        assert sum(1 for ln in log_lines if "--set-rpath $ORIGIN " in ln) == 3


def test_linux_manifest_and_dry_run_cli(tmp_path: pathlib.Path) -> None:
    out_root = tmp_path / "linux_manifest_out"
    (out_root / "bin").mkdir(parents=True)
    (out_root / "lib").mkdir(parents=True)
    (out_root / "python_env" / "bin").mkdir(parents=True)
    tess_bytes, so_bytes, py_bytes = b"#!/bin/sh\nexec tesseract.bin\n", b"ELF-libtesseract", b"ELF-python3"
    (out_root / "bin" / "tesseract").write_bytes(tess_bytes)
    (out_root / "lib" / "libtesseract.so.5").write_bytes(so_bytes)
    (out_root / "python_env" / "bin" / "python3").write_bytes(py_bytes)

    manifest = linux_bundler.write_runtime_manifest(out_root, arch="arm64")
    assert manifest["platform"] == "linux-arm64"
    assert manifest["targetTriple"] == "aarch64-unknown-linux-gnu"
    assert manifest["requiredPythonPackages"] == lean_python.requirements()
    by_path = {entry["path"]: entry["sha256"] for entry in manifest["files"]}
    assert by_path["bin/tesseract"] == _sha256_bytes(tess_bytes)
    assert by_path["lib/libtesseract.so.5"] == _sha256_bytes(so_bytes)
    assert by_path["python_env/bin/python3"] == _sha256_bytes(py_bytes)

    dry_target = tmp_path / "linux-dry-run-dir"
    cmd = [sys.executable, str(PACKAGING_DIR / "bundle_runtimes_linux.py"), "--arch", "arm64", "--out", str(dry_target), "--dry-run"]
    res = subprocess.run(cmd, check=True, capture_output=True, text=True)
    plan = json.loads(res.stdout)
    assert plan["dryRun"] is True and plan["platform"] == "linux-arm64"
    assert plan["targetTriple"] == "aarch64-unknown-linux-gnu"
    assert not dry_target.exists()


def test_stage_bundle_windows_and_linux_selfcontained(tmp_path: pathlib.Path) -> None:
    data_root = tmp_path / "data"

    win_sc = data_root / "runtime" / "windows-x64-selfcontained"
    (win_sc / "python_env").mkdir(parents=True)
    (win_sc / "bin").mkdir(parents=True)
    (win_sc / "python_env" / "python.exe").write_bytes(b"MZ-python")
    (win_sc / "python_env" / "vcruntime140.dll").write_bytes(b"MZ-vcruntime")
    (win_sc / "bin" / "tesseract.exe").write_bytes(b"MZ-tesseract")
    (win_sc / "bin" / "leptonica-1.84.1.dll").write_bytes(b"MZ-leptonica")
    (win_sc / "bin" / "vcruntime140.dll").write_bytes(b"MZ-vcruntime")

    win_out = tmp_path / "staged-win-x64"
    win_meta = stage_bundle.stage_bundle(
        repo_root=REPO_ROOT, data_root=data_root, platform="windows-x64", tier="small",
        out_dir=win_out, skip_model_if_missing=True, skip_runtime_if_missing=True,
    )
    assert win_meta["selfContainedPython"] is True and win_meta["selfContainedTesseract"] is True
    assert (win_out / "python_env" / "python.exe").is_file()
    assert (win_out / "bin" / "tesseract.exe").is_file()
    assert (win_out / "bin" / "leptonica-1.84.1.dll").is_file()
    assert (win_out / "bin" / "vcruntime140.dll").is_file()
    assert (win_out / "app" / "package.json").is_file()
    assert (win_out / "app" / "dist" / "main" / "preload.cjs").is_file()
    assert (win_out / "app" / "node_modules" / "fflate" / "package.json").is_file()
    assert (win_out / "word" / "manifest.xml").is_file()
    assert (win_out / "plugins").is_dir() == (REPO_ROOT / "plugins").is_dir()
    win_manifest = json.loads((win_out / "bundle-manifest.json").read_text(encoding="utf-8"))
    assert win_manifest["selfContainedPython"] is True and win_manifest["selfContainedTesseract"] is True

    lin_sc = data_root / "runtime" / "linux-x64-selfcontained"
    (lin_sc / "python_env" / "bin").mkdir(parents=True)
    (lin_sc / "bin").mkdir(parents=True)
    (lin_sc / "lib").mkdir(parents=True)
    (lin_sc / "python_env" / "bin" / "python3").write_bytes(b"ELF-python3")
    (lin_sc / "bin" / "tesseract").write_text("#!/bin/sh\nexec tesseract.bin\n", encoding="utf-8")
    (lin_sc / "bin" / "tesseract.bin").write_bytes(b"ELF-tesseract")
    (lin_sc / "lib" / "libtesseract.so.5").write_bytes(b"ELF-libtesseract")

    lin_out = tmp_path / "staged-linux-x64"
    lin_meta = stage_bundle.stage_bundle(
        repo_root=REPO_ROOT, data_root=data_root, platform="linux-x64", tier="small",
        out_dir=lin_out, skip_model_if_missing=True, skip_runtime_if_missing=True,
    )
    assert lin_meta["selfContainedPython"] is True and lin_meta["selfContainedTesseract"] is True
    assert (lin_out / "python_env" / "bin" / "python3").is_file()
    assert (lin_out / "bin" / "tesseract").is_file()
    assert (lin_out / "bin" / "tesseract.bin").is_file()
    assert (lin_out / "lib" / "libtesseract.so.5").is_file()
    lin_manifest = json.loads((lin_out / "bundle-manifest.json").read_text(encoding="utf-8"))
    assert lin_manifest["selfContainedPython"] is True and lin_manifest["selfContainedTesseract"] is True

    # Verify remaining architectures (windows-arm64 & macos-x64) also auto-stage cleanly
    for plat, is_win in (("windows-arm64", True), ("macos-x64", False)):
        sc = data_root / "runtime" / f"{plat}-selfcontained"
        (sc / "bin").mkdir(parents=True)
        if is_win:
            (sc / "python_env").mkdir(parents=True)
            (sc / "python_env" / "python.exe").write_bytes(b"MZ-py")
            (sc / "bin" / "tesseract.exe").write_bytes(b"MZ-tess")
        else:
            (sc / "python_env" / "bin").mkdir(parents=True)
            (sc / "lib").mkdir(parents=True)
            (sc / "python_env" / "bin" / "python3").write_bytes(b"MACH-py")
            (sc / "bin" / "tesseract").write_bytes(b"MACH-tess")
            (sc / "lib" / "libtesseract.5.dylib").write_bytes(b"MACH-dylib")
        meta = stage_bundle.stage_bundle(
            repo_root=REPO_ROOT, data_root=data_root, platform=plat, tier="small",
            out_dir=tmp_path / f"staged-{plat}", skip_model_if_missing=True, skip_runtime_if_missing=True,
        )
        assert meta["selfContainedPython"] is True and meta["selfContainedTesseract"] is True

    empty_out = tmp_path / "staged-linux-arm64"
    empty_meta = stage_bundle.stage_bundle(
        repo_root=REPO_ROOT, data_root=data_root, platform="linux-arm64", tier="small",
        out_dir=empty_out, skip_model_if_missing=True, skip_runtime_if_missing=True,
    )
    assert empty_meta["selfContainedPython"] is False and empty_meta["selfContainedTesseract"] is False


HOME = pathlib.Path("/Users/ann")


@pytest.fixture
def ann(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ann builds, on a computer of their own."""
    for name in ("HOME", "USERPROFILE"):
        monkeypatch.setenv(name, str(HOME))


def _fake_python(root: pathlib.Path) -> pathlib.Path:
    home = pathlib.Path.home()
    files = {
        "bin/python3.11": "python", "bin/pip3": "#!/somewhere/python3", "bin/pypdfium2": f"#!{home}/build/python3",
        "lib/python3.11/json/tool.py": "", "lib/python3.11/ensurepip/_bundled/pip.whl": "", "lib/python3.11/config-3.11-darwin/Makefile": str(home),
        "lib/python3.11/_sysconfigdata__linux.py": f"x = {{'prefix': '{home}/.local/share/uv/python/cpython-3.11.9-linux/lib'}}",
        "lib/python3.11/site-packages/pip/_vendor/certifi/cacert.pem": "", "lib/python3.11/site-packages/setuptools/x.py": "",
        "lib/python3.11/site-packages/pip-24.dist-info/METADATA": "", "lib/python3.11/site-packages/pypdfium2/__init__.py": "",
        "lib/python3.11/site-packages/pptx/pipeline.py": "", "lib/python3.11/site-packages/threading_tools.py": "",
        "lib/python3.11/lib-dynload/_dbm.cpython-311-x86_64-linux-gnu.so": "", "lib/python3.11/lib-dynload/_testcapi.cpython-311-x86_64-linux-gnu.so": "",
        # Last: on a disk that ignores capitals this is the folder above.
        "Lib/site-packages/bin/pypdfium2": f"#!{home}/build/python3",
    }
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text, encoding="utf-8")
    return root


@pytest.mark.usefixtures("ann")
def test_bundled_python_keeps_no_installer_and_no_folder_of_the_builder(tmp_path: pathlib.Path) -> None:
    root = _fake_python(tmp_path)
    lean_python.make_lean(root)
    assert sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()) == [
        "bin/python3.11", "lib/python3.11/_sysconfigdata__linux.py", "lib/python3.11/json/tool.py",
        "lib/python3.11/site-packages/pptx/pipeline.py", "lib/python3.11/site-packages/pypdfium2/__init__.py", "lib/python3.11/site-packages/threading_tools.py",
    ]
    assert (root / "lib/python3.11/_sysconfigdata__linux.py").read_text(encoding="utf-8") == "x = {'prefix': '/install/lib'}"


@pytest.mark.parametrize(("name", "text"), [("fitz/__init__.py", ""), ("pymupdf/__init__.py", ""), ("notes.txt", str(HOME))])
@pytest.mark.usefixtures("ann")
def test_bundled_python_is_refused_with_what_must_not_ship(tmp_path: pathlib.Path, name: str, text: str) -> None:
    root = _fake_python(tmp_path)
    bad = root / "lib/python3.11/site-packages" / name
    bad.parent.mkdir(parents=True, exist_ok=True)
    bad.write_text(text, encoding="utf-8")
    with pytest.raises(RuntimeError, match=name.split("/")[0]):
        lean_python.make_lean(root)


def test_the_packages_are_those_of_the_list_with_their_sums(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[list[str]] = []
    done = subprocess.CompletedProcess([], 0, "", "")
    monkeypatch.setattr(lean_python.shutil, "which", lambda name: f"/tools/{name}")
    monkeypatch.setattr(lean_python.subprocess, "run", lambda command, **_: asked.append(command) or done)
    lean_python.install_packages(["--target", "here"], tmp_path)
    assert asked[0][:5] == ["/tools/uv", "pip", "install", "--target", "here"]
    assert {"--no-deps", "--require-hashes", "--no-index", str(tmp_path), str(PACKAGING_DIR / "requirements.txt")} <= set(asked[0])
    done.returncode, done.stderr = 1, "hash mismatch"
    with pytest.raises(RuntimeError, match="hash mismatch"):
        lean_python.install_packages([])
    monkeypatch.setattr(lean_python.shutil, "which", lambda name: None)
    with pytest.raises(FileNotFoundError, match="uv"):
        lean_python.install_packages([])


def test_a_bundled_python_is_tried_with_what_ships_and_nothing_else() -> None:
    imported = lean_python.CHECK.split(";")[0].removeprefix("import ").split(", ")
    brought = {"docx": "python-docx", "pptx": "python-pptx", "PIL": "pillow", "excel_mcp": "excel-mcp-server"}
    listed = {line.partition("==")[0] for line in lean_python.requirements()}
    assert {brought.get(name.split(".")[0], name.split(".")[0]) for name in imported} - {"sys"} <= listed


INVENTORY = json.loads((REPO_ROOT / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
PACKAGES = {item["name"]: item["version"] for item in INVENTORY["pythonPackages"]}


def _runtime(root: pathlib.Path, files: dict[str, str]) -> pathlib.Path:
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text, encoding="utf-8")
    return root


def _whole_runtime(root: pathlib.Path, windows: bool = False) -> pathlib.Path:
    """What a bundler makes, with a stand-in for each file."""
    exe, site = (".exe", "python_env/Lib/site-packages") if windows else ("", "python_env/lib/python3.11/site-packages")
    python = "python_env/python.exe" if windows else "python_env/bin/python3"
    files = {
        python: "", f"bin/tesseract{exe}": "", "runtime-bundle-manifest.json": json.dumps({"pythonVersion": "3.11.77", "verification": {"tesseractVersion": "tesseract v5.9.9"}}),
        **{f"{site}/{name}-{version}.dist-info/METADATA": f"Name: {name}\nVersion: {version}\n" for name, version in PACKAGES.items()},
        **({f"{site}/pypdfium2_raw/pdfium.dll": "pdfium", "python_env/libcrypto-3.dll": "", "python_env/python3.dll": "", "python_env/VCRUNTIME140.dll": ""}
           if windows else {f"{site}/PIL/.dylibs/libz.1.3.1.zlib-ng.dylib": "", f"{site}/pillow.libs/libzstd-40ad5e7e.so.1.5.7": "", f"{site}/lxml/etree.cpython-311-darwin.so": "", "lib/libpng16.16.dylib": "png"}),
        f"{site}/README.txt": "",
    }
    # Each package names its files: here the first names those of all.
    for record in [file.replace("METADATA", "RECORD") for file in files if file.endswith("METADATA")]:
        files[record] = f"{record.removeprefix(site + '/')},,\n"
    files[record] += "".join(f"{file.removeprefix(site + '/')},sha256=x,1\n" for file in files if file.startswith(site))
    return _runtime(root, files)


@pytest.mark.parametrize("windows", [False, True])
def test_what_ships_is_known_by_name(tmp_path: pathlib.Path, windows: bool) -> None:
    root = _whole_runtime(tmp_path, windows)
    found = what_ships.look(root, INVENTORY, REPO_ROOT)
    assert found.faults == [] and found.packages == {what_ships.canonical(name): version for name, version in PACKAGES.items()}
    owners = {"pypdfium2", "OpenSSL", "CPython", "Microsoft Visual C++ runtime"} if windows else {"pillow", "libpng"}
    assert set(found.libraries) == owners
    platform = "windows-x64" if windows else "macos-arm64"
    engine = "bin/llama-server.exe" if windows else "bin/llama-server"
    assert what_ships.missing(root, platform, INVENTORY, found) == [engine]


@pytest.mark.parametrize(("name", "text", "said"), [
    ("bin/goose", "", "bin/goose must not ship"),
    ("python_env/lib/python3.11/site-packages/pymupdf/__init__.py", "", "site-packages/pymupdf must not ship"),
    ("python_env/lib/python3.11/site-packages/pypdf-6.0.dist-info/METADATA", "Name: pypdf\nVersion: 6.0", "pypdf 6.0 is not in pythonPackages"),
    ("python_env/lib/python3.11/site-packages/pip/_vendor/certifi/cacert.pem", "", "site-packages/pip must not ship"),
    ("python_env/lib/python3.11/lib-dynload/_dbm.cpython-311-x86_64-linux-gnu.so", "", "_dbm.cpython-311-x86_64-linux-gnu.so must not ship"),
    ("python_env/lib/python3.11/site-packages/lxml-9.0.dist-info/METADATA", "Name: lxml\nVersion: 9.0", "lxml 9.0 is not in pythonPackages"),
    ("python_env/lib/libdb-5.3.so", "", "libdb-5.3.so: library that"),
    # libz of pillow does not cover it, nor does the libpng16 of Tesseract cover one inside a package.
    ("python_env/lib/python3.11/site-packages/PIL/.dylibs/libzip.5.dylib", "", "libzip.5.dylib: library that"),
    ("python_env/lib/python3.11/site-packages/lxml/libarchive.so.13", "", "libarchive.so.13: library that"),
    ("lib/libgnutls.so.30", "", "lib/libgnutls.so.30: library that"),
    ("bin/ffmpeg", "", "bin/ffmpeg: program that"),
    ("python_env/Lib/site-packages/excel/tool.exe", "", "tool.exe: program that"),
    ("app/node_modules/left-pad/package.json", '{"name": "left-pad", "version": "1.0.0"}', "left-pad 1.0.0 is not among"),
    ("app/node_modules/@cocoon/gateway/node_modules/fflate/package.json", '{"name": "fflate", "version": "0.0.1"}', "fflate 0.0.1 is not among"),
    ("app/node_modules/fflate/fast.node", "", "fast.node: library that"),
    ("plugins/fast.cpython-311-darwin.so", "", "fast.cpython-311-darwin.so: library that"),
    ("plugins/helper", "\x7fELF", "plugins/helper: program that"),
    ("plugins/helper", "MZ", "plugins/helper: program that"),
    ("plugins/helper", "#!/bin/sh", "plugins/helper: program that"),
    ("plugins/tesseract", "\x7fELF", "plugins/tesseract: program that"),
    ("python_env/lib/python3.11/site-packages/extra/__init__.py", "", "extra/__init__.py: in no package"),
    ("python_env/lib/python3.11/site-packages/docx/extra.py", "", "docx/extra.py: in no package"),
    ("python_env/lib/python3.11/site-packages/extra-1.dist-info/RECORD", "extra-1.dist-info/RECORD,,", "RECORD: in no package"),
    ("python_runtime/cocoon_policy/__pycache__/audit.cpython-311.pyc", "", "cocoon_policy/__pycache__ must not ship"),
    ("python_runtime/cocoon_policy/audit.pyc", "", "audit.pyc must not ship"),
    ("app/dist/main/main.js", f"// {HOME / 'cocoon'}", "main.js holds the home folder"),
])
@pytest.mark.usefixtures("ann")
def test_what_nobody_named_stops_the_build(tmp_path: pathlib.Path, name: str, text: str, said: str) -> None:
    faults = what_ships.look(_runtime(_whole_runtime(tmp_path), {name: text}), INVENTORY, REPO_ROOT).faults
    assert faults and all(said.split(":")[0].split(" ")[0].split("/")[-1] in fault for fault in faults), faults
    assert any(said in fault for fault in faults), faults


@pytest.mark.usefixtures("ann")
def test_what_looks_like_a_program_and_is_none_ships(tmp_path: pathlib.Path) -> None:
    files = {"app/dist/main/serve.js": "#!/usr/bin/env node", "python_env/lib/python3.11/pdb.py": "#! /usr/bin/env python3", "models/model.gguf": f"GGUF {HOME}",
             "python_env/_socket.pyd": "MZ", "python_env/lib/python3.11/lib-dynload/math.cpython-311-darwin.so": "\x7fELF", "examples/en/letter.txt": "M"}
    assert what_ships.look(_runtime(_whole_runtime(tmp_path), files), INVENTORY, REPO_ROOT).faults == []


def test_a_build_machine_names_no_one(monkeypatch: pytest.MonkeyPatch) -> None:
    for home, named in (("/Users/ann", True), ("/Users/runner", False), ("/root", False)):
        for name in ("HOME", "USERPROFILE"):
            monkeypatch.setenv(name, home)
        assert what_ships.names_the_builder(f"at {home}/cocoon".encode()) is named


def _stage(data: pathlib.Path, out: pathlib.Path, platform: str, **more: bool) -> dict[str, object]:
    return stage_bundle.stage_bundle(repo_root=REPO_ROOT, data_root=data, platform=platform, tier="small", out_dir=out, skip_model_if_missing=True, **more)


def test_an_installer_carries_its_own_notices(tmp_path: pathlib.Path) -> None:
    for platform in ("macos-arm64", "windows-x64"):
        _whole_runtime(tmp_path / "runtime" / f"{platform}-selfcontained", platform.startswith("windows"))
        out = tmp_path / platform
        assert _stage(tmp_path, out, platform, skip_runtime_if_missing=True)["missing"] == ["bin/llama-server.exe" if platform.startswith("windows") else "bin/llama-server"]
        parts = {item["name"]: item for item in json.loads((out / "sbom.cdx.json").read_text(encoding="utf-8"))["components"]}
        notice = (out / "NOTICE").read_text(encoding="utf-8")
        assert parts["CPython"]["version"] == "3.11.77" and parts["tesseract-ocr/tesseract"]["version"] == "5.9.9"
        assert {name for name in parts if name.startswith("llama-b")} == {INVENTORY["llamaCppRuntime"]["platforms"][platform]["archive"]}
        assert not any(item["type"] == "machine-learning-model" for item in parts.values()), "no model is in it"
        assert "- Nanbeige/" in notice, "it is downloaded, and credited"
        assert (out / "plugins/calculator/server.mjs").is_file() and not (out / "plugins/calculator/test").exists()
        # Only what is there, and what is there with its sum.
        assert ("libpng" in parts) == ("- libpng —" in notice) == (platform == "macos-arm64")
        assert ("Microsoft Visual C++ runtime" in parts) == ("vcruntime140.dll" in notice) == (platform == "windows-x64")
        assert "giflib" not in parts and "ncurses" not in parts and "SQLite" in parts and "--- pillow ---" in notice
        name, file, text = ("libpng", "lib/libpng16.16.dylib", b"png") if platform == "macos-arm64" else ("pypdfium2", "python_env/Lib/site-packages/pypdfium2_raw/pdfium.dll", b"pdfium")
        assert {"name": f"cocoon:sha256 of {file}", "value": _sha256_bytes(text)} in parts[name]["properties"]
        assert list(json.loads((out / "MANIFESTS.json").read_text(encoding="utf-8"))["llamaCppRuntime"]["platforms"]) == [platform]


def test_an_installer_that_is_not_whole_or_not_clean_is_not_made(tmp_path: pathlib.Path) -> None:
    runtime = _whole_runtime(tmp_path / "runtime" / "macos-arm64-selfcontained")
    archive = tmp_path / "runtime" / "llama-b13171" / "archives" / INVENTORY["llamaCppRuntime"]["platforms"]["macos-arm64"]["archive"]
    assert not archive.exists()
    with pytest.raises(FileNotFoundError, match="llama"):
        _stage(tmp_path, tmp_path / "out", "macos-arm64")
    (runtime / "lib" / "libgmp.10.dylib").write_bytes(b"")
    with pytest.raises(RuntimeError, match="lib/libgmp.10.dylib"):
        _stage(tmp_path, tmp_path / "out", "macos-arm64", skip_runtime_if_missing=True)


def test_an_installer_without_its_engine_is_not_made(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _whole_runtime(tmp_path / "runtime" / "macos-arm64-selfcontained")
    monkeypatch.setattr(stage_bundle, "_stage_llama_runtime", lambda **_: {})
    monkeypatch.setattr(stage_bundle, "_stage_app", lambda *_, **__: [])
    with pytest.raises(RuntimeError, match="bin/llama-server is missing"):
        _stage(tmp_path, tmp_path / "out", "macos-arm64")


def test_what_is_inside_the_engine_is_credited_on_the_systems_that_have_it(tmp_path: pathlib.Path) -> None:
    for platform in ("linux-x64", "macos-arm64"):
        _stage(tmp_path, tmp_path / platform, platform, skip_runtime_if_missing=True)
        notice = (tmp_path / platform / "NOTICE").read_text(encoding="utf-8")
        parts = [item["name"] for item in json.loads((tmp_path / platform / "sbom.cdx.json").read_text(encoding="utf-8"))["components"]]
        assert ("- BoringSSL " in notice) == ("BoringSSL" in parts) == (platform == "macos-arm64")
        assert "cpp-httplib" in parts and "Copyright (c) 2017 yhirose" in notice


def test_a_licence_text_stands_once_with_everyone_it_names() -> None:
    mit = "Permission is hereby granted, free of charge,\nprovided that the above\ncopyright notice stays."
    one, two = (engine_parts._split(f"{title}\n\nCopyright (c) {who}\n\n{mit}") for title, who in (("MIT License", "2020 Ann"), ("The MIT License (MIT)", "2021 Bob")))
    assert (one[0], two[0]) == (["Copyright (c) 2020 Ann"], ["Copyright (c) 2021 Bob"])
    assert one[1].endswith(mit) and engine_parts._same(one[1]) == engine_parts._same(two[1]) != engine_parts._same("MIT")
    font = "This restriction holds without written permission of the\nCopyright Holder(s)."
    assert engine_parts._split(font) == ([], font), "a line of the terms is no one's name"
    apache = "Copyright 2022 Eve\n\n   Apache License\n   Version 2.0, January 2004\n\nterms\n\nEND OF TERMS AND CONDITIONS\n"
    assert engine_parts._split(apache) == (["Copyright 2022 Eve"], "")
    assert engine_parts._split(apache + "\n APPENDIX: How\n Copyright [yyyy] [name]\n limitations under the License.\n\nAnd more.")[1] == "And more."


def test_the_page_of_the_engine_is_what_it_loads_not_what_builds_it() -> None:
    lock = {
        "": {"devDependencies": {"svelte": "1", "vite": "1", "ours": "1"}}, "node_modules/ours": {"link": True, "resolved": ""},
        "node_modules/svelte": {"resolved": "s", "dependencies": {"clsx": "2"}, "peerDependencies": {"typescript": "5", "absent": "1"}},
        "node_modules/svelte/node_modules/clsx": {"resolved": "c2"}, "node_modules/clsx": {"resolved": "c1"}, "node_modules/vite": {"resolved": "v"}, "node_modules/typescript": {"resolved": "t"},
    }
    assert set(engine_parts._in_page(lock)) == {"node_modules/svelte", "node_modules/svelte/node_modules/clsx"}


def test_bundle_carries_only_runtime_packages() -> None:
    packages = {p.name: p for p in node_runtime.runtime_packages(node_runtime.read_lock(REPO_ROOT))}
    assert {"@cocoon/gateway", "fflate", "qrcode-generator", "jszip"} <= set(packages)
    assert packages["react"].in_renderer and packages["pdfjs-dist"].in_renderer
    assert not {"@cocoon/kit", "vitest", "jsdom", "vite", "typescript", "electron"} & set(packages)


def _fake_checkout(root: pathlib.Path) -> None:
    """A small app `a` that needs our package, which needs two versions of `zip`."""
    lock = {
        "packages/desktop": {"dependencies": {"@cocoon/gateway": "1", "react": "1", "zip": "1"}},
        "node_modules/@cocoon/gateway": {"resolved": "packages/gateway", "link": True},
        "packages/gateway": {"version": "1", "dependencies": {"zip": "2"}},
        "packages/gateway/node_modules/zip": {"version": "2", "license": "MIT"},
        "node_modules/zip": {"version": "1", "license": "MIT"},
        "node_modules/react": {"version": "1", "license": "MIT"},
        "node_modules/vitest": {"version": "1", "license": "MIT", "dev": True},
    }
    (root / "package-lock.json").write_text(json.dumps({"packages": lock}), encoding="utf-8")
    for folder, version in (("packages/gateway/node_modules/zip", "2"), ("node_modules/zip", "1"), ("node_modules/vitest", "1")):
        (root / folder).mkdir(parents=True)
        (root / folder / "index.js").write_text(version, encoding="utf-8")
        (root / folder / "test").mkdir()
    (root / "packages/gateway/package.json").write_text("{}", encoding="utf-8")


def test_staged_node_modules_keep_versions_apart(tmp_path: pathlib.Path) -> None:
    checkout, app = tmp_path / "checkout", tmp_path / "app"
    checkout.mkdir()
    _fake_checkout(checkout)
    with pytest.raises(FileNotFoundError, match="npm run build"):
        node_runtime.stage_node_modules(checkout, app)

    dist = checkout / "packages" / "gateway" / "dist"
    dist.mkdir()
    for name in ("index.js", "index.d.ts", "index.js.map", ".tsbuildinfo"):
        (dist / name).write_text("", encoding="utf-8")
    assert sorted(node_runtime.stage_node_modules(checkout, app)) == ["@cocoon/gateway", "zip", "zip"]
    modules = app / "node_modules"
    assert (modules / "zip" / "index.js").read_text(encoding="utf-8") == "1"
    assert (modules / "@cocoon/gateway/node_modules/zip/index.js").read_text(encoding="utf-8") == "2"
    assert [p.name for p in (modules / "@cocoon/gateway/dist").iterdir()] == ["index.js"]
    assert [p.name for p in (modules / "zip").iterdir()] == ["index.js"]
    assert not (modules / "react").exists() and not (modules / "vitest").exists()


def test_platform_build_scripts_stage_selfcontained_runtimes() -> None:
    ps1 = (PACKAGING_DIR / "build_windows.ps1").read_text(encoding="utf-8")
    assert '(Join-Path $StageDir "*") $ResDir' in ps1
    assert "vcruntime140.dll" in ps1
    assert "Copy-Item -Force $DllSrc (Join-Path $WinAppDir $dll)" in ps1

    sh = (PACKAGING_DIR / "build_linux.sh").read_text(encoding="utf-8")
    assert 'cp -RP "$STAGE_DIR/." "$RES_DIR/"' in sh
    mac = (PACKAGING_DIR / "build_macos.sh").read_text(encoding="utf-8")
    assert 'cp -RP "$STAGE_DIR/." "$RESOURCES/"' in mac
    assert 'LICENSES.chromium.html" "$RESOURCES/"' in mac
    nsis = (REPO_ROOT / "packages" / "desktop" / "electron-builder.nsis.yml").read_text(encoding="utf-8")
    assert '"${env.COCOON_STAGE_DIR}"' in nsis and '"!app/**"' in nsis
    assert "cocoon-launcher.sh" in sh
    assert "resources/lib:${ROOT_DIR}/resources/bin" in sh
    assert "appimagetool" in sh


def test_uninstalling_on_windows_keeps_the_data_unless_the_person_says_yes() -> None:
    desktop = REPO_ROOT / "packages" / "desktop"
    config = (desktop / "electron-builder.nsis.yml").read_text(encoding="utf-8")
    assert "deleteAppDataOnUninstall: false" in config and "buildResources: assets" in config
    included = re.search(r"^  include: (\S+)$", config, re.MULTILINE)
    assert included
    script = (desktop / "assets" / included[1]).read_text(encoding="utf-8")

    # The folder is the one Electron makes from the name of the package, and the one the window writes in.
    folder = json.loads((desktop / "package.json").read_text(encoding="utf-8"))["name"].replace("/", "\\")
    assert f'StrCpy $R7 "$APPDATA\\{folder}"' in script
    main = (desktop / "src" / "main" / "main.ts").read_text(encoding="utf-8")
    assert 'path.join(app.getPath("userData"), "cocoon-state")' in main and "setPath" not in main and "setName" not in main

    # The task of Windows speaks of the same folder and of the note that Cocoon takes away when it opens.
    later = (desktop / "assets" / "installer" / "later.ps1").read_text(encoding="utf-8")
    removal = (desktop / "src" / "main" / "services" / "removal.ts").read_text(encoding="utf-8")
    assert f"$folder = '%APPDATA%\\{folder}'" in later and 'const NOTE = "removed"' in removal
    assert '$note = "$folder\\cocoon-state\\removed"' in later and "AddDays(90)" in later and "KEPT_DAYS = 90" in removal

    data, note, models = "RMDir /r $R7", "Delete $R7\\cocoon-state\\removed", "RMDir /r $R7\\cocoon-state\\models"
    empty = "RMDir $APPDATA\\@cocoon"
    keep, later_on, now = [note, models], [note, "later.ps1", models], [note, data, empty, models]
    for mode in ("CurrentUser", "all"):
        # Nobody to answer, or « No »: it stays. « Yes » then « No »: in 90 days. « Yes » twice: now.
        assert _uninstall(script, mode=mode) == (keep, 1)
        assert _uninstall(script, mode=mode, answers=["IDNO"]) == (keep, 1)
        assert _uninstall(script, mode=mode, answers=["IDYES", "IDNO"]) == (later_on, 2)
        assert _uninstall(script, mode=mode, answers=["IDYES", "IDYES"]) == (now, 2)
        # Answered in Cocoon's window: no question is put twice.
        assert _uninstall(script, mode=mode, given="keep") == (keep, 0)
        assert _uninstall(script, mode=mode, given="days90") == (later_on, 0)
        assert _uninstall(script, mode=mode, given="delete") == (now, 0)
        assert _uninstall(script, mode=mode, given="something else") == (keep, 0)
        # Windows refuses the task: it is said, and all stays.
        assert _uninstall(script, mode=mode, given="days90", planned=False) == (later_on, 1)
        # An update, or no data: nothing is asked and nothing is touched.
        assert _uninstall(script, mode=mode, updated=True) == ([], 0)
        assert _uninstall(script, mode=mode, there=False) == ([], 0)


def _uninstall(
    script: str, *, mode: str, answers: list[str] | None = None, given: str = "", updated: bool = False, there: bool = True, planned: bool = True
) -> tuple[list[str], int]:
    """Follows the macro as NSIS would, for the few instructions it has; anything else fails. What was deleted, and how many boxes were shown."""
    lines = [line.strip() for line in script.splitlines()]
    lines = [line for line in lines if line and not line.startswith(";")]
    lines = lines[lines.index("!macro customUnInstall") + 1 : lines.index("!macroend")]
    values = {"$installMode": mode, "$LANGUAGE": "1033", "$APPDATA": "$APPDATA"}
    did: list[str] = []
    stack: list[str] = []
    blocks: list[list[bool]] = []  # Is it open, and was one of its branches taken already?
    shown, everybody, at = 0, mode == "all", 0
    said = list(answers or [])

    def value(text: str) -> str:
        text = text.strip('"')
        for name in sorted(values, key=len, reverse=True):
            text = text.replace(name, values[name])
        return text

    def true(test: str) -> bool:
        if test == "${isUpdated}":
            return updated
        if test.startswith("${FileExists}"):
            assert value(test.split(" ", 1)[1]) == "$APPDATA\\@cocoon\\desktop\\cocoon-state\\*.*"
            return there
        left, sign, right = re.fullmatch(r'(\S+) (==|!=) "?([^"]*)"?', test).groups()
        return (values[left] == right) == (sign == "==")

    while at < len(lines):
        word, _, rest = lines[at].partition(" ")
        at += 1
        if word in ("${if}", "${ifNot}"):
            # Inside a branch that was not taken, nothing is even looked at.
            open_ = all(before for before, _ in blocks) and true(rest) != (word == "${ifNot}")
            blocks.append([open_, open_ or not all(before for before, _ in blocks)])
        elif word == "${orIf}":
            open_ = blocks[-1][0] or (not blocks[-1][1] and true(rest))
            blocks[-1] = [open_, blocks[-1][1] or open_]
        elif word == "${elseIf}":
            open_ = not blocks[-1][1] and true(rest)
            blocks[-1] = [open_, blocks[-1][1] or open_]
        elif word == "${endIf}":
            blocks.pop()
        elif not all(open_ for open_, _ in blocks) or word.endswith(":") or word in ("ClearErrors", "InitPluginsDir", "File"):
            continue
        elif word == "SetShellVarContext":
            everybody = rest == "all"
        elif word == "Push":
            stack.append(values.get(rest, f"kept {rest}"))
        elif word == "Pop":
            values[rest] = stack.pop()
        elif word == "StrCpy":
            name, text = rest.split(" ", 1)
            values[name] = value(text)
        elif word == "${GetParameters}":
            values[rest] = f'"C:\\Uninstall Cocoon.exe" --content={given}' if given else ""
        elif word == "${GetOptions}":
            values[rest.rsplit(" ", 1)[1]] = given
        elif word == "nsExec::Exec":
            assert "-File \"$PLUGINSDIR\\later.ps1\"" in rest
            did.append("later.ps1")
            stack.append("0" if planned else "1")
        elif word == "MessageBox":
            shown += 1
            if "MB_YESNO" in rest:
                assert "MB_DEFBUTTON2" in rest and "/SD IDNO IDNO " in rest
                if (said.pop(0) if said else "IDNO") == "IDNO":
                    at = lines.index(rest.rsplit(" ", 1)[1] + ":") + 1
            else:
                assert rest.endswith("/SD IDOK")
        else:
            assert word in ("RMDir", "Delete"), word
            assert not everybody, "the data is that of the person, not of everybody"
            did.append(" ".join([word, *rest.replace('"', "").split()]))
    # The rest of the uninstaller finds everything as it was.
    assert not blocks and not stack and everybody == (mode == "all")
    assert values.get("$R5", "kept $R5") == "kept $R5" and values.get("$R6", "kept $R6") == "kept $R6"
    return did, shown


@pytest.mark.skipif(sys.platform != "win32" or not os.environ.get("CI"), reason="writes a task in Windows: only on a machine made for tests")
def test_what_stays_leaves_in_90_days_unless_cocoon_opens_again() -> None:
    folder = pathlib.Path(os.environ["APPDATA"], "@cocoon", "desktop")
    note = folder / "cocoon-state" / "removed"
    script = REPO_ROOT / "packages" / "desktop" / "assets" / "installer" / "later.ps1"

    def windows(command: str) -> str:
        done = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command], capture_output=True, text=True, timeout=120)
        return done.stdout.strip()

    for opened_again in (True, False):
        note.parent.mkdir(parents=True, exist_ok=True)
        (note.parent / "letter").write_text("words", encoding="utf-8")
        subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script)], check=True, timeout=120)
        assert abs(int(note.read_text(encoding="ascii")) - time.time() - 90 * 86400) < 7200
        start = windows("([DateTime](Get-ScheduledTask 'Cocoon content').Triggers[0].StartBoundary - (Get-Date)).TotalDays")
        assert 89 < float(start.replace(",", ".")) < 91
        if opened_again:
            note.unlink()
        windows("Start-ScheduledTask 'Cocoon content'")
        limit = time.time() + 60
        while time.time() < limit and windows("(Get-ScheduledTask 'Cocoon content' -ErrorAction SilentlyContinue).TaskName"):
            time.sleep(1)
        assert not windows("(Get-ScheduledTask 'Cocoon content' -ErrorAction SilentlyContinue).TaskName"), "the task leaves too"
        assert folder.exists() == opened_again
