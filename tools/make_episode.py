#!/usr/bin/env python3
"""Build one episode from a video + SRT.

usage: make_episode.py VIDEO SRT --slug elsa-album --title "Créer un album photo" [--free] [--no-llm]

Output: data/<slug>.json, media/<slug>/{video.mp4,cover.jpg}, data/episodes.json updated.
Needs GOOGLE_API_KEY (Gemini) unless --no-llm.
"""
import argparse, json, os, re, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Free tier quota is per model per day, so rotate to the next model on 429/503.
MODELS = os.environ.get("GEMINI_MODELS", "gemini-3.8-flash,gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite").split(",")
CHUNK = 80
TAG = re.compile(r"\s*\[[^\]]{0,40}\]\s*|\s*[（(]\s*(?:musique|music|rires?|applaudissements|音乐|唱歌|笑声|掌声|歌声)[^）)]*[）)]\s*", re.I)

PROMPT = """Tu prépares du matériel d'écoute intensive pour des apprenants chinois de français.
Voici des sous-titres numérotés (index, texte). Ils peuvent être fragmentés ou mal ponctués.

Tâche :
1. Regroupe les sous-titres consécutifs en phrases (une phrase = 1 à 4 sous-titres, 25 mots maximum).
   Si la personne enchaîne sans s'arrêter, coupe aux virgules ou aux pauses naturelles, même au milieu d'une phrase grammaticale.
   Chaque sous-titre doit appartenir à exactement une phrase, dans l'ordre, sans trou.
2. Corrige orthographe/ponctuation/majuscules du français sans changer les mots prononcés.
   Les sous-titres automatiques contiennent parfois des mots mal reconnus : corrige-les quand le contexte ou le titre de la vidéo le montre clairement.
   Écris les abréviations usuelles comme à l'écrit : « etc. » et non « et cetera ».
3. Traduis chaque phrase en chinois simplifié naturel.
4. Pour chaque phrase, choisis 0 à 3 mots ou expressions utiles (niveau B1-C1, pas les mots basiques).
   "w" doit être recopié EXACTEMENT tel qu'il apparaît dans "fr".

Réponds uniquement en JSON :
[{"first": <index du premier sous-titre>, "last": <index du dernier>, "fr": "...", "zh": "...",
  "words": [{"w": "...", "lemma": "...", "pos": "n.m./n.f./v./adj./adv./loc.", "zh": "..."}]}]

Sous-titres :
"""

MAX_WORDS = 30
SPLIT_PROMPT = """Tu prépares du matériel d'écoute intensive pour des apprenants chinois de français (vidéo : « {title} »).
Les phrases ci-dessous sont trop longues pour être écoutées phrase par phrase.
Découpe chacune en morceaux de 8 à 25 mots, aux virgules ou aux pauses naturelles (même au milieu d'une phrase grammaticale).
Chaque morceau = des sous-titres consécutifs de cette phrase, dans l'ordre, sans trou ni chevauchement ; le premier commence au premier sous-titre de la phrase, le dernier finit au dernier.
Pour chaque morceau : le texte français corrigé, sa traduction en chinois simplifié naturel, et 0 à 2 mots utiles (niveau B1-C1, "w" recopié EXACTEMENT tel qu'il apparaît dans "fr").

Réponds uniquement en JSON, tous les morceaux de toutes les phrases dans l'ordre :
[{"phrase": <numéro de la phrase>, "first": <index du premier sous-titre>, "last": <index du dernier>, "fr": "...", "zh": "...",
  "words": [{"w": "...", "lemma": "...", "pos": "n.m./n.f./v./adj./adv./loc.", "zh": "..."}]}]

"""

META_PROMPT = """Voici le début de la transcription d'une vidéo en français. Réponds en JSON :
{"title_zh": "<titre chinois court>", "desc": "<une phrase en chinois décrivant le contenu et ce qu'on y apprend>", "level": "<A2|B1|B2|C1>",
 "topic": "<sujet en 2 à 4 caractères chinois, ex. 穿搭 / 旅行 / 探店 / 美食 / 日常生活 / 观点表达>"}

"""


def ts(s):
    h, m, rest = s.strip().split(":")
    sec, ms = re.split("[,.]", rest)
    return int(h) * 3600 + int(m) * 60 + int(sec) + int(ms) / 1000


def parse_srt(path):
    cues = []
    for block in re.split(r"\n\s*\n", Path(path).read_text(encoding="utf-8-sig").strip()):
        lines = [l for l in block.splitlines() if l.strip()]
        i = next((k for k, l in enumerate(lines) if "-->" in l), None)
        if i is None:
            continue
        a, b = lines[i].split("-->")
        text = re.sub(r"<[^>]+>", "", " ".join(lines[i + 1:])).strip()
        if text:
            cues.append({"start": ts(a), "end": ts(b.split()[0]), "text": text})
    return cues


def gemini(prompt):
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
    }).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODELS[0]}:generateContent",
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GOOGLE_API_KEY"]},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        out = json.load(r)
    return json.loads(out["candidates"][0]["content"]["parts"][0]["text"])


def kimi(prompt):
    body = json.dumps({
        "model": os.environ.get("KIMI_MODEL", "kimi-k3"),
        "messages": [{"role": "user", "content": prompt + '\n\nEnveloppe la réponse dans un objet JSON : {"result": <réponse>}'}],
        "response_format": {"type": "json_object"},
    }).encode()
    req = urllib.request.Request("https://api.moonshot.cn/v1/chat/completions", data=body,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["KIMI_API_KEY"]})
    with urllib.request.urlopen(req, timeout=300) as r:
        out = json.load(r)
    return json.loads(out["choices"][0]["message"]["content"])["result"]


def backoff(e, attempt):
    """Seconds to wait: overloaded (503) / rate-limited (429) models need longer than a bad answer."""
    return min(60, 10 * (attempt + 1)) if any(c in str(e) for c in ("503", "429")) else 3


def llm(prompt):
    return kimi(prompt) if os.environ.get("LLM") == "kimi" else gemini(prompt)


def split_long(part, cues, title):
    """Run-on speakers get merged into very long sentences; re-split those in one small request."""
    long = [p for p in part if len(p["fr"].split()) > MAX_WORDS and p["_c"][1] > p["_c"][0]]
    if not long:
        return part
    listing = "\n\n".join(f"Phrase {n} (sous-titres {p['_c'][0]} à {p['_c'][1]}) : {p['fr']}\n"
                          + "\n".join(f"{k}\t{cues[k]['text']}" for k in range(p["_c"][0], p["_c"][1] + 1))
                          for n, p in enumerate(long))
    for attempt in range(4):
        try:
            out = llm(SPLIT_PROMPT.replace("{title}", title) + listing)
            pieces = {}
            for n, p in enumerate(long):
                a0, a1 = p["_c"]
                gs = [g for g in out if int(g["phrase"]) == n]
                res, expect = [], a0
                for k, g in enumerate(gs):
                    last = a1 if k == len(gs) - 1 else min(int(g["last"]), a1)
                    if last < expect:
                        continue
                    words = [{**w, "lemma": w.get("lemma") or w["w"]} for w in g.get("words", [])
                             if w.get("w") and w["w"].lower() in g["fr"].lower()]
                    res.append({"start": cues[expect]["start"], "end": cues[last]["end"],
                                "fr": g["fr"], "zh": g["zh"], "words": words, "_c": [expect, last]})
                    expect = last + 1
                assert res and expect == a1 + 1, f"phrase {n} not fully covered"
                pieces[id(p)] = res
            break
        except Exception as e:
            print(f"  split failed ({e}), retry {attempt + 1}", flush=True)
            if "HTTP Error" in str(e):
                MODELS.append(MODELS.pop(0))
            time.sleep(backoff(e, attempt))
    else:
        return part   # keep the long sentences rather than fail the episode
    out = [q for p in part for q in pieces.get(id(p), [p])]
    print(f"  split {len(long)} long sentences -> {len(out) - len(part) + len(long)}", flush=True)
    return out


def build_sentences(cues, use_llm, cache, title=""):
    if not use_llm:
        return [{"start": c["start"], "end": c["end"], "fr": c["text"], "zh": "", "words": []} for c in cues]
    sentences = []
    for off in range(0, len(cues), CHUNK):
        chunk = cues[off:off + CHUNK]
        listing = "\n".join(f"{off + k}\t{c['text']}" for k, c in enumerate(chunk))
        cfile = cache / f"{off}.json"   # finished chunks are cached so a failed run can resume
        if cfile.exists():
            sentences += json.loads(cfile.read_text())
            continue
        for attempt in range(12):
            try:
                part, expect, end = [], off, off + len(chunk)
                groups = llm(PROMPT.replace("Sous-titres :", f"Titre de la vidéo : {title}\n\nSous-titres :") + listing)
                for n, g in enumerate(groups):
                    # trust only the "last" boundary; tolerate off-by-one drift on auto-captions
                    first, last = expect, min(int(g["last"]), end - 1)
                    if n == len(groups) - 1:
                        last = end - 1
                    assert abs(int(g["first"]) - first) <= 2, f"group {g['first']}-{g['last']} too far from {expect}"
                    if last < first:
                        continue
                    expect = last + 1
                    words = [{**w, "lemma": w.get("lemma") or w["w"]} for w in g.get("words", [])
                             if w.get("w") and w["w"].lower() in g["fr"].lower()]
                    part.append({"start": cues[first]["start"], "end": cues[last]["end"],
                                 "fr": g["fr"], "zh": g["zh"], "words": words, "_c": [first, last]})
                assert expect == end, f"dropped cues from {expect}"
                break
            except Exception as e:
                print(f"  chunk at {off} failed ({e}), retry {attempt + 1}", flush=True)
                if "HTTP Error" in str(e):
                    MODELS.append(MODELS.pop(0))
                    print(f"  switching to {MODELS[0]}", flush=True)
                    time.sleep(backoff(e, attempt))
        else:
            sys.exit(f"chunk at cue {off} failed 12 times; re-run to resume")
        part = split_long(part, cues, title)
        cache.mkdir(parents=True, exist_ok=True)
        cfile.write_text(json.dumps(part, ensure_ascii=False))
        sentences += part
        print(f"  sentences: {len(sentences)} (cues {expect}/{len(cues)})", flush=True)
    return sentences


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("srt")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--free", action="store_true")
    ap.add_argument("--creator", default="", help="channel / vlogger name")
    ap.add_argument("--topic", default="", help="override the LLM topic, e.g. 穿搭")
    ap.add_argument("--no-llm", action="store_true")
    ap.add_argument("--copy", action="store_true", help="copy video as-is instead of transcoding to 720p")
    a = ap.parse_args()

    cues = parse_srt(a.srt)
    print(f"{len(cues)} cues")
    sentences = build_sentences(cues, not a.no_llm, ROOT / '.cache' / a.slug, a.title)
    # drop caption sound tags like [Musique] / [音乐]
    for s in sentences:
        s.pop("_c", None)
        s["fr"], s["zh"] = TAG.sub(" ", s["fr"]).strip(), TAG.sub("", s["zh"]).strip()
    sentences = [s for s in sentences if s["fr"]]
    for i, s in enumerate(sentences):
        s["i"] = i
        s["start"], s["end"] = round(s["start"], 2), round(s["end"], 2)

    meta = {"title_zh": "", "desc": "", "level": "", "topic": ""}
    if not a.no_llm:
        for attempt in range(6):
            try:
                meta.update(llm(META_PROMPT + " ".join(s["fr"] for s in sentences[:40])))
                break
            except Exception as e:
                print(f"  meta failed ({e}), retry {attempt + 1}", flush=True)
                MODELS.append(MODELS.pop(0))
                time.sleep(3)

    media = ROOT / "media" / a.slug
    media.mkdir(parents=True, exist_ok=True)
    vcodec = ["-c", "copy"] if a.copy else ["-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-crf", "26",
                                            "-preset", "fast", "-c:a", "aac", "-b:a", "96k"]
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", a.video, *vcodec,
                    "-movflags", "+faststart", str(media / "video.mp4")], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "3", "-i", a.video, "-frames:v", "1",
                    "-vf", "scale=640:-2", str(media / "cover.jpg")], check=True)

    if a.topic:
        meta["topic"] = a.topic
    ep = {"slug": a.slug, "title": a.title, **meta, "creator": a.creator, "free": a.free,
          "duration": round(sentences[-1]["end"]), "count": len(sentences),
          "video": f"media/{a.slug}/video.mp4", "cover": f"media/{a.slug}/cover.jpg"}
    (ROOT / "data" / f"{a.slug}.json").write_text(
        json.dumps({**ep, "sentences": sentences}, ensure_ascii=False, indent=1), encoding="utf-8")

    idx_path = ROOT / "data" / "episodes.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8")) if idx_path.exists() else []
    idx = [e for e in idx if e["slug"] != a.slug] + [ep]
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"done: data/{a.slug}.json ({len(sentences)} sentences)")


if __name__ == "__main__":
    main()
