#!/usr/bin/env python3
"""Convert YouTube json3 captions (yt-dlp --sub-format json3) to a clean SRT. usage: json3_to_srt.py in.json3 out.srt"""
import json, sys

ev = json.load(open(sys.argv[1]))["events"]
ev = [(e["tStartMs"], e["tStartMs"] + e.get("dDurationMs", 2000), " ".join("".join(s["utf8"] for s in e["segs"]).split()))
      for e in ev if e.get("segs")]
ev = [e for e in ev if e[2]]
f = lambda ms: f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"
out = []
for i, (a, b, t) in enumerate(ev):
    if i + 1 < len(ev):
        b = min(b, ev[i + 1][0])   # auto-captions overlap; clip each cue at the next one's start
    out.append(f"{i + 1}\n{f(a)} --> {f(b)}\n{t}\n")
open(sys.argv[2], "w").write("\n".join(out))
print(len(out), "cues")
