"""Encrypted local secret store (AES-256-GCM) with OS credential-store integration."""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

from cocoon_policy.paths import PolicyError

DEFAULT_SERVICE_NAME = "ca.cocoon.desktop.secrets"
DEFAULT_ACCOUNT_NAME = "cocoon-master-key-v1"
PBKDF2_ITERATIONS = 600_000


class CryptoStoreError(PolicyError):
    """Raised when encrypted local credential storage fails or ciphertext is tampered."""


class KeyringBackend(Protocol):
    """Minimal OS keychain / credential store adapter for the 256-bit master key."""

    name: str

    def get_key(self, service: str, account: str) -> bytes | None: ...

    def set_key(self, service: str, account: str, key: bytes) -> None: ...

    def delete_key(self, service: str, account: str) -> None: ...


class MacOSKeychainBackend:
    """Stores the 256-bit master key in macOS Keychain via `/usr/bin/security`."""

    name = "macos_keychain"

    def get_key(self, service: str, account: str) -> bytes | None:
        result = subprocess.run(
            [
                "/usr/bin/security",
                "find-generic-password",
                "-s",
                service,
                "-a",
                account,
                "-w",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0:
            return None
        raw = result.stdout.strip()
        if not raw:
            return None
        return base64.b64decode(raw.encode("ascii"))

    def set_key(self, service: str, account: str, key: bytes) -> None:
        encoded = base64.b64encode(key).decode("ascii")
        result = subprocess.run(
            [
                "/usr/bin/security",
                "add-generic-password",
                "-U",
                "-s",
                service,
                "-a",
                account,
                "-w",
                encoded,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode != 0:
            raise CryptoStoreError(
                f"macOS Keychain store failed: {result.stderr.strip() or result.returncode}"
            )

    def delete_key(self, service: str, account: str) -> None:
        subprocess.run(
            [
                "/usr/bin/security",
                "delete-generic-password",
                "-s",
                service,
                "-a",
                account,
            ],
            capture_output=True,
            text=True,
            check=False,
        )


class WindowsDPAPIBackend:
    """Protects the 256-bit master key on Windows using CurrentUser DPAPI via PowerShell."""

    name = "windows_dpapi"

    def __init__(self, key_blob_path: Path) -> None:
        self._blob_path = key_blob_path

    def get_key(self, service: str, account: str) -> bytes | None:
        if not self._blob_path.exists():
            return None
        protected_b64 = self._blob_path.read_text(encoding="utf-8").strip()
        script = (
            "Add-Type -AssemblyName System.Security; "
            "$raw = [Convert]::FromBase64String($env:COCOON_DPAPI_BLOB); "
            "$plain = [System.Security.Cryptography.ProtectedData]::Unprotect("
            "$raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); "
            "[Convert]::ToBase64String($plain)"
        )
        env = {**os.environ, "COCOON_DPAPI_BLOB": protected_b64}
        result = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        if result.returncode != 0:
            raise CryptoStoreError(f"Windows DPAPI unprotect failed: {result.stderr.strip()}")
        return base64.b64decode(result.stdout.strip().encode("ascii"))

    def set_key(self, service: str, account: str, key: bytes) -> None:
        plain_b64 = base64.b64encode(key).decode("ascii")
        script = (
            "Add-Type -AssemblyName System.Security; "
            "$raw = [Convert]::FromBase64String($env:COCOON_DPAPI_KEY); "
            "$enc = [System.Security.Cryptography.ProtectedData]::Protect("
            "$raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); "
            "[Convert]::ToBase64String($enc)"
        )
        env = {**os.environ, "COCOON_DPAPI_KEY": plain_b64}
        result = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        if result.returncode != 0:
            raise CryptoStoreError(f"Windows DPAPI protect failed: {result.stderr.strip()}")
        self._blob_path.parent.mkdir(parents=True, exist_ok=True)
        self._blob_path.write_text(result.stdout.strip(), encoding="utf-8")

    def delete_key(self, service: str, account: str) -> None:
        if self._blob_path.exists():
            self._blob_path.unlink()


class LocalKeyFileBackend:
    """Headless / local-test fallback storing the 256-bit key with strict 0o600 permissions."""

    name = "local_key_file"

    def __init__(self, key_file_path: Path) -> None:
        self._key_file_path = key_file_path

    def get_key(self, service: str, account: str) -> bytes | None:
        if not self._key_file_path.exists():
            return None
        return base64.b64decode(self._key_file_path.read_text(encoding="utf-8").strip().encode("ascii"))

    def set_key(self, service: str, account: str, key: bytes) -> None:
        self._key_file_path.parent.mkdir(parents=True, exist_ok=True)
        encoded = base64.b64encode(key)
        fd, tmp_name = tempfile.mkstemp(dir=str(self._key_file_path.parent), prefix=".cocoon-key-")
        try:
            os.chmod(tmp_name, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(encoded)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self._key_file_path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def delete_key(self, service: str, account: str) -> None:
        if self._key_file_path.exists():
            self._key_file_path.unlink()


def derive_key_from_passphrase(passphrase: str, salt: bytes) -> bytes:
    """Derive a 256-bit AES key from a passphrase using PBKDF2-HMAC-SHA256."""
    if len(salt) < 16:
        raise CryptoStoreError("Salt must be at least 16 bytes.")
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=PBKDF2_ITERATIONS,
    )
    return kdf.derive(passphrase.encode("utf-8"))


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class EncryptedLocalStore:
    """AES-256-GCM encrypted key-value store for OAuth tokens and local secrets.

    Plaintext secrets are never persisted to disk. Each entry uses a fresh 96-bit
    nonce and authenticates the secret name as AAD so entries cannot be swapped.
    """

    def __init__(
        self,
        store_path: str | Path,
        *,
        service_name: str = DEFAULT_SERVICE_NAME,
        account_name: str = DEFAULT_ACCOUNT_NAME,
        backend: KeyringBackend | None = None,
        use_os_keyring: bool = True,
        allow_local_fallback: bool = True,
        master_key: bytes | None = None,
    ) -> None:
        self._store_path = Path(store_path).expanduser()
        self._store_path.parent.mkdir(parents=True, exist_ok=True)
        self._service_name = service_name
        self._account_name = account_name
        self._allow_local_fallback = allow_local_fallback
        self._fallback_key_path = self._store_path.parent / f".{self._store_path.stem}.key"
        self._explicit_key = master_key
        if master_key is not None and len(master_key) != 32:
            raise CryptoStoreError("master_key must be exactly 32 bytes (256 bits).")

        if backend is not None:
            self._backend: KeyringBackend = backend
        elif not use_os_keyring or os.environ.get("COCOON_DISABLE_OS_KEYRING") == "1":
            self._backend = LocalKeyFileBackend(self._fallback_key_path)
        elif sys.platform == "darwin":
            self._backend = MacOSKeychainBackend()
        elif os.name == "nt":
            self._backend = WindowsDPAPIBackend(self._fallback_key_path)
        else:
            self._backend = LocalKeyFileBackend(self._fallback_key_path)

        self._active_backend_name = self._backend.name
        self._key_cache: bytes | None = None

    @property
    def store_path(self) -> Path:
        return self._store_path

    @property
    def backend_name(self) -> str:
        return self._active_backend_name

    def set_secret(self, name: str, value: str | dict[str, Any]) -> None:
        """Encrypt and persist a secret string or JSON object."""
        if not name or not name.strip():
            raise CryptoStoreError("Secret name must be non-empty.")
        plaintext = (
            json.dumps(value, sort_keys=True, ensure_ascii=False).encode("utf-8")
            if isinstance(value, dict)
            else str(value).encode("utf-8")
        )
        key = self._get_or_create_key()
        nonce = os.urandom(12)
        aad = name.encode("utf-8")
        ciphertext = AESGCM(key).encrypt(nonce, plaintext, aad)

        envelope = self._read_envelope()
        envelope["entries"][name] = {
            "nonceB64": base64.b64encode(nonce).decode("ascii"),
            "ciphertextB64": base64.b64encode(ciphertext).decode("ascii"),
            "updatedAt": _utc_now_iso(),
        }
        self._write_envelope(envelope)

    def get_secret(self, name: str) -> str | None:
        """Decrypt and return a stored secret string, or None if absent."""
        envelope = self._read_envelope()
        entry = envelope["entries"].get(name)
        if entry is None:
            return None
        key = self._get_or_create_key()
        nonce = base64.b64decode(entry["nonceB64"].encode("ascii"))
        ciphertext = base64.b64decode(entry["ciphertextB64"].encode("ascii"))
        try:
            plaintext = AESGCM(key).decrypt(nonce, ciphertext, name.encode("utf-8"))
        except InvalidTag as exc:
            raise CryptoStoreError(
                f"Failed to authenticate encrypted secret {name!r}: key mismatch or tampering."
            ) from exc
        return plaintext.decode("utf-8")

    def get_json(self, name: str) -> dict[str, Any] | None:
        raw = self.get_secret(name)
        if raw is None:
            return None
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise CryptoStoreError(f"Secret {name!r} is not a JSON object.")
        return parsed

    def delete_secret(self, name: str) -> bool:
        envelope = self._read_envelope()
        existed = envelope["entries"].pop(name, None) is not None
        if existed:
            self._write_envelope(envelope)
        return existed

    def list_keys(self) -> list[str]:
        envelope = self._read_envelope()
        return sorted(envelope["entries"].keys())

    def _get_or_create_key(self) -> bytes:
        if self._explicit_key is not None:
            return self._explicit_key
        if self._key_cache is not None:
            return self._key_cache

        try:
            existing = self._backend.get_key(self._service_name, self._account_name)
            if existing is not None:
                if len(existing) != 32:
                    raise CryptoStoreError("Stored master key has invalid length.")
                self._key_cache = existing
                return existing
            new_key = os.urandom(32)
            self._backend.set_key(self._service_name, self._account_name, new_key)
            self._key_cache = new_key
            return new_key
        except CryptoStoreError:
            if not self._allow_local_fallback or isinstance(self._backend, LocalKeyFileBackend):
                raise
            fallback = LocalKeyFileBackend(self._fallback_key_path)
            self._backend = fallback
            self._active_backend_name = fallback.name
            existing = fallback.get_key(self._service_name, self._account_name)
            if existing is not None:
                self._key_cache = existing
                return existing
            new_key = os.urandom(32)
            fallback.set_key(self._service_name, self._account_name, new_key)
            self._key_cache = new_key
            return new_key

    def _read_envelope(self) -> dict[str, Any]:
        if not self._store_path.exists():
            return {"version": 1, "alg": "AES-256-GCM", "entries": {}}
        data = json.loads(self._store_path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("entries"), dict):
            raise CryptoStoreError("Corrupted encrypted store envelope.")
        return data

    def _write_envelope(self, envelope: dict[str, Any]) -> None:
        encoded = (json.dumps(envelope, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        fd, tmp_name = tempfile.mkstemp(
            dir=str(self._store_path.parent),
            prefix=".cocoon-vault-",
            suffix=".tmp",
        )
        try:
            os.chmod(tmp_name, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(encoded)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self._store_path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise
