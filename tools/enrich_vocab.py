#!/usr/bin/env python3
"""Add ipa / French definition / example / CEFR to every vocab item of an episode.

usage: enrich_vocab.py SLUG     (same LLM env as make_episode.py)
"""
import json, sys, time
from pathlib import Path
import make_episode as me

BATCH = 60
PROMPT = """Pour chaque expression française ci-dessous (lemme, avec la phrase où elle apparaît), donne une fiche de dictionnaire pour apprenants chinois.
Réponds uniquement en JSON, même ordre, même nombre d'éléments :
[{"lemma": "...", "ipa": "<API sans slashes>", "def": "<définition courte en français simple>",
  "ex_fr": "<nouvel exemple court et naturel>", "ex_zh": "<traduction chinoise de l'exemple>", "cefr": "<A1|A2|B1|B2|C1|C2>"}]

"""


def main():
    slug = sys.argv[1]
    path = me.ROOT / "data" / f"{slug}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    seen = {}
    for s in data["sentences"]:
        for w in s["words"]:
            seen.setdefault(w["lemma"].lower(), (w["lemma"], s["fr"]))
    keys = list(seen)
    cache = me.ROOT / ".cache" / slug
    cache.mkdir(parents=True, exist_ok=True)
    info = {}
    for off in range(0, len(keys), BATCH):
        part = keys[off:off + BATCH]
        cfile = cache / f"vocab-{off}.json"
        if not cfile.exists():
            listing = "\n".join(f"- {seen[k][0]} | {seen[k][1]}" for k in part)
            for attempt in range(12):
                try:
                    out = me.llm(PROMPT + listing)
                    assert len(out) == len(part), f"got {len(out)} items, expected {len(part)}"
                    break
                except Exception as e:
                    print(f"  batch {off} failed ({e}), retry {attempt + 1}", flush=True)
                    if "HTTP Error" in str(e):
                        me.MODELS.append(me.MODELS.pop(0))
                    time.sleep(3)
            else:
                sys.exit(f"batch {off} failed; re-run to resume")
            cfile.write_text(json.dumps(out, ensure_ascii=False))
        for k, item in zip(part, json.loads(cfile.read_text())):
            info[k] = {f: item.get(f, "") for f in ("ipa", "def", "ex_fr", "ex_zh", "cefr")}
        print(f"  {min(off + BATCH, len(keys))}/{len(keys)}", flush=True)
    for s in data["sentences"]:
        for w in s["words"]:
            w.update(info[w["lemma"].lower()])
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"done: {len(keys)} lemmas")


if __name__ == "__main__":
    main()
