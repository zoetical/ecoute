#!/usr/bin/env python3
"""Split a long episode into parts (chapters) by topic.

usage: make_parts.py SLUG                 # ask the LLM (same env as make_episode.py)
       make_parts.py SLUG --file p.json   # apply hand-written parts: [{"first": 0, "title": "健身房"}, {"first": 52, "title": "咖啡机广告", "ad": true}, ...]

Writes "parts": [{"title", "a", "b", "start", "end", "ad"?}] into data/<slug>.json and data/episodes.json.
a / b are sentence indexes (inclusive).
"""
import argparse, json, sys, time
import make_episode as me

PROMPT = """Voici les phrases numérotées d'un vlog en français (index, [minutes:secondes], texte).
Découpe la vidéo en parties qui se suivent, selon les changements de sujet ou de lieu, pour que des apprenants chinois puissent la regarder partie par partie.
- Chaque partie dure idéalement 4 à 8 minutes (jamais moins de 2 minutes, sauf une publicité).
- Si une partie est un placement de produit ou une publicité sponsorisée, mets-la à part avec "ad": true.
- "title" : un titre court en chinois simplifié (4 à 10 caractères) qui dit de quoi parle la partie, ex. 健身房训练 / 逛超市 / 整理衣柜.
- "first" : l'index de la première phrase de la partie. La première partie commence à 0.

Réponds uniquement en JSON : [{"first": 0, "title": "...", "ad": false}, ...]

Phrases :
"""


def build(spec, S):
    spec = sorted(spec, key=lambda p: int(p["first"]))
    assert spec and int(spec[0]["first"]) == 0, "first part must start at sentence 0"
    parts = []
    for k, p in enumerate(spec):
        a = int(p["first"])
        b = int(spec[k + 1]["first"]) - 1 if k + 1 < len(spec) else len(S) - 1
        assert a <= b, f"empty part at {a}"
        parts.append({"title": p["title"].strip(), "a": a, "b": b,
                      "start": S[a]["start"], "end": S[b]["end"], **({"ad": True} if p.get("ad") else {})})
    return parts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug")
    ap.add_argument("--file")
    a = ap.parse_args()
    path = me.ROOT / "data" / f"{a.slug}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    S = data["sentences"]
    if a.file:
        parts = build(json.load(open(a.file, encoding="utf-8")), S)
    else:
        listing = "\n".join(f"{s['i']}\t[{int(s['start']) // 60:02d}:{int(s['start']) % 60:02d}]\t{s['fr']}" for s in S)
        for attempt in range(8):
            try:
                parts = build(me.llm(PROMPT + listing), S)
                break
            except Exception as e:
                print(f"  failed ({e}), retry {attempt + 1}", flush=True)
                if "HTTP Error" in str(e):
                    me.MODELS.append(me.MODELS.pop(0))
                time.sleep(me.backoff(e, attempt))
        else:
            sys.exit("parts failed; re-run, or write them by hand and use --file")
    data["parts"] = parts
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    idx_path = me.ROOT / "data" / "episodes.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    for e in idx:
        if e["slug"] == a.slug:
            e["parts"] = parts
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1), encoding="utf-8")
    for k, p in enumerate(parts, 1):
        print(f"{k}. {p['title']}{' [广告]' if p.get('ad') else ''}  #{p['a']}–#{p['b']}  {(p['end'] - p['start']) / 60:.1f} 分钟")


if __name__ == "__main__":
    main()
