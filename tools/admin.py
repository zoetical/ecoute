#!/usr/bin/env python3
"""Admin for the account database (D1). Add --local to target the local dev database.

  admin.py codes 20 [--days 365]     generate redemption codes (default: permanent); plaintext -> codes.local.csv
  admin.py users                     list users
  admin.py reset USERNAME NEWPASS    reset a user's password (and log them out everywhere)
  admin.py grant USERNAME DAYS|forever
"""
import base64, hashlib, json, secrets, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PERMANENT = 4102444800000
args = [a for a in sys.argv[1:] if a != "--local"]
where = "--local" if "--local" in sys.argv else "--remote"
q = lambda s: "'" + str(s).replace("'", "''") + "'"


def sql(command):
    out = subprocess.run(["npx", "wrangler", "d1", "execute", "ecoute-db", where, "--json", "--command", command],
                         cwd=ROOT, capture_output=True, text=True)
    if out.returncode:
        sys.exit(out.stderr or out.stdout)
    return json.loads(out.stdout)[0]["results"]


def find_user(name):
    rows = sql(f"SELECT id FROM users WHERE username = {q(name)} OR phone = {q(name)} OR email = {q(name)}")
    if not rows:
        sys.exit(f"no such user: {name}")
    return rows[0]["id"]


cmd = args[0] if args else ""
if cmd == "codes":
    n = int(args[1]) if len(args) > 1 and args[1].isdigit() else 10
    days = int(args[args.index("--days") + 1]) if "--days" in args else None
    codes = ["EC-" + "".join(secrets.choice(ALPHABET) for _ in range(8)) for _ in range(n)]
    now = int(time.time() * 1000)
    values = ",".join(f"('{hashlib.sha256(c.encode()).hexdigest()}', {days if days else 'NULL'}, {now})" for c in codes)
    sql(f"INSERT INTO codes (hash, days, created_at) VALUES {values}")
    with open(ROOT / "codes.local.csv", "a") as f:
        for c in codes:
            f.write(f"{c},{days or 'forever'}\n")
            print(c)
elif cmd == "users":
    for u in sql("SELECT username, phone, email, access_until, created_at FROM users ORDER BY id"):
        acc = "forever" if u["access_until"] >= PERMANENT else time.strftime("%Y-%m-%d", time.localtime(u["access_until"] / 1000)) if u["access_until"] else "-"
        print(f'{u["username"]:<20} {u["phone"] or "-":<15} {u["email"] or "-":<28} access:{acc:<11} joined:{time.strftime("%Y-%m-%d", time.localtime(u["created_at"] / 1000))}')
elif cmd == "reset" and len(args) == 3:
    uid = find_user(args[1])
    salt, it = secrets.token_bytes(16), 30000
    dk = hashlib.pbkdf2_hmac("sha256", args[2].encode(), salt, it, 32)
    pw = f"pbkdf2${it}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"
    sql(f"UPDATE users SET pw = {q(pw)} WHERE id = {uid}; DELETE FROM sessions WHERE user_id = {uid}")
    print("password reset")
elif cmd == "grant" and len(args) == 3:
    uid = find_user(args[1])
    until = PERMANENT if args[2] == "forever" else int((time.time() + int(args[2]) * 86400) * 1000)
    sql(f"UPDATE users SET access_until = {until} WHERE id = {uid}")
    print("granted")
else:
    sys.exit(__doc__)
