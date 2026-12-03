"""Export the implemented API schema and a Postman collection."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))

from app.config import Settings
from app.main import create_app
from cryptography.fernet import Fernet

config = Settings(
    app_env="testing", platform_dsn="sqlite+aiosqlite://", catalogue_dsn="sqlite+aiosqlite://",
    jwt_secret="schema-export-only-" + "a" * 32, otp_secret="schema-export-only-" + "b" * 32,
    tenant_key=Fernet.generate_key().decode(),
)
schema = create_app(config).openapi()
output = root / "docs"
(output / "openapi.json").write_text(json.dumps(schema, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def sample(node):
    if "$ref" in node:
        return sample(schema["components"]["schemas"][node["$ref"].split("/")[-1]])
    if "const" in node:
        return node["const"]
    if "default" in node:
        return node["default"]
    if "enum" in node:
        return node["enum"][0]
    if "anyOf" in node:
        return sample(node["anyOf"][0])
    if node.get("type") == "object":
        return {name: sample(fields) for name, fields in node.get("properties", {}).items() if name in node.get("required", [])}
    if node.get("type") == "array":
        return [sample(node.get("items", {}))]
    if node.get("type") in {"integer", "number"}:
        return node.get("minimum", 1)
    if node.get("type") == "boolean":
        return False
    if node.get("format") == "date":
        return "{{expiry_date}}"
    if node.get("format") == "uuid":
        return "{{resource_id}}"
    if node.get("format") == "email":
        return "{{email}}"
    return ""


groups = {}
for path, methods in schema["paths"].items():
    for method, operation in methods.items():
        tag = operation.get("tags", ["API"])[0]
        url = "{{base_url}}" + re.sub(r"\{([^}]+)\}", r"{{\1}}", path)
        header = []
        query = []
        for parameter in operation.get("parameters", []):
            name = parameter["name"]
            if parameter["in"] == "query":
                query.append({"key": name, "value": "{{" + name + "}}", "disabled": not parameter.get("required", False)})
            if parameter["in"] == "header":
                header.append({"key": name, "value": "{{$guid}}" if name == "Idempotency-Key" else ""})
        query_suffix = "&".join(item["key"] + "=" + item["value"] for item in query if not item["disabled"])
        request = {"method": method.upper(), "header": header, "url": {
            "raw": url + ("?" + query_suffix if query_suffix else ""), "host": ["{{base_url}}"],
            "path": url[len("{{base_url}}/"):].split("/"), "query": query,
        }}
        if not operation.get("security"):
            request["auth"] = {"type": "noauth"}
        body = operation.get("requestBody", {}).get("content", {}).get("application/json")
        if body:
            request["body"] = {"mode": "raw", "raw": json.dumps(sample(body["schema"]), indent=2),
                               "options": {"raw": {"language": "json"}}}
        groups.setdefault(tag, []).append({"name": operation["summary"], "request": request})

collection = {
    "info": {"name": "Smart Medical ERP", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
    "auth": {"type": "bearer", "bearer": [{"key": "token", "value": "{{access_token}}", "type": "string"}]},
    "item": [{"name": name, "item": entries} for name, entries in groups.items()],
}
(output / "Smart Medical ERP.postman_collection.json").write_text(json.dumps(collection, indent=2) + "\n", encoding="utf-8")
for name, base_url in (("Local", "http://localhost:8000"), ("Production template", "")):
    environment = {
        "name": f"Smart Medical ERP {name}",
        "values": [{"key": key, "value": value, "enabled": True} for key, value in {
            "base_url": base_url, "access_token": "", "business_id": "", "branch_id": "", "session_id": "",
            "user_id": "", "product_id": "", "batch_id": "", "submission_id": "", "resource_id": "",
            "expiry_date": "", "email": "", "q": "", "code": "",
        }.items()],
    }
    (output / f"{name}.postman_environment.json").write_text(json.dumps(environment, indent=2) + "\n", encoding="utf-8")
