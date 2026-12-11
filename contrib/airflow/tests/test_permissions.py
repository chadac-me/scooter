"""Airflow's read allowlist, as deployed, against sample requests (scooter_broker_lib.permission_tables)."""

from __future__ import annotations

import pytest
from scooter_broker_lib.permission_tables import Case, decide, params, request, stacks, unmatched

A = "https://airflow.example.com/api/v1"


def af(method: str, path: str):
    return request(method, f"{A}{path}", api_prefixes=("/api/v1/",))


ALLOW, DENY = {"default": "allow"}, {"default": "deny"}

TABLE = [
    Case("list DAGs", af("GET", "/dags?limit=1"), ALLOW),
    Case("one DAG", af("GET", "/dags/etl"), ALLOW),
    Case("failed runs", af("GET", "/dags/etl/dagRuns?state=failed&limit=10"), ALLOW),
    Case("task instances", af("GET", "/dags/etl/dagRuns/scheduled__2026-12-01T00%3A00%3A00%2B00%3A00/taskInstances"), ALLOW),
    Case("a task log", af("GET", "/dags/etl/dagRuns/r1/taskInstances/load/logs/1?full_content=true"), ALLOW),
    Case("DAG source", af("GET", "/dagSources/abc123"), ALLOW),
    Case("import errors", af("HEAD", "/importErrors"), ALLOW),
    Case("health", af("GET", "/health"), ALLOW),
    Case("a variable", af("GET", "/variables/load_sql"), ALLOW),
    Case("trigger a run", af("POST", "/dags/etl/dagRuns"), DENY),
    Case("clear tasks", af("POST", "/dags/etl/clearTaskInstances"), DENY),
    Case("pause a DAG", af("PATCH", "/dags/etl"), DENY),
    Case("delete a DAG", af("DELETE", "/dags/etl"), DENY),
    Case("set a variable", af("PATCH", "/variables/load_sql"), DENY),
    Case("connections", af("GET", "/connections"), DENY),
    Case("a connection", af("GET", "/connections/warehouse"), DENY),
    Case("users", af("GET", "/users"), DENY),
    Case("config", af("GET", "/config"), DENY),
    Case("a prefix that only starts like an allowed one", af("GET", "/dagsX"), DENY),
    Case("dot segments out of dags", af("GET", "/dags/%2e%2e/connections"), DENY),
    Case("an encoded slash", af("GET", "/dags%2f..%2fconnections"), DENY),
    Case("the web UI", request("GET", "https://airflow.example.com/home"), DENY),
]


def test_the_deployed_permissions_are_rendered():
    assert "default" in stacks()


@pytest.mark.parametrize(("case", "stack"), params(TABLE))
async def test_allowlist(case, stack):
    assert await decide(stack, case.request) == case.expect[stack]


def test_every_capability_matches_a_sample():
    assert unmatched(TABLE) == {}
