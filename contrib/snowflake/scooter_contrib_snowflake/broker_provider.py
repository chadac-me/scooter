"""Snowflake broker provider: run SQL as the user through a mounted session token.

The token is the `token` of a logged-in connector session, sent as
``Authorization: Snowflake Token="..."`` to the connector's v1 query endpoint (the
v2 SQL API refuses session tokens). It is re-read on every request, so a host-side
refresh needs no restart; with `local.refresh`, a refused token asks the host for a new
one and the request is retried once. Session state (role, warehouse, result format)
belongs to the token, so each query sets what it needs before running.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from scooter_broker_lib.registry import register_provider
from scooter_broker_lib.sources.file_token import FileTokenSource
from scooter_broker_lib.sources.refreshing import RefreshingTokenSource
from scooter_broker_lib.types import AuthDependency, Identity, Provider, Transport

from .config import SnowflakeSettings

PROVIDER_NAME = "snowflake"
RUNNING = {"333333", "333334"}
EXPIRED = {"390112", "390114", "390104"}
READ_ONLY_KEYWORDS = {"SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "LIST", "LS"}
_now = time.monotonic
_sleep = asyncio.sleep
IDENT_RE = re.compile(r'^[A-Za-z0-9_$."]+$')
COMMENTS_RE = re.compile(r"(--[^\n]*|//[^\n]*|/\*.*?\*/)", re.S)
STRINGS_RE = re.compile(r"'(?:[^'\\]|\\.|'')*'|\"(?:[^\"]|\"\")*\"|\$\$.*?\$\$", re.S)


class QueryRequest(BaseModel):
    sql: str
    role: str | None = None
    warehouse: str | None = None
    timeout: int | None = None
    max_rows: int | None = None


class SnowflakeError(Exception):
    def __init__(self, status: int, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra


def read_only_violation(sql: str) -> str | None:
    """Why `sql` is not a single read-only statement, or None when it is."""
    body = STRINGS_RE.sub("''", COMMENTS_RE.sub(" ", sql)).strip().rstrip(";").strip()
    if not body:
        return "empty statement"
    if ";" in body:
        return "one statement per request"
    keyword = body.split(None, 1)[0].upper().lstrip("(")
    if keyword not in READ_ONLY_KEYWORDS:
        return f"{keyword} is not allowed in read-only mode (allowed: {', '.join(sorted(READ_ONLY_KEYWORDS))})"
    return None


def _ident(value: str) -> str:
    if not IDENT_RE.match(value):
        raise SnowflakeError(400, f"invalid identifier: {value!r}")
    return value


@dataclass
class SnowflakeClient:
    account_url: str
    token: str
    http: httpx.AsyncClient

    @property
    def headers(self) -> dict[str, str]:
        return {
            "Authorization": f'Snowflake Token="{self.token}"',
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    async def submit(self, sql: str, async_exec: bool = False) -> dict[str, Any]:
        r = await self.http.post(
            f"{self.account_url}/queries/v1/query-request",
            params={"requestId": str(uuid.uuid4())},
            json={"sqlText": sql, "asyncExec": async_exec},
            headers=self.headers,
        )
        return self._json(r)

    async def result(self, query_id: str) -> dict[str, Any]:
        r = await self.http.get(f"{self.account_url}/queries/{query_id}/result", headers=self.headers)
        return self._json(r)

    async def chunk(self, url: str, headers: dict[str, str]) -> list[list[Any]]:
        r = await self.http.get(url, headers=headers)
        r.raise_for_status()
        return json.loads("[" + r.text + "]")

    @staticmethod
    def _json(r: httpx.Response) -> dict[str, Any]:
        # Every expired or rejected token becomes a 401, the one signal a host re-auth keys on.
        if r.status_code in (401, 403):
            raise SnowflakeError(401, "Snowflake rejected the session token; refresh it on the host")
        if r.status_code >= 400:
            raise SnowflakeError(502, f"Snowflake answered {r.status_code}", body=r.text[:500])
        body = r.json()
        if body.get("code") in EXPIRED:
            raise SnowflakeError(401, f"Snowflake session expired ({body.get('message')}); refresh the token on the host")
        return body

    async def run(self, sql: str) -> dict[str, Any]:
        """Run a session statement to completion, raising on failure."""
        body = await self.submit(sql)
        if not body.get("success"):
            raise SnowflakeError(400, body.get("message") or "statement failed", code=body.get("code"), sql=sql)
        return body


async def rows_of(client: SnowflakeClient, data: dict[str, Any], max_rows: int) -> tuple[list[list[Any]], bool]:
    rows: list[list[Any]] = list(data.get("rowset") or [])
    headers = data.get("chunkHeaders") or {}
    for c in data.get("chunks") or []:
        if len(rows) >= max_rows:
            break
        rows.extend(await client.chunk(c["url"], headers))
    total = data.get("total")
    truncated = len(rows) > max_rows or (total is not None and total > min(len(rows), max_rows))
    return rows[:max_rows], truncated


async def shape(client: SnowflakeClient, body: dict[str, Any], max_rows: int) -> dict[str, Any]:
    data = body.get("data") or {}
    if data.get("queryResultFormat", "json").lower() != "json":
        raise SnowflakeError(502, f"unexpected result format {data.get('queryResultFormat')}")
    rows, truncated = await rows_of(client, data, max_rows)
    return {
        "queryId": data.get("queryId"),
        "columns": [c["name"] for c in data.get("rowtype") or []],
        "rows": rows,
        "total": data.get("total", len(rows)),
        "truncated": truncated,
    }


async def wait(client: SnowflakeClient, body: dict[str, Any], deadline: float, max_rows: int) -> dict[str, Any]:
    while body.get("code") in RUNNING:
        query_id = (body.get("data") or {}).get("queryId")
        if _now() >= deadline:
            return {"queryId": query_id, "status": "running"}
        await _sleep(min(2.0, max(0.1, deadline - _now())))
        body = await client.result(query_id)
    if not body.get("success"):
        raise SnowflakeError(
            400, body.get("message") or "query failed",
            code=body.get("code"), queryId=(body.get("data") or {}).get("queryId"),
        )
    return await shape(client, body, max_rows)


async def collect_result(client: SnowflakeClient, query_id: str, deadline: float, max_rows: int) -> dict[str, Any]:
    """Fetch a submitted query's result, then wait for it like `wait`."""
    return await wait(client, await client.result(query_id), deadline, max_rows)


@dataclass
class SnowflakeSql(Transport):
    """``POST /query`` runs one statement; ``GET /query/{id}`` collects a still-running one."""

    account_url: str
    role: str = ""
    allowed_roles: list[str] = field(default_factory=list)
    warehouse: str = ""
    read_only: bool = True
    timeout: int = 300
    max_rows: int = 10000
    name: str = "snowflake-sql"
    client_factory: Callable[..., httpx.AsyncClient] = field(default=httpx.AsyncClient)
    # Role and warehouse are session state shared by every request on the token, so
    # setting them and submitting the query must not interleave with another request's.
    _session: asyncio.Lock = field(default_factory=asyncio.Lock, init=False, repr=False)

    def _role_for(self, requested: str | None) -> str:
        if not requested or requested.upper() == self.role.upper():
            return self.role
        if requested.upper() in {r.upper() for r in self.allowed_roles}:
            return requested
        allowed = sorted({self.role, *self.allowed_roles} - {""})
        raise SnowflakeError(403, f"role {requested!r} is not allowed (allowed: {', '.join(allowed) or 'none'})")

    def _rows(self, requested: int | None) -> int:
        return max(1, min(requested or self.max_rows, self.max_rows))

    def routes(self, provider: Provider, authed: AuthDependency) -> APIRouter:
        router = APIRouter()

        async def client_for(identity: Identity, http: httpx.AsyncClient) -> SnowflakeClient:
            cred = await provider.credential.get(identity) if provider.credential else None
            if cred is None or not cred.value.strip():
                raise SnowflakeError(401, "no Snowflake session token is mounted; refresh it on the host")
            return SnowflakeClient(self.account_url.rstrip("/"), cred.value.strip(), http)

        async def refreshing(identity: Identity, http: httpx.AsyncClient,
                             fn: Callable[[SnowflakeClient], Awaitable[Any]]) -> Any:
            """Run `fn`; after a refused token, get a new one from the host and run it once more."""
            client = await client_for(identity, http)
            try:
                return await fn(client)
            except SnowflakeError as e:
                refresh = getattr(provider.credential, "refresh", None)
                if e.status != 401 or refresh is None:
                    raise
                if not await refresh(client.token):
                    raise SnowflakeError(401, f"{e.message}; no new token came from the host sign-in") from e
            return await fn(await client_for(identity, http))

        async def guarded(fn: Callable[[], Any]) -> Any:
            try:
                return await fn()
            except SnowflakeError as e:
                return JSONResponse({"error": e.message, **e.extra}, status_code=e.status)
            except httpx.TimeoutException:
                return JSONResponse({"error": "Snowflake timed out"}, status_code=504)
            except httpx.HTTPError as e:
                return JSONResponse({"error": f"Snowflake unreachable: {e}"}, status_code=502)

        @router.post("/query")
        async def query(req: QueryRequest, identity: Identity = Depends(authed)) -> Any:
            async def go() -> Any:
                if self.read_only and (why := read_only_violation(req.sql)):
                    raise SnowflakeError(403, why)
                role = self._role_for(req.role)
                warehouse = req.warehouse or self.warehouse
                timeout = max(1, min(req.timeout or self.timeout, self.timeout))
                rows = self._rows(req.max_rows)

                async def submit(client: SnowflakeClient) -> dict[str, Any]:
                    async with self._session:
                        await client.run("alter session set PYTHON_CONNECTOR_QUERY_RESULT_FORMAT='JSON'")
                        if role:
                            await client.run(f"use role {_ident(role)}")
                        if warehouse:
                            await client.run(f"use warehouse {_ident(warehouse)}")
                        return await client.submit(req.sql, async_exec=True)

                async with self.client_factory(timeout=httpx.Timeout(timeout + 30)) as http:
                    deadline = _now() + timeout
                    body = await refreshing(identity, http, submit)
                    # Retried apart from submit: a token refused while polling must not run the query twice.
                    return await refreshing(identity, http, lambda c: wait(c, body, deadline, rows))

            return await guarded(go)

        @router.get("/query/{query_id}")
        async def collect(query_id: str, max_rows: int | None = None, identity: Identity = Depends(authed)) -> Any:
            async def go() -> Any:
                if not re.fullmatch(r"[0-9a-fA-F-]{1,64}", query_id):
                    raise SnowflakeError(400, "invalid query id")
                async with self.client_factory(timeout=httpx.Timeout(self.timeout + 30)) as http:
                    return await refreshing(identity, http, lambda c: collect_result(c, query_id, _now(), self._rows(max_rows)))

            return await guarded(go)

        return router


@register_provider
def snowflake() -> Provider:
    s = SnowflakeSettings()
    url = s.snowflake_account_url.rstrip("/")
    path = Path(s.snowflake_tokens_dir) / "token"
    return Provider(
        name=PROVIDER_NAME,
        credential=RefreshingTokenSource.from_settings(path, s.snowflake_tokens_secret, "token") if s.refresh
        else FileTokenSource(path),
        transports=[
            SnowflakeSql(
                account_url=url,
                role=s.snowflake_role,
                allowed_roles=s.snowflake_allowed_roles,
                warehouse=s.snowflake_warehouse,
                read_only=s.snowflake_read_only,
                timeout=s.snowflake_timeout,
                max_rows=s.snowflake_max_rows,
            )
        ] if url else [],
        enabled=bool(url),
    )
