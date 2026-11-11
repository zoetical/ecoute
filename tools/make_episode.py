#!/usr/bin/env python3
"""Build one episode from a video + SRT.

usage: make_episode.py VIDEO SRT --slug elsa-album --title "Créer un album photo" [--free] [--no-llm]

Output: data/<slug>.json, media/<slug>/{video.mp4,cover.jpg}, data/episodes.json updated.
Needs GOOGLE_API_KEY (Gemini) unless --no-llm.
"""
import argparse, json, os, re, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
CHUNK = 60

PROMPT = """Tu prépares du matériel d'écoute intensive pour des apprenants chinois de français.
Voici des sous-titres numérotés (index, texte). Ils peuvent être fragmentés ou mal ponctués.

Tâche :
1. Regroupe les sous-titres consécutifs en phrases complètes (une phrase = 1 à 4 sous-titres, max ~25 mots).
   Chaque sous-titre doit appartenir à exactement une phrase, dans l'ordre, sans trou.
2. Corrige orthographe/ponctuation/majuscules du français sans changer les mots prononcés.
3. Traduis chaque phrase en chinois simplifié naturel.
4. Pour chaque phrase, choisis 0 à 3 mots ou expressions utiles (niveau B1-C1, pas les mots basiques).
   "w" doit être recopié EXACTEMENT tel qu'il apparaît dans "fr".

Réponds uniquement en JSON :
[{"first": <index du premier sous-titre>, "last": <index du dernier>, "fr": "...", "zh": "...",
  "words": [{"w": "...", "lemma": "...", "pos": "n.m./n.f./v./adj./adv./loc.", "zh": "..."}]}]

Sous-titres :
"""

META_PROMPT = """Voici le début de la transcription d'une vidéo en français. Réponds en JSON :
{"title_zh": "<titre chinois court>", "desc": "<une phrase en chinois décrivant le contenu et ce qu'on y apprend>", "level": "<A2|B1|B2|C1>"}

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
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GOOGLE_API_KEY"]},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        out = json.load(r)
    return json.loads(out["candidates"][0]["content"]["parts"][0]["text"])


def build_sentences(cues, use_llm):
    if not use_llm:
        return [{"start": c["start"], "end": c["end"], "fr": c["text"], "zh": "", "words": []} for c in cues]
    sentences = []
    for off in range(0, len(cues), CHUNK):
        chunk = cues[off:off + CHUNK]
        listing = "\n".join(f"{off + k}\t{c['text']}" for k, c in enumerate(chunk))
        groups = gemini(PROMPT + listing)
        expect = off
        for g in groups:
            first, last = int(g["first"]), int(g["last"])
            if first != expect or last < first or last >= off + len(chunk):
                sys.exit(f"LLM grouping broke at cue {expect}: got first={first} last={last}. Re-run.")
            expect = last + 1
            words = [w for w in g.get("words", []) if w["w"].lower() in g["fr"].lower()]
            sentences.append({"start": cues[first]["start"], "end": cues[last]["end"],
                              "fr": g["fr"], "zh": g["zh"], "words": words})
        if expect != off + len(chunk):
            sys.exit(f"LLM dropped cues {expect}..{off + len(chunk) - 1}. Re-run.")
        print(f"  sentences: {len(sentences)} (cues {expect}/{len(cues)})")
    return sentences


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("srt")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--free", action="store_true")
    ap.add_argument("--no-llm", action="store_true")
    ap.add_argument("--copy", action="store_true", help="copy video as-is instead of transcoding to 720p")
    a = ap.parse_args()

    cues = parse_srt(a.srt)
    print(f"{len(cues)} cues")
    sentences = build_sentences(cues, not a.no_llm)
    for i, s in enumerate(sentences):
        s["i"] = i
        s["start"], s["end"] = round(s["start"], 2), round(s["end"], 2)

    meta = {"title_zh": "", "desc": "", "level": ""}
    if not a.no_llm:
        meta.update(gemini(META_PROMPT + " ".join(s["fr"] for s in sentences[:40])))

    media = ROOT / "media" / a.slug
    media.mkdir(parents=True, exist_ok=True)
    vcodec = ["-c", "copy"] if a.copy else ["-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-crf", "26",
                                            "-preset", "fast", "-c:a", "aac", "-b:a", "96k"]
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", a.video, *vcodec,
                    "-movflags", "+faststart", str(media / "video.mp4")], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "3", "-i", a.video, "-frames:v", "1",
                    "-vf", "scale=640:-2", str(media / "cover.jpg")], check=True)

    ep = {"slug": a.slug, "title": a.title, **meta, "free": a.free,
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
