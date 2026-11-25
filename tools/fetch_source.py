#!/usr/bin/env python3
"""Download a video and its French subtitles for a new episode.

usage: fetch_source.py URL --slug SLUG

Output in .cache/<slug>/src/: video.mp4, subs.srt (only if French subtitles exist), info.json.
Prints a JSON summary. "subs": null means no usable French subtitles -> transcribe with the 11labs-stt skill.
Auto captions are only used when they are the original French track (never machine-translated ones).
"""
import argparse, json, os, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# yt-dlp needs a JS runtime (deno) for YouTube's signature challenge
ENV = {**os.environ, "PATH": f"{Path.home()}/.deno/bin:/opt/homebrew/bin:{os.environ.get('PATH', '')}"}


def ytdlp(*args, capture=False):
    r = subprocess.run(["yt-dlp", "--no-warnings", "--no-playlist", *args], env=ENV, check=True, text=True,
                       capture_output=capture)
    return r.stdout


def pick_subs(info):
    manual = [k for k in (info.get("subtitles") or {}) if k.lower().startswith("fr")]
    if manual:
        return "manual", manual[0]
    auto = info.get("automatic_captions") or {}
    if "fr-orig" in auto:
        return "auto", "fr-orig"
    if (info.get("language") or "").startswith("fr") and "fr" in auto:
        return "auto", "fr"
    return None, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--slug", required=True)
    a = ap.parse_args()

    out = ROOT / ".cache" / a.slug / "src"
    out.mkdir(parents=True, exist_ok=True)
    info = json.loads(ytdlp("-J", a.url, capture=True))
    meta = {"url": info.get("webpage_url") or a.url, "title": info.get("title"),
            "channel": info.get("channel") or info.get("uploader"), "duration": info.get("duration"),
            "language": info.get("language"), "upload_date": info.get("upload_date")}

    # prefer H.264; make_episode.py re-encodes to 720p H.264 anyway (AV1/VP9 won't play on many iPhones)
    ytdlp("-f", "bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b",
          "--merge-output-format", "mp4",
          "-o", str(out / "video.%(ext)s"), a.url)

    kind, lang = pick_subs(info)
    srt = None
    if kind:
        ytdlp("--skip-download", "--write-subs" if kind == "manual" else "--write-auto-subs",
              "--sub-langs", lang, "--sub-format", "json3", "-o", str(out / "subs"), a.url)
        j3 = out / f"subs.{lang}.json3"
        srt = out / "subs.srt"
        subprocess.run(["python3", str(ROOT / "tools" / "json3_to_srt.py"), str(j3), str(srt)], check=True)

    meta["subs"] = f"{kind}:{lang}" if kind else None
    (out / "info.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({**meta, "video": str(out / "video.mp4"), "srt": str(srt) if srt else None},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
