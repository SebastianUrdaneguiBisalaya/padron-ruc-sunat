"""Python SDK for the self-hosted padron-ruc-sunat API."""

from importlib.metadata import version

from .client import (
    APIError,
    AsyncClient,
    Client,
    CreatedKey,
    Key,
    NetworkError,
    Scope,
    Sync,
    SyncProgress,
    SyncStage,
    SyncStatus,
    Taxpayer,
)

__version__ = version("padron-ruc-sunat")

__all__ = [
    "APIError",
    "AsyncClient",
    "Client",
    "CreatedKey",
    "Key",
    "NetworkError",
    "Scope",
    "Sync",
    "SyncProgress",
    "SyncStage",
    "SyncStatus",
    "Taxpayer",
    "__version__",
]
