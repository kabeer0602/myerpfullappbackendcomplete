"""Create a local Compose environment file with freshly generated secrets."""
from pathlib import Path
from secrets import token_urlsafe

from cryptography.fernet import Fernet

root = Path(__file__).resolve().parents[1]
passwords = {
    key: token_urlsafe(42)
    for key in (
        "MYSQL_ROOT_PASSWORD", "PLATFORM_DB_PASSWORD", "CATALOGUE_DB_PASSWORD",
        "MIGRATOR_DB_PASSWORD", "PROVISIONER_DB_PASSWORD", "JWT_SECRET", "OTP_SECRET",
    )
}
passwords["TENANT_KEY"] = Fernet.generate_key().decode()
with (root / ".env").open("x", encoding="utf-8", newline="\n") as output:
    for line in (root / ".env.example").read_text(encoding="utf-8").splitlines():
        key = line.partition("=")[0]
        output.write(f"{key}={passwords[key]}\n" if key in passwords else line + "\n")
print("Created local .env")
