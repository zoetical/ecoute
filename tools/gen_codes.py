#!/usr/bin/env python3
"""Generate redemption codes. usage: gen_codes.py 20
Plain codes are appended to codes.local.csv (gitignored); only SHA-256 hashes go to data/codes.json."""
import hashlib, json, secrets, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
n = int(sys.argv[1]) if len(sys.argv) > 1 else 10

path = ROOT / "data" / "codes.json"
hashes = json.loads(path.read_text()) if path.exists() else []
with open(ROOT / "codes.local.csv", "a") as f:
    for _ in range(n):
        code = "EC-" + "".join(secrets.choice(ALPHABET) for _ in range(8))
        hashes.append(hashlib.sha256(code.encode()).hexdigest())
        f.write(code + "\n")
        print(code)
path.write_text(json.dumps(hashes, indent=0))
