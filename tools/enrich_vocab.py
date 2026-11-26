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
  "ex_fr": "<nouvel exemple court et naturel>", "ex_zh": "<traduction chinoise de l'exemple>", "cefr": "<A1|A2|B1|B2|C1|C2>",
  "cat": "<une seule catégorie parmi : vocab | colloc | pattern | slang | term | interj | grammar>"}]

Catégories :
- vocab : un mot isolé du vocabulaire courant (nom, verbe, adjectif, adverbe), ex. « courir », « un devis »
- colloc : une collocation ou locution verbale/nominale de plusieurs mots, ex. « faire son make-up », « trouver une solution »
- pattern : une structure de phrase réutilisable, ex. « il faut que + subjonctif », « ça veut dire que »
- slang : un mot ou une tournure familière / argotique, ex. « hyper », « bosser », « stone »
- term : un mot technique, un nom propre ou un emprunt étranger, ex. « le bord-côte », « behind the scene »
- interj : une interjection ou un marqueur de discours, ex. « allez », « bah », « du coup »
- grammar : un point de grammaire (mode, temps, accord), ex. « il semblerait que + subjonctif »

"""


def main():
    slug = sys.argv[1]
    path = me.ROOT / "data" / f"{slug}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    seen = {}
    for s in data["sentences"]:
        for w in s["words"]:
            w["lemma"] = w.get("lemma") or w["w"]
            seen.setdefault(w["lemma"].lower(), (w["lemma"], s["fr"]))
    keys = list(seen)
    cache = me.ROOT / ".cache" / slug
    cache.mkdir(parents=True, exist_ok=True)
    info = {}
    for off in range(0, len(keys), BATCH):
        part = keys[off:off + BATCH]
        cfile = cache / f"vocab2-{off}.json"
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
                    time.sleep(me.backoff(e, attempt))
            else:
                sys.exit(f"batch {off} failed; re-run to resume")
            cfile.write_text(json.dumps(out, ensure_ascii=False))
        for k, item in zip(part, json.loads(cfile.read_text())):
            info[k] = {f: item.get(f, "") for f in ("ipa", "def", "ex_fr", "ex_zh", "cefr", "cat")}
        print(f"  {min(off + BATCH, len(keys))}/{len(keys)}", flush=True)
    for s in data["sentences"]:
        for w in s["words"]:
            w.update(info[w["lemma"].lower()])
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"done: {len(keys)} lemmas")


if __name__ == "__main__":
    main()
