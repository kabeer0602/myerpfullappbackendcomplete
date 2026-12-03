"""Run the local ERP services on Windows without containers or system services."""
import argparse
import json
import msvcrt
import os
import socket
import subprocess
import sys
from contextlib import contextmanager, suppress
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic, sleep
from urllib.request import urlopen

import pymysql
from cryptography.fernet import Fernet
from redis import Redis
from redis.exceptions import RedisError

from local_runtime import MAILPIT, MYSQL, NODE, REDIS, checksum, prepare

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
ADMIN = ROOT / "apps" / "admin-web"
MOBILE = ROOT / "apps" / "mobile"
RUNTIME = ROOT / ".cache" / "runtime"
HOST = "127.0.0.1"
MYSQL_PORT, REDIS_PORT, SMTP_PORT, INBOX_PORT, API_PORT, ADMIN_PORT = 33386, 16379, 1025, 8025, 8000, 3000
PORTS = {
    "MySQL": MYSQL_PORT, "Redis": REDIS_PORT, "Mailpit SMTP": SMTP_PORT,
    "Mailpit inbox": INBOX_PORT, "FastAPI": API_PORT, "Admin": ADMIN_PORT,
}
HIDDEN = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP


@contextmanager
def launcher_lock(state):
    state.mkdir(parents=True, exist_ok=True)
    with (state / "runner.lock").open("a+b") as handle:
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False
            return
        try:
            yield True
        finally:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)


def local_secrets(state):
    path = state / "secrets.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    values = {
        name: token_urlsafe(32) for name in ("root", "platform", "catalogue", "migrator", "provisioner", "redis", "jwt", "otp")
    }
    values["tenant_key"] = Fernet.generate_key().decode("ascii")
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(values), encoding="utf-8")
    pending.replace(path)
    return values


def load_root_env():
    env_file = ROOT / ".env"
    parsed = {}
    if not env_file.is_file():
        return parsed
    for line in env_file.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        parsed[key.strip()] = value.strip()
    return parsed


def application_env(values):
    def mysql_url(role, database=""):
        return f"mysql+asyncmy://erp_{role}:{values[role]}@{HOST}:{MYSQL_PORT}/{database}?charset=utf8mb4"

    root_env = load_root_env()
    redis = f"redis://:{values['redis']}@{HOST}:{REDIS_PORT}"
    env = {
        **root_env, **os.environ, "APP_ENV": "development", "PLATFORM_DSN": mysql_url("platform", "platform_db"),
        "CATALOGUE_DSN": mysql_url("catalogue", "medicine_master_db"),
        "PROVISIONER_DSN": mysql_url("provisioner"), "TENANT_ACCOUNT_HOST": HOST,
        "JWT_SECRET": values["jwt"], "OTP_SECRET": values["otp"], "TENANT_KEY": values["tenant_key"],
        "REDIS_URL": redis + "/0", "BROKER_URL": redis + "/1",
        "SMTP_HOST": HOST, "SMTP_PORT": str(SMTP_PORT), "SMTP_STARTTLS": "false",
        "SMTP_SENDER": "accounts@example.test", "SMS_PROVIDER": "development", "DEV_SMS_INBOX": "sms@example.test",
        "TRUSTED_HOSTS": json.dumps(["localhost", HOST, "10.0.2.2"]),
        "ERP_API_ORIGIN": f"http://{HOST}:{API_PORT}", "ERP_ADMIN_ORIGIN": f"http://localhost:{ADMIN_PORT}",
        "ERP_ADMIN_SECURE_COOKIE": "false", "NEXT_TELEMETRY_DISABLED": "1", "PYTHONUNBUFFERED": "1",
    }
    for key in ("MYSQL_CA", "SMTP_USERNAME", "SMTP_PASSWORD"):
        env.pop(key, None)
    return env, mysql_url("migrator", "platform_db"), mysql_url("migrator", "medicine_master_db")


def initialize_accounts(values):
    lines = [f"ALTER USER 'root'@'localhost' IDENTIFIED BY '{values['root']}';"]
    for schema in ("platform_db", "medicine_master_db"):
        lines.append(f"CREATE DATABASE IF NOT EXISTS `{schema}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;")
    for role in ("platform", "catalogue", "provisioner", "migrator"):
        lines.append(f"CREATE USER IF NOT EXISTS 'erp_{role}'@'{HOST}' IDENTIFIED BY '{values[role]}';")
    lines.extend([
        rf"GRANT SELECT, INSERT, UPDATE, DELETE ON `platform\_db`.* TO 'erp_platform'@'{HOST}';",
        rf"GRANT SELECT, INSERT, UPDATE, DELETE ON `medicine\_master\_db`.* TO 'erp_catalogue'@'{HOST}';",
        rf"GRANT ALL PRIVILEGES ON `platform\_db`.* TO 'erp_migrator'@'{HOST}';",
        rf"GRANT ALL PRIVILEGES ON `medicine\_master\_db`.* TO 'erp_migrator'@'{HOST}';",
        f"GRANT CREATE USER ON *.* TO 'erp_provisioner'@'{HOST}';",
        rf"GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON `medical\_tenant\_%`.* "
        f"TO 'erp_provisioner'@'{HOST}' WITH GRANT OPTION;",
    ])
    return "\n".join(lines) + "\n"


def check_ports():
    for label, port in PORTS.items():
        with socket.socket() as sock:
            sock.settimeout(0.5)
            if sock.connect_ex((HOST, port)) == 0:
                raise RuntimeError(f"{label} port {port} is already in use")


def http_ready(port, path="/"):
    with urlopen(f"http://{HOST}:{port}{path}", timeout=5) as response:
        return response.status == 200


class Supervisor:
    def __init__(self, state):
        self.logs = state / "logs"
        self.logs.mkdir(parents=True, exist_ok=True)
        self.stop_file = state / "stop.request"
        self.stop_file.unlink(missing_ok=True)
        self.processes = {}

    def log_path(self, name):
        return self.logs / f"{name}.log"

    def start(self, name, command, cwd, env=None):
        with self.log_path(name).open("wb") as log:
            self.processes[name] = subprocess.Popen(
                command, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                creationflags=HIDDEN,
            )

    def run(self, name, command, cwd, env=None):
        with self.log_path(name).open("wb") as log:
            result = subprocess.run(command, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            raise RuntimeError(f"{name} failed. See {self.log_path(name)}")

    def check(self):
        if self.stop_file.exists():
            raise KeyboardInterrupt
        for name, process in self.processes.items():
            if process.poll() is not None:
                raise RuntimeError(f"{name} exited with code {process.returncode}. See {self.log_path(name)}")

    def wait(self, name, ready, timeout=60):
        until = monotonic() + timeout
        while monotonic() < until:
            self.check()
            try:
                if ready():
                    return
            except (OSError, pymysql.MySQLError, RedisError):
                pass
            sleep(0.4)
        raise RuntimeError(f"{name} did not become ready. See {self.log_path(name)}")

    def close(self, mysql, values, redis):
        for name in ("admin", "api", "scheduler", "worker", "mailpit"):
            self.terminate(name)
        if "redis" in self.processes and self.processes["redis"].poll() is None:
            with suppress(RedisError):
                redis.shutdown()
            with suppress(subprocess.TimeoutExpired):
                self.processes["redis"].wait(timeout=6)
        if "mysql" in self.processes and self.processes["mysql"].poll() is None:
            with suppress(OSError, subprocess.TimeoutExpired):
                subprocess.run(
                    [str(mysql.with_name("mysqladmin.exe")), "--no-defaults", "--protocol=TCP",
                     f"--host={HOST}", f"--port={MYSQL_PORT}", "--user=root", "shutdown"],
                    env={**os.environ, "MYSQL_PWD": values["root"]},
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15,
                )
            with suppress(subprocess.TimeoutExpired):
                self.processes["mysql"].wait(timeout=6)
        for name in ("redis", "mysql"):
            self.terminate(name)
        self.stop_file.unlink(missing_ok=True)

    def terminate(self, name):
        process = self.processes.get(name)
        if process and process.poll() is None:
            with suppress(OSError, subprocess.TimeoutExpired):
                subprocess.run(["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
                process.wait(timeout=3)
            if process.poll() is None:
                with suppress(OSError):
                    process.terminate()


def prepare_frontend(supervisor, node, name, project, entry):
    lock_file = project / "package-lock.json"
    lock = checksum(lock_file)
    stamp = RUNTIME / f"{name}-lock.sha256"
    if entry.is_file() and stamp.is_file() and stamp.read_text(encoding="ascii").strip() == lock:
        return
    # A workspace with existing matching dependencies can reuse them on the first run.
    installed = project / "node_modules" / ".package-lock.json"
    if entry.is_file() and installed.is_file():
        expected = json.loads(lock_file.read_text(encoding="utf-8"))["packages"]
        actual = json.loads(installed.read_text(encoding="utf-8"))["packages"]
        matching = all(actual.get(path, {}).get("version") == data.get("version")
                       for path, data in expected.items() if path and not data.get("optional"))
        if matching:
            stamp.write_text(lock + "\n", encoding="ascii")
            return
    print(f"Installing npm packages for {name}", flush=True)
    npm = node.parent / "node_modules" / "npm" / "bin" / "npm-cli.js"
    supervisor.run(f"{name}-install", [str(node), str(npm), "ci", "--no-audit", "--no-fund"], project,
                   {**os.environ, "PATH": str(node.parent) + os.pathsep + os.environ["PATH"],
                    "npm_config_cache": str(RUNTIME / "npm-cache")})
    stamp.write_text(lock + "\n", encoding="ascii")


def prepare_user_web(supervisor, node, state, env):
    expo = MOBILE / "node_modules" / "expo" / "bin" / "cli"
    prepare_frontend(supervisor, node, "mobile", MOBILE, expo)
    output = state / "user-web"
    stamp = state / "user-web.sources"
    sources = [MOBILE / name for name in ("App.tsx", "app.json", "app.config.js", "package-lock.json")]
    sources += sorted(path for directory in ("src", "assets") for path in (MOBILE / directory).rglob("*") if path.is_file())
    razorpay_pub = env.get("EXPO_PUBLIC_RAZORPAY_KEY_ID", "")
    manifest = f"RAZORPAY_KEY_ID={razorpay_pub}\n" + "".join(
        f"{checksum(path)}  {path.relative_to(MOBILE).as_posix()}\n" for path in sources
    )
    if (output / "index.html").is_file() and stamp.is_file() and stamp.read_text(encoding="utf-8") == manifest:
        return output
    print("Building the ERP user app for the browser", flush=True)
    supervisor.run("user-web-build", [str(node), str(expo), "export", "--platform", "web", "--output-dir", str(output)],
                   MOBILE, {**os.environ, "PATH": str(node.parent) + os.pathsep + os.environ["PATH"],
                            "CI": "1", "EXPO_OFFLINE": "1", "EXPO_PUBLIC_API_URL": "",
                            "EXPO_PUBLIC_RAZORPAY_KEY_ID": razorpay_pub})
    if not (output / "index.html").is_file():
        raise RuntimeError(f"The user app build did not create an index page. See {supervisor.log_path('user-web-build')}")
    stamp.write_text(manifest, encoding="utf-8")
    return output


def start(state):
    check_ports()
    values = local_secrets(state)
    env, migrator_platform, migrator_catalogue = application_env(values)
    mysql = prepare(RUNTIME, MYSQL)
    redis_binary = prepare(RUNTIME, REDIS)
    mailpit = prepare(RUNTIME, MAILPIT)
    node = prepare(RUNTIME, NODE)
    supervisor = Supervisor(state)
    redis_client = Redis.from_url(env["REDIS_URL"], socket_connect_timeout=2, socket_timeout=3)
    init_file = state / "mysql-startup.sql"
    try:
        next_cli = ADMIN / "node_modules" / "next" / "dist" / "bin" / "next"
        prepare_frontend(supervisor, node, "admin", ADMIN, next_cli)
        user_web = prepare_user_web(supervisor, node, state, env)
        mysql_data = state / "mysql"
        mysql_data.mkdir(exist_ok=True)
        mysql_options = [str(mysql), "--no-defaults", "--console",
                         f"--basedir={mysql.parent.parent}", f"--datadir={mysql_data}"]
        if not (mysql_data / "mysql").is_dir():
            print("Initializing the local MySQL database", flush=True)
            supervisor.run("mysql-init", [*mysql_options, "--initialize-insecure"], state)
        init_file.write_text(initialize_accounts(values), encoding="ascii")
        supervisor.start("mysql", [*mysql_options, f"--bind-address={HOST}", f"--port={MYSQL_PORT}",
                                   "--mysqlx=OFF", "--partial-revokes=OFF", f"--init-file={init_file}"], state)

        def mysql_ready():
            with pymysql.connect(host=HOST, port=MYSQL_PORT, user="root", password=values["root"],
                                 database="platform_db", connect_timeout=2):
                return True

        supervisor.wait("mysql", mysql_ready)
        init_file.unlink(missing_ok=True)
        for schema in ("platform", "catalogue"):
            supervisor.run(
                f"migrate-{schema}", [sys.executable, "-m", "app.database.migrate", schema], BACKEND,
                {**env, "PLATFORM_DSN": migrator_platform, "CATALOGUE_DSN": migrator_catalogue},
            )
        supervisor.run("migrate-tenant", [sys.executable, "-m", "app.database.migrate", "tenant"], BACKEND, env)

        redis_data = state / "redis"
        redis_data.mkdir(exist_ok=True)
        (redis_data / "redis.conf").write_text(
            f"bind {HOST}\nport {REDIS_PORT}\nprotected-mode yes\nappendonly yes\nrequirepass {values['redis']}\n",
            encoding="ascii",
        )
        supervisor.start("redis", [str(redis_binary), "redis.conf"], redis_data)
        supervisor.wait("redis", redis_client.ping)
        supervisor.start("mailpit", [str(mailpit), "--listen", f"{HOST}:{INBOX_PORT}", "--smtp",
                                     f"{HOST}:{SMTP_PORT}", "--database", str(state / "mailpit.db")], state)
        supervisor.wait("mailpit", lambda: http_ready(INBOX_PORT))
        supervisor.start("api", [sys.executable, "-m", "uvicorn", "app.main:create_app", "--factory",
                                 "--host", HOST, "--port", str(API_PORT), "--no-proxy-headers"], BACKEND,
                         {**{key: value for key, value in env.items() if key != "PROVISIONER_DSN"},
                          "USER_WEB_DIR": str(user_web)})
        supervisor.wait("api", lambda: http_ready(API_PORT, "/health/ready"))
        supervisor.wait("api", lambda: http_ready(API_PORT))
        celery = [sys.executable, "-m", "celery", "-A", "app.workers.tasks:celery"]
        supervisor.start("worker", [*celery, "worker", "--pool=solo", "--concurrency=1",
                                    "-Q", "provisioning,catalogue", "--loglevel=INFO"], BACKEND, env)
        supervisor.start("scheduler", [*celery, "beat", "--schedule", str(state / "celerybeat"),
                                       "--loglevel=INFO"], BACKEND, env)
        admin_env = {**os.environ, "PATH": str(node.parent) + os.pathsep + os.environ["PATH"],
                     **{key: env[key] for key in ("ERP_API_ORIGIN", "ERP_ADMIN_ORIGIN",
                                                 "ERP_ADMIN_SECURE_COOKIE", "NEXT_TELEMETRY_DISABLED")}}
        supervisor.start("admin", [str(node), str(next_cli), "dev", "--webpack",
                                   "--hostname", HOST, "--port", str(ADMIN_PORT)], ADMIN, admin_env)
        supervisor.wait("admin", lambda: http_ready(ADMIN_PORT), timeout=180)
        print(f"ERP user app    http://localhost:{API_PORT}\n"
              f"API documentation http://localhost:{API_PORT}/docs\n"
              f"OTP inbox       http://localhost:{INBOX_PORT}\n"
              f"Admin           http://localhost:{ADMIN_PORT}\n"
              f"Logs            {supervisor.logs}\n"
              "Press Ctrl+C to stop.", flush=True)
        while True:
            supervisor.check()
            sleep(1)
    finally:
        try:
            supervisor.close(mysql, values, redis_client)
        finally:
            init_file.unlink(missing_ok=True)


def _stop_orphans(state):
    secrets_path = state / "secrets.json"
    if secrets_path.is_file():
        values = json.loads(secrets_path.read_text(encoding="utf-8"))
        with suppress(Exception):
            mysql = prepare(RUNTIME, MYSQL)
            subprocess.run(
                [str(mysql.with_name("mysqladmin.exe")), "--no-defaults", "--protocol=TCP",
                 f"--host={HOST}", f"--port={MYSQL_PORT}", "--user=root", "shutdown"],
                env={**os.environ, "MYSQL_PWD": values["root"]},
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8,
            )
        with suppress(Exception):
            Redis.from_url(f"redis://:{values['redis']}@{HOST}:{REDIS_PORT}/0", socket_connect_timeout=1, socket_timeout=2).shutdown()

    ports = ",".join(str(p) for p in PORTS.values())
    ps = (
        f"$p = Get-NetTCPConnection -LocalPort {ports} -State Listen -ErrorAction SilentlyContinue | "
        f"Select-Object -ExpandProperty OwningProcess -Unique; "
        f"foreach ($id in $p) {{ "
        f"$proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$id\" -ErrorAction SilentlyContinue; "
        f"if ($proc -and ($proc.ExecutablePath -like '*erp*' -or $proc.CommandLine -like '*erp*' -or $proc.CommandLine -like '*local_erp*')) {{ "
        f"Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }} }}"
    )
    with suppress(Exception):
        subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)


def _ports_busy():
    for port in PORTS.values():
        with socket.socket() as sock:
            sock.settimeout(0.2)
            if sock.connect_ex((HOST, port)) == 0:
                return True
    return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=ROOT / ".erp-local")
    parser.add_argument("action", choices=("start", "stop", "assign-admin"))
    parser.add_argument("email", nargs="?")
    args = parser.parse_args()
    state = args.data_dir.resolve()
    if args.action == "assign-admin":
        if not args.email:
            parser.error("assign-admin needs the verified account email")
        if not (state / "secrets.json").is_file():
            parser.error("Start the local ERP before assigning the administrator")
        env, _, _ = application_env(local_secrets(state))
        return subprocess.call([sys.executable, "-m", "app.manage", "assign-admin", args.email], cwd=BACKEND, env=env)
    try:
        if args.action == "stop":
            with launcher_lock(state) as available:
                if not available:
                    (state / "stop.request").touch()
            deadline = monotonic() + 15
            while monotonic() < deadline and _ports_busy():
                with launcher_lock(state) as available:
                    if available:
                        break
                sleep(0.3)
            if _ports_busy():
                _stop_orphans(state)
                sleep(0.5)
            print("The local ERP is stopped.")
            return 0
        with launcher_lock(state) as available:
            if not available:
                raise RuntimeError("The local ERP launcher is already running")
            start(state)
    except KeyboardInterrupt:
        print("Local ERP stopped.", flush=True)
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"Local ERP: {error}", file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
