"""Cocoon shared local policy, locking, revisions, crypto, approvals, and audit package."""

from cocoon_policy.approvals import (
    EXTERNAL_ACTION_TYPES,
    ApprovalBoundary,
    ApprovalDecision,
    ApprovalRequiredError,
    ConnectorId,
    ExternalActionType,
    PendingApprovalRequest,
    UntrustedDataGuard,
    compute_payload_sha256,
)
from cocoon_policy.audit import FORBIDDEN_METADATA_KEYS, LocalAuditLog
from cocoon_policy.crypto_store import (
    CryptoStoreError,
    EncryptedLocalStore,
    KeyringBackend,
    LocalKeyFileBackend,
    MacOSKeychainBackend,
    WindowsDPAPIBackend,
    derive_key_from_passphrase,
)
from cocoon_policy.locking import FileLockTimeoutError, FileWriteLock
from cocoon_policy.paths import (
    FileGrant,
    GrantKind,
    PathAccessDeniedError,
    PathPolicy,
    PolicyError,
    ReadOnlyGrantError,
)
from cocoon_policy.revisions import (
    EditReceipt,
    FileState,
    RecoverableFileStore,
    RevisionNotFoundError,
    StaleFileError,
    sha256_bytes,
    sha256_file,
)

__all__ = [
    "ApprovalBoundary",
    "ApprovalDecision",
    "ApprovalRequiredError",
    "ConnectorId",
    "CryptoStoreError",
    "EXTERNAL_ACTION_TYPES",
    "EditReceipt",
    "EncryptedLocalStore",
    "ExternalActionType",
    "FORBIDDEN_METADATA_KEYS",
    "FileGrant",
    "FileLockTimeoutError",
    "FileState",
    "FileWriteLock",
    "GrantKind",
    "KeyringBackend",
    "LocalAuditLog",
    "LocalKeyFileBackend",
    "MacOSKeychainBackend",
    "PathAccessDeniedError",
    "PathPolicy",
    "PendingApprovalRequest",
    "PolicyError",
    "ReadOnlyGrantError",
    "RecoverableFileStore",
    "RevisionNotFoundError",
    "StaleFileError",
    "UntrustedDataGuard",
    "WindowsDPAPIBackend",
    "compute_payload_sha256",
    "derive_key_from_passphrase",
    "sha256_bytes",
    "sha256_file",
]
