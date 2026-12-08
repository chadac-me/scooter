"""snowflake settings, read from the broker's SNOWFLAKE_* env."""

from __future__ import annotations

from scooter_lib.settings import ScooterBaseSettings


class SnowflakeSettings(ScooterBaseSettings):
    snowflake_account_url: str = ""
    snowflake_tokens_dir: str = "/var/run/scooter/snowflake"
    snowflake_role: str = ""
    snowflake_allowed_roles: list[str] = []
    snowflake_warehouse: str = ""
    snowflake_read_only: bool = True
    snowflake_timeout: int = 300
    snowflake_max_rows: int = 10000
