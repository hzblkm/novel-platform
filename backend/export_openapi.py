"""Export the full FastAPI OpenAPI document to contracts/openapi.yaml."""

import json
from pathlib import Path

import yaml

from app.main import app

TARGET = Path(__file__).resolve().parents[1] / "contracts" / "openapi.yaml"


def main() -> None:
    schema = json.loads(json.dumps(app.openapi()))
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(yaml.safe_dump(schema, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print(f"wrote {TARGET} ({len(schema['paths'])} paths)")


if __name__ == "__main__":
    main()
