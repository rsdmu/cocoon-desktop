#!/usr/bin/env python3
"""Cross-platform Cocoon installer & independent model/runtime updater.

Supports macOS (arm64/x64), Windows (x64/arm64), and Linux (x64/arm64):
  - Hardware probe (RAM, CPU cores, free disk, SSD check) + automatic tier/precision
    recommendation from manifests/models.v1.json.
  - Verified resumable downloads of model shards (including Qwen4 lazy PLE SSD shards)
    with streaming SHA-256 verification and atomic commit.
  - Verified installation of pinned llama.cpp b13171 runtime archives.
  - Independent model manifest updates, fine-tuned checkpoint registration, and atomic
    rollback without requiring a full app release.
"""

from __future__ import annotations

import argparse
import ctypes
import datetime as dt
import hashlib
import json
import os
import pathlib
import platform as py_platform
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import urllib.error
import urllib.request
import zipfile
from typing import Any

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_DATA_ROOT = REPO_ROOT.parent / "data"
SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")
PERMISSIVE_LICENSES = frozenset({"APACHE-2.0", "MIT", "ISC", "BSD-2-CLAUSE", "BSD-3-CLAUSE", "BSD"})
FORBIDDEN_TOKENS = ("GPL", "AGPL", "LGPL", "CC-BY-NC", "PROPRIETARY", "LOOKATMYQUANT")
ALL_PLATFORMS = ("macos-arm64", "macos-x64", "windows-x64", "windows-arm64", "linux-x64", "linux-arm64")


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def sha256_file(path: pathlib.Path, chunk_size: int = 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def atomic_write_json(target: pathlib.Path, payload: dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(f".{target.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, target)


def detect_platform() -> str:
    sys_name = sys.platform.lower()
    is_arm = py_platform.machine().lower() in ("arm64", "aarch64", "arm64e")
    if sys_name == "darwin":
        return "macos-arm64" if is_arm else "macos-x64"
    if sys_name in ("win32", "cygwin", "msys"):
        return "windows-arm64" if is_arm else "windows-x64"
    return "linux-arm64" if is_arm else "linux-x64"


def _detect_total_ram_bytes() -> int:
    if sys.platform == "darwin":
        try:
            return int(subprocess.check_output(["sysctl", "-n", "hw.memsize"], text=True, timeout=5).strip())
        except Exception:
            pass
    if sys.platform.startswith("linux"):
        meminfo = pathlib.Path("/proc/meminfo")
        if meminfo.is_file():
            for line in meminfo.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) * 1024
    if sys.platform == "win32":
        try:
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):  # type: ignore[attr-defined]
                return int(stat.ullTotalPhys)
        except Exception:
            pass
    try:
        pages, page_size = os.sysconf("SC_PHYS_PAGES"), os.sysconf("SC_PAGE_SIZE")
        if pages > 0 and page_size > 0:
            return int(pages) * int(page_size)
    except Exception:
        pass
    return 8 * (1024**3)


def _detect_ssd(target_dir: pathlib.Path, ssd_override: bool | None = None) -> tuple[bool | None, str]:
    if ssd_override is not None:
        return ssd_override, "cli_override"
    probe_path = target_dir if target_dir.exists() else (target_dir.parent if target_dir.parent.exists() else pathlib.Path.home())

    if sys.platform == "darwin":
        try:
            dev = subprocess.check_output(["df", "-P", str(probe_path)], text=True, timeout=5).splitlines()[-1].split()[0]
            info = subprocess.check_output(["diskutil", "info", dev], text=True, timeout=5)
            if re.search(r"Solid State:\s+Yes", info, re.IGNORECASE):
                return True, "diskutil"
            if re.search(r"Solid State:\s+No", info, re.IGNORECASE):
                return False, "diskutil"
            if re.search(r"Protocol:\s+(Apple Fabric|NVMe|PCI-Express|SATA.*SSD)", info, re.IGNORECASE):
                return True, "diskutil_protocol"
        except Exception:
            return None, "diskutil_unavailable"

    if sys.platform.startswith("linux"):
        try:
            dev = subprocess.check_output(["df", "-P", str(probe_path)], text=True, timeout=5).splitlines()[-1].split()[0]
            base = pathlib.Path(dev).name
            blk = re.sub(r"p?\d+$", "", base) if base.startswith("nvme") else re.sub(r"\d+$", "", base)
            rot = pathlib.Path("/sys/block") / blk / "queue" / "rotational"
            if rot.is_file():
                val = rot.read_text(encoding="utf-8").strip()
                if val in ("0", "1"):
                    return (val == "0"), "sysfs_rotational"
        except Exception:
            return None, "sysfs_unavailable"

    if sys.platform == "win32":
        try:
            cmd = ["powershell", "-NoProfile", "-Command", "(Get-PhysicalDisk | Select-Object -ExpandProperty MediaType) -join ','"]
            media = subprocess.check_output(cmd, text=True, timeout=8).upper()
            if "SSD" in media or "NVME" in media:
                return True, "powershell_get_physicaldisk"
            if "HDD" in media:
                return False, "powershell_get_physicaldisk"
        except Exception:
            return None, "powershell_unavailable"

    return None, "unknown"


def probe_hardware(
    target_dir: pathlib.Path,
    *,
    platform_override: str | None = None,
    ram_override_gb: float | None = None,
    ssd_override: bool | None = None,
) -> dict[str, Any]:
    total_ram_gb = round(ram_override_gb if ram_override_gb is not None else _detect_total_ram_bytes() / (1024**3), 1)
    disk_probe = target_dir if target_dir.exists() else pathlib.Path.home()
    free_bytes = shutil.disk_usage(disk_probe).free
    is_ssd, ssd_method = _detect_ssd(disk_probe, ssd_override=ssd_override)
    return {
        "platform": platform_override or detect_platform(),
        "os": sys.platform,
        "arch": py_platform.machine(),
        "totalRamGb": total_ram_gb,
        "cpuCores": os.cpu_count() or 1,
        "freeDiskBytes": free_bytes,
        "freeDiskGb": round(free_bytes / (1024**3), 2),
        "isSsd": is_ssd,
        "ssdDetectionMethod": ssd_method,
    }


def validate_model_manifest(catalog: dict[str, Any]) -> None:
    if not isinstance(catalog, dict) or not catalog.get("schemaVersion") or not catalog.get("manifestVersion"):
        raise ValueError("Model manifest must be a JSON object with schemaVersion and manifestVersion.")
    if "LOOKATMYQUANT" in json.dumps(catalog).upper():
        raise ValueError("Model manifest contains excluded LookAtMyQuant reference.")
    if not (catalog.get("compatibility") or {}).get("minLlamaCppBuild"):
        raise ValueError("Model manifest missing compatibility.minLlamaCppBuild.")

    tiers = catalog.get("tiers") or {}
    for tier_id in ("small", "medium", "large"):
        tier = tiers.get(tier_id)
        if not isinstance(tier, dict):
            raise ValueError(f"Model manifest missing required tier '{tier_id}'.")
        lic = str(tier.get("license", "")).upper()
        if lic not in PERMISSIVE_LICENSES or any(tok in lic for tok in FORBIDDEN_TOKENS):
            raise ValueError(f"Disallowed license '{lic}' on tier '{tier_id}'.")
        variants = tier.get("variants") or []
        if not variants:
            raise ValueError(f"Tier '{tier_id}' has no variants.")
        for var in variants:
            files = var.get("files") or []
            if not files:
                raise ValueError(f"Variant '{tier_id}/{var.get('id')}' has no files.")
            for f_entry in files:
                sha = str(f_entry.get("sha256", ""))
                if not SHA256_RE.fullmatch(sha):
                    raise ValueError(f"Invalid SHA-256 on {tier_id}/{var.get('id')}/{f_entry.get('filename')}: {sha}")
                if not isinstance(f_entry.get("sizeBytes"), int) or f_entry["sizeBytes"] <= 0:
                    raise ValueError(f"Invalid sizeBytes on {tier_id}/{var.get('id')}/{f_entry.get('filename')}")

    for cp in catalog.get("fineTunedCheckpoints") or []:
        if str(cp.get("license", "")).upper() not in PERMISSIVE_LICENSES:
            raise ValueError(f"Disallowed license on checkpoint '{cp.get('id')}'.")
        for f_entry in cp.get("files") or []:
            if not SHA256_RE.fullmatch(str(f_entry.get("sha256", ""))):
                raise ValueError(f"Invalid SHA-256 on checkpoint '{cp.get('id')}'.")


def _effective_min_ram_gb(nominal_min_gb: float) -> float:
    """Account for 2-6% BIOS/kernel/iGPU RAM reservation on real 8/16/24/32 GB machines."""
    tolerance = min(1.0, max(0.5, round(nominal_min_gb * 0.05, 2)))
    return round(max(0.0, nominal_min_gb - tolerance), 2)


def recommend_model(
    catalog: dict[str, Any],
    hw: dict[str, Any],
    *,
    requested_tier: str | None = None,
    requested_variant: str | None = None,
) -> dict[str, Any]:
    tiers, ram_gb, is_ssd = catalog["tiers"], float(hw["totalRamGb"]), hw.get("isSsd")
    warnings: list[str] = []

    if requested_tier:
        if requested_tier not in tiers:
            raise ValueError(f"Unknown tier '{requested_tier}'.")
        tier_id = requested_tier
        if tier_id == "large" and is_ssd is False:
            warnings.append("Large tier uses lazy SSD PLE mmap; spinning HDD storage will be significantly slower.")
    elif ram_gb >= _effective_min_ram_gb(float(tiers["large"]["minSystemRamGb"])):
        if is_ssd is False:
            tier_id = "medium"
            warnings.append("Detected >= 24 GB RAM on non-SSD storage; recommending Medium instead of Large lazy PLE SSD tier.")
        else:
            tier_id = "large"
    elif ram_gb >= _effective_min_ram_gb(float(tiers["medium"]["minSystemRamGb"])):
        tier_id = "medium"
    else:
        tier_id = "small"
        if ram_gb < _effective_min_ram_gb(float(tiers["small"]["minSystemRamGb"])):
            warnings.append(f"System RAM ({ram_gb} GB) is below Small tier target ({tiers['small']['minSystemRamGb']} GB).")

    tier_spec = tiers[tier_id]
    variants = list(tier_spec["variants"])
    if requested_variant:
        chosen_var = next((v for v in variants if v["id"] == requested_variant), None)
        if not chosen_var:
            raise ValueError(f"Variant '{requested_variant}' not found in tier '{tier_id}'.")
    else:
        eligible = [v for v in variants if _effective_min_ram_gb(float(v["minSystemRamGb"])) <= ram_gb]
        chosen_var = (
            max(eligible, key=lambda v: int(v.get("precisionRank", 0)))
            if eligible
            else next((v for v in variants if v["id"] == tier_spec["defaultVariantId"]), variants[0])
        )

    files = list(chosen_var["files"])
    total_bytes = sum(int(f["sizeBytes"]) for f in files)
    free_bytes = int(hw["freeDiskBytes"])
    disk_ok = free_bytes >= int(total_bytes * 1.1)
    if not disk_ok:
        warnings.append(
            f"Low disk space: need ~{total_bytes / (1024**3):.1f} GiB (+10% headroom), available {free_bytes / (1024**3):.1f} GiB."
        )

    return {
        "tierId": tier_id,
        "tierLabelEn": tier_spec["labelEn"],
        "tierLabelFr": tier_spec["labelFr"],
        "modelFamily": tier_spec["modelFamily"],
        "adapterId": tier_spec["adapterId"],
        "baseModel": tier_spec["baseModel"],
        "license": tier_spec["license"],
        "variantId": chosen_var["id"],
        "quantization": chosen_var["quantization"],
        "precisionRank": chosen_var.get("precisionRank", 1),
        "upgradedPrecision": chosen_var["id"] != tier_spec["defaultVariantId"],
        "supportsLazyPleSsd": bool(tier_spec.get("supportsLazyPleSsd", False)),
        "requiresSsdForLazyPle": bool(chosen_var.get("requiresSsdForLazyPle", False)),
        "estimatedRuntimeRamGb": chosen_var.get("estimatedRuntimeRamGb"),
        "totalDownloadBytes": total_bytes,
        "diskSpaceSufficient": disk_ok,
        "files": files,
        "warnings": warnings,
    }


def _default_state_dir() -> pathlib.Path:
    env_dir = os.environ.get("COCOON_DATA_DIR")
    return pathlib.Path(env_dir).expanduser().resolve() if env_dir else (pathlib.Path.home() / ".cocoon").resolve()


def _load_active_manifest(state_dir: pathlib.Path, repo_root: pathlib.Path) -> tuple[dict[str, Any], pathlib.Path]:
    active_path = state_dir / "manifests" / "models.active.json"
    path = active_path if active_path.is_file() else (repo_root / "manifests" / "models.v1.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    validate_model_manifest(data)
    return data, path


def _load_install_state(state_dir: pathlib.Path) -> dict[str, Any]:
    state_path = state_dir / "install-state.json"
    if state_path.is_file():
        return json.loads(state_path.read_text(encoding="utf-8"))
    return {
        "schemaVersion": 1, "activeManifestVersion": None, "activeSelection": None,
        "installedRuntime": None, "installedFiles": {}, "rollbackHistory": [],
    }


def _build_ssl_context() -> ssl.SSLContext:
    """Create a strict TLS context backed by OS native trust store (truststore) or certifi."""
    try:
        import truststore  # type: ignore[import-untyped]

        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except Exception:
        pass
    ctx = ssl.create_default_context()
    try:
        import certifi  # type: ignore[import-untyped]

        ctx.load_verify_locations(cafile=certifi.where())
    except Exception:
        pass
    return ctx


def _fetch_json_source(source: str, *, offline: bool = False) -> dict[str, Any]:
    if source.startswith("file://"):
        with urllib.request.urlopen(source, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    if source.startswith(("http://", "https://")):
        if offline:
            raise RuntimeError(f"Offline mode enabled; refusing network fetch for {source}")
        req = urllib.request.Request(source, headers={"User-Agent": "CocoonInstaller/0.2.0"})
        with urllib.request.urlopen(req, timeout=60, context=_build_ssl_context()) as resp:
            return json.loads(resp.read().decode("utf-8"))
    src_path = pathlib.Path(source).expanduser().resolve()
    if not src_path.is_file():
        raise FileNotFoundError(f"Manifest source not found: {src_path}")
    return json.loads(src_path.read_text(encoding="utf-8"))


def resumable_download_verified(
    *,
    url: str,
    dest: pathlib.Path,
    expected_sha256: str,
    expected_size: int | None = None,
    local_cache_dirs: list[pathlib.Path] | None = None,
    offline: bool = False,
    quiet: bool = False,
) -> dict[str, Any]:
    """Ensure `dest` matches `expected_sha256`, resuming partial downloads and committing atomically."""
    expected_hex = expected_sha256.lower()
    if not SHA256_RE.fullmatch(expected_hex):
        raise ValueError(f"Refusing download without valid 64-char SHA-256: {expected_sha256!r}")

    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and sha256_file(dest).lower() == expected_hex:
        return {"path": str(dest), "sha256": expected_hex, "source": "already_installed", "bytes": dest.stat().st_size}

    for cache_dir in local_cache_dirs or []:
        cand = cache_dir / dest.name
        if cand.is_file() and cand.resolve() != dest.resolve() and sha256_file(cand).lower() == expected_hex:
            tmp = dest.parent / ".staging" / f"{dest.name}.{os.getpid()}.part"
            tmp.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cand, tmp)
            os.replace(tmp, dest)
            return {"path": str(dest), "sha256": expected_hex, "source": f"local_cache:{cand}", "bytes": dest.stat().st_size}

    if offline and not url.startswith("file://"):
        raise FileNotFoundError(
            f"Offline mode enabled and verified file '{dest.name}' (sha256:{expected_hex[:12]}...) not found locally."
        )

    part_path = dest.parent / ".staging" / f"{dest.name}.part"
    part_path.parent.mkdir(parents=True, exist_ok=True)
    existing_bytes = part_path.stat().st_size if part_path.is_file() else 0
    if expected_size is not None and existing_bytes > expected_size:
        part_path.unlink(missing_ok=True)
        existing_bytes = 0

    headers = {"User-Agent": "CocoonInstaller/0.2.0"}
    if existing_bytes > 0 and (expected_size is None or existing_bytes < expected_size):
        headers["Range"] = f"bytes={existing_bytes}-"

    if not (expected_size is not None and existing_bytes == expected_size):
        try:
            with urllib.request.urlopen(
                urllib.request.Request(url, headers=headers),
                timeout=300,
                context=_build_ssl_context(),
            ) as resp:
                resume_ok = getattr(resp, "status", 200) == 206 and existing_bytes > 0
                downloaded = existing_bytes if resume_ok else 0
                with part_path.open("ab" if resume_ok else "wb") as out_fh:
                    for chunk in iter(lambda: resp.read(1024 * 1024), b""):
                        out_fh.write(chunk)
                        downloaded += len(chunk)
                        if not quiet and expected_size and downloaded % (64 * 1024 * 1024) < len(chunk):
                            print(f"  [download] {dest.name}: {min(100.0, downloaded / expected_size * 100.0):.1f}%", file=sys.stderr)
        except urllib.error.HTTPError as exc:
            if exc.code != 416:
                raise

    actual_hex = sha256_file(part_path).lower()
    if actual_hex != expected_hex:
        part_path.unlink(missing_ok=True)
        raise ValueError(f"SHA-256 verification failed for {dest.name}: expected {expected_hex}, got {actual_hex}")
    os.replace(part_path, dest)
    return {
        "path": str(dest), "sha256": actual_hex, "source": "downloaded_verified",
        "resumedFromBytes": existing_bytes, "bytes": dest.stat().st_size,
    }


def _load_runtime_catalog(repo_root: pathlib.Path, data_root: pathlib.Path) -> dict[str, Any]:
    manifests_path = repo_root / "docs" / "MANIFESTS.json"
    if manifests_path.is_file():
        m = json.loads(manifests_path.read_text(encoding="utf-8"))
        if m.get("llamaCppRuntime"):
            return m["llamaCppRuntime"]
    rt_manifest = data_root / "runtime" / "llama-b13171" / "runtimes-manifest.json"
    if rt_manifest.is_file():
        return json.loads(rt_manifest.read_text(encoding="utf-8"))
    raise FileNotFoundError("Could not locate llama.cpp b13171 runtime manifest.")


def install_runtime(
    *, platform_id: str, repo_root: pathlib.Path, data_root: pathlib.Path,
    state_dir: pathlib.Path, offline: bool, dry_run: bool, quiet: bool,
) -> dict[str, Any]:
    rt_catalog = _load_runtime_catalog(repo_root, data_root)
    release = str(rt_catalog.get("release", "b13171"))
    spec = (rt_catalog.get("platforms") or {}).get(platform_id)
    if not spec:
        raise ValueError(f"Unsupported runtime platform: {platform_id}")

    archives_dir = state_dir / "runtime" / "archives"
    archive_dest = archives_dir / spec["archive"]
    install_dir = state_dir / "runtime" / f"llama-{release}" / platform_id
    if dry_run:
        return {
            "release": release, "platform": platform_id, "archive": spec["archive"],
            "expectedSha256": spec["sha256"], "targetDir": str(install_dir), "dryRun": True,
        }

    dl_info = resumable_download_verified(
        url=spec["url"], dest=archive_dest, expected_sha256=spec["sha256"],
        expected_size=int(spec["sizeBytes"]),
        local_cache_dirs=[data_root / "runtime" / f"llama-{release}" / "archives", archives_dir],
        offline=offline, quiet=quiet,
    )

    stage_extract = state_dir / "runtime" / f".stage-{release}-{platform_id}-{os.getpid()}"
    if stage_extract.exists():
        shutil.rmtree(stage_extract)
    stage_extract.mkdir(parents=True, exist_ok=True)
    try:
        if spec["archive"].endswith(".zip"):
            with zipfile.ZipFile(archive_dest, "r") as zf:
                zf.extractall(stage_extract)
        else:
            with tarfile.open(archive_dest, "r:gz") as tf:
                tf.extractall(stage_extract, filter="data")

        found_server = next((p for p in stage_extract.rglob(spec["serverBin"]) if p.is_file()), None)
        if not found_server:
            raise FileNotFoundError(f"Expected {spec['serverBin']} inside {spec['archive']}")
        if os.name != "nt":
            found_server.chmod(0o755)
        install_dir.parent.mkdir(parents=True, exist_ok=True)
        if install_dir.exists():
            backup = state_dir / "rollback" / f"runtime-{release}-{platform_id}-{int(dt.datetime.now().timestamp())}"
            backup.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(install_dir), str(backup))
        shutil.move(str(found_server.parent), str(install_dir))
    finally:
        shutil.rmtree(stage_extract, ignore_errors=True)

    return {
        "release": release, "platform": platform_id, "archive": spec["archive"],
        "archiveSha256": dl_info["sha256"], "source": dl_info["source"],
        "installDir": str(install_dir), "serverBinary": str(install_dir / spec["serverBin"]),
        "installedAt": utc_now_iso(),
    }


def _snapshot_manifest_for_rollback(
    state_dir: pathlib.Path, current_manifest: dict[str, Any], install_state: dict[str, Any], reason: str
) -> dict[str, Any]:
    history_dir = state_dir / "manifests" / "history"
    history_dir.mkdir(parents=True, exist_ok=True)
    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    vtag = re.sub(r"[^A-Za-z0-9._-]", "_", str(current_manifest.get("manifestVersion", "unknown")))
    snap_path = history_dir / f"{ts}-{vtag}-{os.getpid()}.json"
    atomic_write_json(snap_path, current_manifest)
    record = {
        "createdAt": utc_now_iso(), "reason": reason,
        "previousManifestVersion": current_manifest.get("manifestVersion"),
        "previousSelection": install_state.get("activeSelection"),
        "snapshotPath": str(snap_path), "snapshotSha256": sha256_file(snap_path),
    }
    install_state.setdefault("rollbackHistory", []).append(record)
    return record


def _stage_checkpoint_file(src_arg: str, cp_dir: pathlib.Path, role: str, lazy_ssd: bool = False) -> dict[str, Any]:
    src = pathlib.Path(src_arg).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"Checkpoint {role} file not found: {src}")
    digest = sha256_file(src)
    dst = cp_dir / src.name
    if src != dst:
        tmp = cp_dir / f".{src.name}.{os.getpid()}.part"
        shutil.copy2(src, tmp)
        os.replace(tmp, dst)
    entry: dict[str, Any] = {"role": role, "filename": dst.name, "path": str(dst), "sizeBytes": dst.stat().st_size, "sha256": digest}
    if lazy_ssd:
        entry["lazyMmapSsd"] = True
    return entry


def action_status(args: argparse.Namespace) -> dict[str, Any]:
    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    data_root = pathlib.Path(args.data_root).expanduser().resolve()
    models_dir = pathlib.Path(args.models_dir).expanduser().resolve() if args.models_dir else state_dir / "models"
    hw = probe_hardware(models_dir, platform_override=args.platform, ram_override_gb=args.ram_gb, ssd_override=args.ssd_override)
    catalog, manifest_path = _load_active_manifest(state_dir, REPO_ROOT)
    rec = recommend_model(catalog, hw, requested_tier=args.tier, requested_variant=args.variant)
    install_state = _load_install_state(state_dir)

    search_dirs = [models_dir, data_root / "models"]
    files_status = [
        {
            "role": f["role"], "filename": f["filename"], "sizeBytes": f["sizeBytes"],
            "expectedSha256": f["sha256"], "lazyMmapSsd": bool(f.get("lazyMmapSsd", False)),
            "presentPath": next((str(d / f["filename"]) for d in search_dirs if (d / f["filename"]).is_file()), None),
        }
        for f in rec["files"]
    ]
    plat = hw["platform"]
    srv_name = "llama-server.exe" if plat.startswith("windows-") else "llama-server"
    rt_candidates = [
        state_dir / "runtime" / "llama-b13171" / plat / srv_name,
        data_root / "runtime" / "llama-b13171" / plat / "llama-b13171" / srv_name,
    ]
    return {
        "action": "status", "ok": True, "stateDir": str(state_dir), "manifestPath": str(manifest_path),
        "manifestVersion": catalog["manifestVersion"], "minLlamaCppBuild": catalog["compatibility"]["minLlamaCppBuild"],
        "hardware": hw, "recommendation": {**rec, "files": files_status},
        "detectedLlamaServer": next((str(p) for p in rt_candidates if p.is_file()), None),
        "installedRuntime": install_state.get("installedRuntime"),
        "fineTunedCheckpointsCount": len(catalog.get("fineTunedCheckpoints") or []),
        "rollbackDepth": len(install_state.get("rollbackHistory") or []),
    }


def action_check(args: argparse.Namespace) -> dict[str, Any]:
    status_info = action_status(args)
    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    current_catalog, _ = _load_active_manifest(state_dir, REPO_ROOT)
    current_ver = str(current_catalog["manifestVersion"])
    if not args.manifest_source:
        return {**status_info, "action": "check", "updateAvailable": False, "remoteManifestVersion": current_ver}
    candidate = _fetch_json_source(args.manifest_source, offline=args.offline)
    validate_model_manifest(candidate)
    candidate_ver = str(candidate["manifestVersion"])
    return {
        **status_info, "action": "check", "currentManifestVersion": current_ver,
        "remoteManifestVersion": candidate_ver, "updateAvailable": candidate_ver != current_ver,
        "source": args.manifest_source,
    }


def _load_active_models_state(state_dir: pathlib.Path) -> dict[str, Any]:
    reg_path = state_dir / "active-models.json"
    raw = json.loads(reg_path.read_text(encoding="utf-8")) if reg_path.is_file() else {}
    if not isinstance(raw, dict):
        raw = {}
    stack = raw.get("rollbackStack") if isinstance(raw.get("rollbackStack"), dict) else {}
    active = raw.get("activeByTier") if isinstance(raw.get("activeByTier"), dict) else {}
    return {
        "schemaVersion": "1.0.0",
        "updatedAt": raw.get("updatedAt") if isinstance(raw.get("updatedAt"), str) else utc_now_iso(),
        "activeByTier": dict(active),
        "rollbackStack": {t: list(stack.get(t) or []) if isinstance(stack.get(t), list) else [] for t in ("small", "medium", "large")},
    }


def _sync_active_models_registry(
    state_dir: pathlib.Path, *, tier_id: str, source_kind: str, variant_id: str, manifest_version: str,
    model_family: str, base_model: str, adapter_id: str, license_id: str, quantization: str,
    requires_ssd_for_lazy_ple: bool, files: list[dict[str, Any]], reason: str,
    checkpoint_id: str | None = None, checkpoint_version: str | None = None,
) -> dict[str, Any]:
    now = utc_now_iso()
    norm_files: list[dict[str, Any]] = []
    for f in files:
        entry: dict[str, Any] = {
            "role": str(f["role"]), "filename": str(f["filename"]),
            "path": str(pathlib.Path(f["path"]).resolve()),
            "sizeBytes": int(f.get("sizeBytes", f.get("bytes", 0))),
            "sha256": str(f["sha256"]).lower(),
        }
        if f.get("lazyMmapSsd"):
            entry["lazyMmapSsd"] = True
        norm_files.append(entry)

    record: dict[str, Any] = {
        "tier": tier_id, "sourceKind": source_kind, "variantId": variant_id,
        "manifestVersion": manifest_version, "modelFamily": model_family,
        "baseModel": base_model, "adapterId": adapter_id, "license": license_id,
        "quantization": quantization,
        "requiresSsdForLazyPle": bool(requires_ssd_for_lazy_ple)
        or any(f["role"] == "ple_ssd" or f.get("lazyMmapSsd") is True for f in norm_files),
        "files": norm_files, "activatedAt": now,
    }
    if checkpoint_id is not None:
        record["checkpointId"] = checkpoint_id
    if checkpoint_version is not None:
        record["checkpointVersion"] = checkpoint_version

    state = _load_active_models_state(state_dir)
    previous = state["activeByTier"].get(tier_id)
    if isinstance(previous, dict):
        rb_id = f"rb-{int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)}-{os.urandom(4).hex()}"
        snapshot = {"rollbackId": rb_id, "tier": tier_id, "replacedAt": now, "reason": reason, "record": json.loads(json.dumps(previous))}
        state["rollbackStack"][tier_id] = ([snapshot] + list(state["rollbackStack"].get(tier_id) or []))[:10]
    state["activeByTier"][tier_id] = record
    state["updatedAt"] = now
    atomic_write_json(state_dir / "active-models.json", state)
    return record


def _rollback_active_models_registry(
    state_dir: pathlib.Path,
    *,
    tier_id: str | None = None,
    previous_selection: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    reg_path = state_dir / "active-models.json"
    if not reg_path.is_file():
        return None
    state = _load_active_models_state(state_dir)
    target_tier = tier_id or (previous_selection.get("tier") if isinstance(previous_selection, dict) else None)
    if not target_tier:
        candidates = [(t, s[0].get("replacedAt", "")) for t, s in state["rollbackStack"].items() if s]
        if not candidates:
            return None
        target_tier = max(candidates, key=lambda item: item[1])[0]
    stack = list(state["rollbackStack"].get(target_tier) or [])
    if not stack:
        return None
    active_rec = state["activeByTier"].get(target_tier)
    expected_id = None
    if isinstance(previous_selection, dict) and previous_selection.get("tier") == target_tier:
        expected_id = previous_selection.get("checkpointId") or previous_selection.get("variant")
        if isinstance(active_rec, dict) and expected_id and active_rec.get("variantId") == expected_id:
            return None
    match_idx = 0
    if expected_id:
        for idx, item in enumerate(stack):
            rec = item.get("record") or {}
            if rec.get("variantId") == expected_id or rec.get("checkpointId") == expected_id:
                match_idx = idx
                break
    restored_rec = (stack[match_idx].get("record") or {})
    rec_files = restored_rec.get("files") or []
    if not rec_files:
        raise RuntimeError(f"Rollback entry for tier '{target_tier}' has no recorded model files.")
    for f_entry in rec_files:
        fp = pathlib.Path(f_entry["path"])
        if not fp.is_file():
            raise FileNotFoundError(f"Cannot roll back tier '{target_tier}': missing model file {fp}")
        if sha256_file(fp).lower() != str(f_entry["sha256"]).lower():
            raise ValueError(f"Cannot roll back tier '{target_tier}': SHA-256 mismatch on {fp}")
    state["rollbackStack"][target_tier] = stack[:match_idx] + stack[match_idx + 1:]
    state["activeByTier"][target_tier] = restored_rec
    state["updatedAt"] = utc_now_iso()
    atomic_write_json(reg_path, state)
    return restored_rec


def action_install(args: argparse.Namespace) -> dict[str, Any]:
    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    data_root = pathlib.Path(args.data_root).expanduser().resolve()
    models_dir = pathlib.Path(args.models_dir).expanduser().resolve() if args.models_dir else state_dir / "models"
    hw = probe_hardware(models_dir, platform_override=args.platform, ram_override_gb=args.ram_gb, ssd_override=args.ssd_override)
    if args.manifest_source:
        catalog = _fetch_json_source(args.manifest_source, offline=args.offline)
        validate_model_manifest(catalog)
        manifest_path = pathlib.Path(args.manifest_source)
    else:
        catalog, manifest_path = _load_active_manifest(state_dir, REPO_ROOT)
    rec = recommend_model(catalog, hw, requested_tier=args.tier, requested_variant=args.variant)
    install_state = _load_install_state(state_dir)

    rt_result = None if args.skip_runtime else install_runtime(
        platform_id=hw["platform"], repo_root=REPO_ROOT, data_root=data_root,
        state_dir=state_dir, offline=args.offline, dry_run=args.dry_run, quiet=args.json,
    )
    cache_dirs = ([pathlib.Path(args.local_cache_dir).expanduser().resolve()] if args.local_cache_dir else []) + [data_root / "models"]

    shards: list[dict[str, Any]] = []
    for f_entry in rec["files"]:
        dest = models_dir / f_entry["filename"]
        if args.dry_run:
            shards.append({
                "role": f_entry["role"], "filename": f_entry["filename"], "targetPath": str(dest),
                "expectedSha256": f_entry["sha256"], "sizeBytes": f_entry["sizeBytes"],
                "lazyMmapSsd": bool(f_entry.get("lazyMmapSsd", False)), "dryRun": True,
            })
            continue
        res = resumable_download_verified(
            url=f_entry["url"], dest=dest, expected_sha256=f_entry["sha256"],
            expected_size=int(f_entry["sizeBytes"]), local_cache_dirs=cache_dirs,
            offline=args.offline, quiet=args.json,
        )
        shards.append({"role": f_entry["role"], "filename": f_entry["filename"], "lazyMmapSsd": bool(f_entry.get("lazyMmapSsd", False)), **res})
        install_state.setdefault("installedFiles", {})[f_entry["filename"]] = {
            "path": res["path"], "sha256": res["sha256"], "role": f_entry["role"],
            "tier": rec["tierId"], "variant": rec["variantId"], "installedAt": utc_now_iso(),
        }

    if not args.dry_run:
        if install_state.get("activeSelection"):
            _snapshot_manifest_for_rollback(state_dir, catalog, install_state, f"install:{rec['tierId']}/{rec['variantId']}")
        active_copy = state_dir / "manifests" / "models.active.json"
        if not active_copy.is_file() or args.manifest_source:
            atomic_write_json(active_copy, catalog)
        install_state["activeManifestVersion"] = catalog["manifestVersion"]
        install_state["activeSelection"] = {
            "tier": rec["tierId"], "variant": rec["variantId"], "adapterId": rec["adapterId"], "updatedAt": utc_now_iso(),
        }
        if rt_result:
            install_state["installedRuntime"] = rt_result
        atomic_write_json(state_dir / "install-state.json", install_state)
        _sync_active_models_registry(
            state_dir, tier_id=rec["tierId"], source_kind="manifest_variant", variant_id=rec["variantId"],
            manifest_version=str(catalog["manifestVersion"]), model_family=str(rec["modelFamily"]),
            base_model=str(rec["baseModel"]), adapter_id=str(rec["adapterId"]), license_id=str(rec["license"]),
            quantization=str(rec["quantization"]), requires_ssd_for_lazy_ple=bool(rec.get("requiresSsdForLazyPle", False)),
            files=shards, reason=f"Replaced by manifest variant {rec['variantId']} ({catalog['manifestVersion']})",
        )

    return {
        "action": "install", "ok": True, "dryRun": bool(args.dry_run), "manifestPath": str(manifest_path),
        "hardware": hw, "recommendation": rec, "runtime": rt_result, "shards": shards,
    }


def action_update_manifest(args: argparse.Namespace) -> dict[str, Any]:
    if not args.manifest_source:
        raise ValueError("--manifest-source is required for --action update-manifest.")
    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    current_catalog, _ = _load_active_manifest(state_dir, REPO_ROOT)
    new_catalog = _fetch_json_source(args.manifest_source, offline=args.offline)
    validate_model_manifest(new_catalog)
    install_state = _load_install_state(state_dir)
    snap = _snapshot_manifest_for_rollback(state_dir, current_catalog, install_state, f"update-manifest:{args.manifest_source}")
    active_path = state_dir / "manifests" / "models.active.json"
    atomic_write_json(active_path, new_catalog)
    install_state["activeManifestVersion"] = new_catalog["manifestVersion"]
    atomic_write_json(state_dir / "install-state.json", install_state)
    return {
        "action": "update-manifest", "ok": True, "previousManifestVersion": current_catalog["manifestVersion"],
        "newManifestVersion": new_catalog["manifestVersion"], "activeManifestPath": str(active_path),
        "rollbackSnapshot": snap["snapshotPath"],
    }


def action_register_checkpoint(args: argparse.Namespace) -> dict[str, Any]:
    if not args.checkpoint_id or not args.model_file or not args.tier:
        raise ValueError("--checkpoint-id, --tier, and --model-file are required for --action register-checkpoint.")
    if str(args.license or "Apache-2.0").upper() not in PERMISSIVE_LICENSES:
        raise ValueError(f"Disallowed checkpoint license '{args.license}'. Allowed: {sorted(PERMISSIVE_LICENSES)}")

    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    models_dir = pathlib.Path(args.models_dir).expanduser().resolve() if args.models_dir else state_dir / "models"
    cp_dir = models_dir / "checkpoints" / args.checkpoint_id
    cp_dir.mkdir(parents=True, exist_ok=True)

    files_list = [_stage_checkpoint_file(args.model_file, cp_dir, "model")]
    if args.ple_file:
        files_list.append(_stage_checkpoint_file(args.ple_file, cp_dir, "ple_ssd", lazy_ssd=True))

    current_catalog, _ = _load_active_manifest(state_dir, REPO_ROOT)
    install_state = _load_install_state(state_dir)
    snap = _snapshot_manifest_for_rollback(state_dir, current_catalog, install_state, f"register-checkpoint:{args.checkpoint_id}")

    updated = json.loads(json.dumps(current_catalog))
    tier_spec = updated["tiers"][args.tier]
    entry = {
        "id": args.checkpoint_id, "tier": args.tier, "baseModel": args.base_model or tier_spec["baseModel"],
        "adapterId": args.adapter_id or tier_spec["adapterId"], "quantization": args.quantization or "custom-gguf",
        "license": args.license or "Apache-2.0", "registeredAt": utc_now_iso(), "files": files_list,
    }
    updated["fineTunedCheckpoints"] = [c for c in (updated.get("fineTunedCheckpoints") or []) if c.get("id") != args.checkpoint_id] + [entry]
    validate_model_manifest(updated)

    active_path = state_dir / "manifests" / "models.active.json"
    atomic_write_json(active_path, updated)
    if args.activate:
        install_state["activeSelection"] = {
            "tier": args.tier, "checkpointId": args.checkpoint_id, "adapterId": entry["adapterId"], "updatedAt": utc_now_iso(),
        }
        _sync_active_models_registry(
            state_dir, tier_id=args.tier, source_kind="fine_tuned_checkpoint", variant_id=args.checkpoint_id,
            manifest_version=str(updated["manifestVersion"]), model_family=str(tier_spec["modelFamily"]),
            base_model=str(entry["baseModel"]), adapter_id=str(entry["adapterId"]), license_id=str(entry["license"]),
            quantization=str(entry["quantization"]), requires_ssd_for_lazy_ple=bool(args.ple_file), files=files_list,
            reason=f"Replaced by fine-tuned checkpoint {args.checkpoint_id}",
            checkpoint_id=args.checkpoint_id, checkpoint_version=str(entry["registeredAt"]),
        )
    atomic_write_json(state_dir / "install-state.json", install_state)
    return {
        "action": "register-checkpoint", "ok": True, "checkpoint": entry,
        "activeManifestPath": str(active_path), "rollbackSnapshot": snap["snapshotPath"],
    }


def action_rollback(args: argparse.Namespace) -> dict[str, Any]:
    state_dir = pathlib.Path(args.state_dir).expanduser().resolve()
    install_state = _load_install_state(state_dir)
    history = install_state.get("rollbackHistory") or []
    if not history:
        restored_model = _rollback_active_models_registry(state_dir, tier_id=args.tier)
        if not restored_model:
            raise RuntimeError("No rollback snapshots available in install-state.json.")
        sel: dict[str, Any] = {
            "tier": restored_model["tier"], "adapterId": restored_model["adapterId"], "updatedAt": utc_now_iso(),
        }
        if restored_model.get("checkpointId"):
            sel["checkpointId"] = restored_model["checkpointId"]
        else:
            sel["variant"] = restored_model["variantId"]
        install_state["activeSelection"] = sel
        atomic_write_json(state_dir / "install-state.json", install_state)
        return {
            "action": "rollback", "ok": True, "restoredModel": restored_model,
            "restoredManifestVersion": restored_model.get("manifestVersion"), "remainingRollbackDepth": 0,
        }

    record = history.pop()
    snap_path = pathlib.Path(record["snapshotPath"])
    if not snap_path.is_file():
        raise FileNotFoundError(f"Rollback snapshot missing: {snap_path}")
    actual_sha = sha256_file(snap_path)
    if actual_sha != record["snapshotSha256"]:
        raise ValueError(f"Rollback snapshot SHA-256 mismatch: expected {record['snapshotSha256']}, got {actual_sha}")

    restored = json.loads(snap_path.read_text(encoding="utf-8"))
    validate_model_manifest(restored)
    atomic_write_json(state_dir / "manifests" / "models.active.json", restored)
    restored_model = _rollback_active_models_registry(
        state_dir, tier_id=args.tier, previous_selection=record.get("previousSelection"),
    )
    install_state.update({
        "activeManifestVersion": restored["manifestVersion"],
        "activeSelection": record.get("previousSelection"),
        "rollbackHistory": history,
    })
    atomic_write_json(state_dir / "install-state.json", install_state)
    return {
        "action": "rollback", "ok": True, "restoredManifestVersion": restored["manifestVersion"],
        "restoredFromSnapshot": str(snap_path), "remainingRollbackDepth": len(history),
        **({"restoredModel": restored_model} if restored_model else {}),
    }


def _print_human_report(result: dict[str, Any]) -> None:
    action = result.get("action")
    print(f"=== Cocoon Installer & Model Updater ({action}) ===")
    if "hardware" in result:
        hw = result["hardware"]
        ssd_lbl = "SSD" if hw["isSsd"] is True else ("HDD" if hw["isSsd"] is False else "Unknown")
        print(f"  Platform: {hw['platform']} | RAM: {hw['totalRamGb']} GB | CPU cores: {hw['cpuCores']} | Free disk: {hw['freeDiskGb']} GiB | Storage: {ssd_lbl}")
    if "manifestVersion" in result:
        print(f"  Active manifest: {result['manifestVersion']} (min llama.cpp {result.get('minLlamaCppBuild', 'b13171')})")
    if "recommendation" in result:
        rec = result["recommendation"]
        print(f"  Recommended: {rec['tierLabelEn']} -> {rec['baseModel']} ({rec['quantization']}, variant={rec['variantId']}, license={rec['license']})")
        if rec.get("upgradedPrecision"):
            print("    * Precision automatically upgraded for available system RAM.")
        if rec.get("supportsLazyPleSsd"):
            print("    * Uses lazy SSD mmap loading for auxiliary PLE shard.")
        for f_item in rec.get("files") or []:
            if "presentPath" in f_item:
                status = f"present ({f_item['presentPath']})" if f_item["presentPath"] else "not downloaded"
                print(f"    - [{f_item['role']}] {f_item['filename']} ({f_item['sizeBytes'] / (1024**3):.2f} GiB) — {status}")
        for warn in rec.get("warnings") or []:
            print(f"  [WARN] {warn}")
    if "detectedLlamaServer" in result:
        print(f"  llama-server b13171: {result['detectedLlamaServer'] or 'not installed yet'}")
    if action in ("update-manifest", "register-checkpoint", "rollback", "check"):
        print(json.dumps(result, indent=2))


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Cocoon cross-platform installer & independent model/runtime updater")
    p.add_argument("--action", required=True, choices=["check", "install", "update-manifest", "rollback", "register-checkpoint", "status"])
    p.add_argument("--state-dir", default=str(_default_state_dir()))
    p.add_argument("--data-root", default=str(DEFAULT_DATA_ROOT))
    p.add_argument("--models-dir", default=None)
    p.add_argument("--local-cache-dir", default=None)
    p.add_argument("--platform", choices=list(ALL_PLATFORMS), default=None)
    p.add_argument("--tier", choices=["small", "medium", "large"], default=None)
    p.add_argument("--variant", default=None)
    p.add_argument("--manifest-source", default=None)
    p.add_argument("--checkpoint-id", default=None)
    p.add_argument("--model-file", default=None)
    p.add_argument("--ple-file", default=None)
    p.add_argument("--base-model", default=None)
    p.add_argument("--adapter-id", default=None)
    p.add_argument("--quantization", default=None)
    p.add_argument("--license", default="Apache-2.0")
    p.add_argument("--activate", action="store_true")
    p.add_argument("--skip-runtime", action="store_true")
    p.add_argument("--offline", action="store_true")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--ram-gb", type=float, default=None)
    ssd = p.add_mutually_exclusive_group()
    ssd.add_argument("--assume-ssd", dest="ssd_override", action="store_const", const=True, default=None)
    ssd.add_argument("--no-ssd", dest="ssd_override", action="store_const", const=False)
    p.add_argument("--json", action="store_true")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    dispatch = {
        "status": action_status, "check": action_check, "install": action_install,
        "update-manifest": action_update_manifest, "register-checkpoint": action_register_checkpoint,
        "rollback": action_rollback,
    }
    result = dispatch[args.action](args)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        _print_human_report(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
