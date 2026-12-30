"""Python SDK for the self-hosted peru-ruc-lookup API."""

from importlib.metadata import version

from .client import (
    APIError,
    AsyncClient,
    Client,
    CreatedKey,
    ForbiddenError,
    InvalidRUCError,
    Key,
    NetworkError,
    NotFoundError,
    Scope,
    Sync,
    SyncProgress,
    SyncStage,
    SyncStatus,
    Taxpayer,
    TaxpayerPage,
    UnauthorizedError,
)

__version__ = version("peru-ruc-lookup")

__all__ = [
    "APIError",
    "AsyncClient",
    "Client",
    "CreatedKey",
    "ForbiddenError",
    "InvalidRUCError",
    "Key",
    "NetworkError",
    "NotFoundError",
    "Scope",
    "Sync",
    "SyncProgress",
    "SyncStage",
    "SyncStatus",
    "Taxpayer",
    "TaxpayerPage",
    "UnauthorizedError",
    "__version__",
]
