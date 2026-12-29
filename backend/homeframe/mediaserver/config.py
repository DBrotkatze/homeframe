"""Each media server's connection: its address and user in the JSON store, its
API key only in the encrypted secret store. `public()` says whether there is
a key, never what it is.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

from homeframe.mediaserver.flavors import KINDS, flavor
from homeframe.storage.json_store import JsonCollection, RecordNotFound
from homeframe.storage.secrets import SecretStore

RECORD_ID = "media_servers"
SCHEMA_VERSION = 1
MAX_USER = 128


def key_name(kind: str) -> str:
    """Where a server's API key is in the secret store."""
    return f"{flavor(kind).kind}.api_key"


class AddressError(ValueError):
    """Not an http(s) address with a host."""


def clean_address(raw: str, kind: str) -> str:
    """`http://host:8096` as given, without a trailing slash or a page pasted
    from the browser (`.../web/index.html`)."""
    text = str(raw or "").strip()
    if text and "://" not in text:
        text = f"http://{text}"
    try:
        parts = urlsplit(text)
        _ = parts.port
    except ValueError as exc:
        raise AddressError("That is not a web address") from exc
    if parts.scheme not in ("http", "https") or not parts.hostname or "@" in parts.netloc:
        raise AddressError(
            f"That is not a web address. It looks like http://{kind}.local:8096."
        )
    path = parts.path.rstrip("/")
    for page in ("/web/index.html", "/web"):
        if path.endswith(page):
            path = path[: -len(page)]
    return f"{parts.scheme}://{parts.netloc}{path}"


class MediaServerConfig:
    def __init__(self, collection: JsonCollection, secrets: SecretStore) -> None:
        self._col = collection
        self._secrets = secrets

    def _record(self) -> dict[str, Any]:
        try:
            return dict(self._col.get(RECORD_ID))
        except RecordNotFound:
            return {"id": RECORD_ID}

    def _entry(self, kind: str) -> dict[str, Any]:
        found = self._record().get(flavor(kind).kind)
        return found if isinstance(found, dict) else {}

    def base_url(self, kind: str) -> str:
        return str(self._entry(kind).get("base_url") or "")

    def user(self, kind: str) -> str:
        return str(self._entry(kind).get("user") or "")

    def api_key(self, kind: str) -> str:
        return self._secrets.get(key_name(kind)) or ""

    def configured(self, kind: str) -> bool:
        return bool(self.base_url(kind) and self.api_key(kind))

    def kinds(self) -> list[str]:
        """The servers set up, Jellyfin first."""
        return [k for k in KINDS if self.configured(k)]

    def save(self, kind: str, base_url: str, *, api_key: str | None = None,
             user: str | None = None, server: dict[str, str] | None = None) -> None:
        """`api_key=None` keeps the stored one; `user=None` keeps the user."""
        kind = flavor(kind).kind
        if api_key:
            self._secrets.set(key_name(kind), api_key)
        entry = self._entry(kind)
        entry["base_url"] = base_url
        if user is not None:
            entry["user"] = user.strip()[:MAX_USER]
        if server is not None:
            entry["server"] = {"name": server.get("name", ""), "version": server.get("version", ""),
                               "id": server.get("id", "")}
        self._col.put(RECORD_ID, {**self._record(), "id": RECORD_ID,
                                  "schema_version": SCHEMA_VERSION, kind: entry})

    def server(self, kind: str) -> dict[str, str]:
        """The name, version and id the server gave when it was saved."""
        found = self._entry(kind).get("server")
        return {k: str(v) for k, v in found.items()} if isinstance(found, dict) else {}

    def clear(self, kind: str) -> None:
        kind = flavor(kind).kind
        self._secrets.delete(key_name(kind))
        record = self._record()
        record.pop(kind, None)
        self._col.put(RECORD_ID, {**record, "id": RECORD_ID, "schema_version": SCHEMA_VERSION})

    def public(self, kind: str) -> dict[str, Any]:
        """What the admin is shown: never the key."""
        return {
            "kind": kind,
            "name": flavor(kind).name,
            "configured": self.configured(kind),
            "base_url": self.base_url(kind),
            "has_key": bool(self.api_key(kind)),
            "user": self.user(kind),
            "server": self.server(kind),
        }
