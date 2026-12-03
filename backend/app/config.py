from functools import lru_cache
from pathlib import Path
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), extra="ignore", hide_input_in_errors=True,
    )
    app_env: Literal["development", "testing", "production"] = "development"

    platform_dsn: SecretStr
    catalogue_dsn: SecretStr
    provisioner_dsn: SecretStr | None = None
    mysql_ca: str | None = None
    tenant_account_host: str = "%"
    tenant_key: SecretStr
    jwt_secret: SecretStr
    otp_secret: SecretStr
    redis_url: SecretStr = SecretStr("redis://127.0.0.1:6379/0")
    broker_url: SecretStr = SecretStr("redis://127.0.0.1:6379/1")
    tenant_pool_limit: int = 12
    tenant_pool_idle_seconds: int = 180
    access_minutes: int = 10
    refresh_days: int = 30

    smtp_host: str = "127.0.0.1"
    smtp_port: int = 1025
    smtp_sender: str = "accounts@example.test"
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = False
    sms_provider: Literal["development", "twilio"] = "development"
    dev_sms_inbox: str = "sms@example.test"
    twilio_sid: str | None = None
    twilio_token: SecretStr | None = None
    twilio_sender: str | None = None
    trusted_hosts: list[str] = ["localhost", "127.0.0.1", "testserver"]
    cors_origins: list[str] = []
    user_web_dir: Path | None = None
    razorpay_key_id: str | None = None
    razorpay_key_secret: SecretStr | None = None

    @model_validator(mode="after")
    def validate_security(self):
        jwt = self.jwt_secret.get_secret_value()
        otp = self.otp_secret.get_secret_value()
        if min(len(jwt), len(otp)) < 32 or jwt == otp:
            raise ValueError("Configure separate JWT and OTP secrets with at least 32 characters each")
        Fernet(self.tenant_key.get_secret_value().encode())
        if not 1 <= self.tenant_pool_limit <= 100:
            raise ValueError("Tenant pool limit must be between 1 and 100")
        if self.tenant_pool_idle_seconds < 1 or self.access_minutes < 1 or self.refresh_days < 1:
            raise ValueError("Expiry and pool settings must be positive")
        if self.sms_provider == "twilio" and not all(
            (self.twilio_sid, self.twilio_token, self.twilio_sender)
        ):
            raise ValueError("Configure the Twilio SID, token and approved sender")
        if self.app_env == "production" and (
            self.sms_provider != "twilio" or not self.smtp_starttls or not self.mysql_ca
            or "*" in self.trusted_hosts
        ):
            raise ValueError("Production requires live SMS, SMTP STARTTLS, MySQL TLS and explicit hosts")
        return self


@lru_cache
def settings() -> Settings:
    return Settings()
