"""Pinned portable executables used by the Windows development launcher."""
import hashlib
import subprocess
from dataclasses import dataclass
from pathlib import Path
from zipfile import ZipFile


@dataclass(frozen=True)
class Archive:
    filename: str
    url: str
    sha256: str
    destination: str
    executable: str


MYSQL = Archive(
    "mysql.zip", "https://cdn.mysql.com/Downloads/MySQL-8.4/mysql-8.4.13-winx64.zip",
    "e9cd98b1d23f122987b1afca26ad942efec5891481103d48ae3cde237fa3ea54",
    "", "mysql-8.4.13-winx64/bin/mysqld.exe",
)
REDIS = Archive(
    "redis-8.12.0.zip",
    "https://github.com/redis-windows/redis-windows/releases/download/8.12.0/Redis-8.12.0-Windows-x64-msys2.zip",
    "867e67057399f016ca836379cfffba4f7ba6aeb410227f85c465071235f83140",
    "", "Redis-8.12.0-Windows-x64-msys2/redis-server.exe",
)
MAILPIT = Archive(
    "mailpit-1.34.0.zip", "https://github.com/axllent/mailpit/releases/download/v1.34.0/mailpit-windows-amd64.zip",
    "8f080d41374bf22686606374a0a483c8563c1bf29ae078179792392ff8c911d7",
    "mailpit-1.34.0", "mailpit.exe",
)
NODE = Archive(
    "node-v24.22.3-win-x64.zip", "https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip",
    "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f",
    "", "node-v24.22.3-win-x64/node.exe",
)


def checksum(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prepare(directory: Path, release: Archive) -> Path:
    destination = directory / release.destination
    executable = destination / release.executable
    stamp = directory / f"{release.filename}.ready"
    if executable.is_file() and stamp.is_file():
        if stamp.read_text(encoding="ascii").strip() == release.sha256:
            return executable
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / release.filename
    if not archive.is_file() or checksum(archive) != release.sha256:
        pending = archive.with_suffix(".part")
        print(f"Downloading {release.filename}", flush=True)
        subprocess.run(
            ["curl.exe", "--fail", "--location", "--retry", "2", "--silent", "--show-error",
             "--output", str(pending), release.url], check=True,
        )
        if checksum(pending) != release.sha256:
            raise RuntimeError(f"SHA-256 verification failed for {release.filename}")
        pending.replace(archive)
    # Reuse the previously verified workspace MySQL extraction when its companion tools are present.
    if release != MYSQL or not (
        executable.is_file()
        and executable.with_name("mysqladmin.exe").is_file()
        and (executable.parent.parent / "share").is_dir()
    ):
        print(f"Extracting {release.filename}", flush=True)
        with ZipFile(archive) as package:
            package.extractall(destination)
    if not executable.is_file():
        raise RuntimeError(f"Missing executable in {release.filename}: {release.executable}")
    stamp.write_text(release.sha256 + "\n", encoding="ascii")
    return executable
