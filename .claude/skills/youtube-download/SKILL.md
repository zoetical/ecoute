---
name: youtube-download
description: Download YouTube videos, audio, subtitles, and metadata using yt-dlp. Use when you need to download video/audio from YouTube, extract audio for transcription, download subtitles/captions, or get video metadata.
---

# YouTube Download (yt-dlp)

Download videos, audio, subtitles, thumbnails, and metadata from YouTube (and 1000+ other sites) using `yt-dlp`.

## When to use this skill

- **Download video** — full video in best quality or specific resolution
- **Extract audio** — MP3/M4A for transcription, podcasts, or archiving
- **Download subtitles** — auto-generated or manual captions in various languages
- **Get metadata** — title, duration, description, chapters, thumbnail URLs
- **Playlist downloads** — batch download entire playlists or channels
- **Combine with other skills** — download audio → 11labs-stt for transcription

## ⚠️ CRITICAL: Environment Setup (Read First)

YouTube now enforces **SABR streaming** and **n-challenge** verification, which requires:

1. **A JavaScript runtime** (Deno recommended, Node.js also works)
2. **The `yt-dlp-ejs` package** (JS challenge solver scripts)
3. **A modern Python** (3.10+; the system Xcode Python 3.9 is too old)
4. **Correct PATH** — runtimes like Node/Deno may exist on disk but not be on the shell PATH

Without ALL of these, yt-dlp will fail with `n challenge solving failed` and only return storyboard images instead of video formats.

### Recommended setup procedure

```bash
# Step 1: Locate a modern Python (NOT the Xcode system Python 3.9)
/opt/homebrew/bin/python3 --version  # Should be 3.10+

# Step 2: Create a venv (avoids "externally-managed-environment" error)
/opt/homebrew/bin/python3 -m venv /path/to/project/.venv

# Step 3: Install yt-dlp + EJS solver in the venv
/path/to/project/.venv/bin/pip install yt-dlp yt-dlp-ejs

# Step 4: Ensure a JS runtime is available
# Check if Deno or Node exists anywhere:
ls /opt/homebrew/bin/deno /usr/local/bin/deno ~/.deno/bin/deno 2>/dev/null
ls /opt/homebrew/bin/node /usr/local/bin/node 2>/dev/null

# If none found, install Deno (recommended):
curl -fsSL https://deno.land/install.sh | sh
# Installs to ~/.deno/bin/deno

# Step 5: Run yt-dlp with runtimes on PATH
PATH="$HOME/.deno/bin:/opt/homebrew/bin:$PATH" .venv/bin/yt-dlp [options] "URL"
```

### Verify setup is correct

```bash
PATH="$HOME/.deno/bin:/opt/homebrew/bin:$PATH" .venv/bin/yt-dlp -v --skip-download "URL" 2>&1 | grep -E "JS runtimes|jsc:|yt_dlp_ejs"
# Should show:
#   [debug] Optional libraries: ..., yt_dlp_ejs-x.x.x
#   [debug] JS runtimes: deno vX.X.X
#   [youtube] [jsc:deno] Solving JS challenges using deno
```

## Common Commands

> **Note:** All commands below assume you have set up the environment correctly. Prefix every command with the PATH and venv activation as shown above, or create a shell alias.

### Download best quality video

```bash
yt-dlp "https://www.youtube.com/watch?v=VIDEO_ID"
```

### Extract audio as MP3

```bash
yt-dlp -x --audio-format mp3 "https://www.youtube.com/watch?v=VIDEO_ID"
```

### Extract audio as M4A (no re-encoding, faster)

```bash
yt-dlp -x --audio-format m4a "https://www.youtube.com/watch?v=VIDEO_ID"
```

### Download with specific resolution

```bash
# Best 1080p video + best audio, merged
yt-dlp -f "bestvideo[height<=1080]+bestaudio/best[height<=1080]" "URL"

# Best 720p
yt-dlp -f "bestvideo[height<=720]+bestaudio/best[height<=720]" "URL"
```

### Custom output filename

```bash
yt-dlp -o "%(title)s.%(ext)s" "URL"
yt-dlp -o "%(upload_date)s-%(title)s.%(ext)s" "URL"
yt-dlp -o "./downloads/%(title)s.%(ext)s" "URL"
```

### Download subtitles / captions

```bash
# Download auto-generated subtitles
yt-dlp --write-auto-sub --sub-lang zh-Hant,en --skip-download "URL"

# Download manual subtitles
yt-dlp --write-sub --sub-lang zh-Hant,en --skip-download "URL"

# Both auto + manual, convert to SRT
yt-dlp --write-sub --write-auto-sub --sub-lang zh-Hant,en --convert-subs srt --skip-download "URL"

# List available subtitles
yt-dlp --list-subs "URL"
```

### Download thumbnail

```bash
yt-dlp --write-thumbnail --skip-download "URL"
yt-dlp --write-thumbnail --convert-thumbnails jpg --skip-download "URL"
```

### Get metadata only (no download)

```bash
# Print JSON metadata
yt-dlp --dump-json "URL"

# Print title and duration
yt-dlp --print "%(title)s" --print "%(duration_string)s" --skip-download "URL"

# List available formats
yt-dlp -F "URL"
```

## Playlist & Batch Downloads

```bash
# Download entire playlist
yt-dlp -o "%(playlist_title)s/%(playlist_index)03d-%(title)s.%(ext)s" "PLAYLIST_URL"

# Download specific range from playlist
yt-dlp --playlist-start 3 --playlist-end 7 "PLAYLIST_URL"

# Extract audio from entire playlist
yt-dlp -x --audio-format mp3 -o "%(playlist_title)s/%(title)s.%(ext)s" "PLAYLIST_URL"

# Download from a file of URLs (one per line)
yt-dlp -a urls.txt
```

## Useful Workflow Combos

### Audio transcription pipeline

```bash
# 1. Download audio
yt-dlp -x --audio-format mp3 -o "%(title)s.mp3" "URL"

# 2. Transcribe with 11labs-stt skill
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "video_title.mp3" --diarize
```

### Download video with subtitles and thumbnail

```bash
yt-dlp --write-sub --write-auto-sub --sub-lang zh-Hant,en \
       --convert-subs srt --write-thumbnail --convert-thumbnails jpg "URL"
```

## Key Flags Reference

| Flag | Purpose |
|------|---------|
| `-x` / `--extract-audio` | Extract audio only |
| `--audio-format mp3` | Convert audio to MP3 (requires ffmpeg) |
| `-f FORMAT` | Select specific format/quality |
| `-o TEMPLATE` | Output filename template |
| `--write-sub` | Download manual subtitles |
| `--write-auto-sub` | Download auto-generated subtitles |
| `--sub-lang LANGS` | Subtitle languages (comma-separated) |
| `--convert-subs srt` | Convert subtitles to SRT format |
| `--write-thumbnail` | Save video thumbnail |
| `--skip-download` | Don't download video (use with --write-sub, etc.) |
| `--dump-json` | Print metadata as JSON |
| `-F` | List available formats |
| `-a FILE` | Read URLs from file |
| `--cookies-from-browser chrome` | Use cookies for age-restricted / member content |
| `--playlist-start N` | Start from Nth item in playlist |
| `--playlist-end N` | End at Nth item in playlist |
| `--max-downloads N` | Stop after N downloads |
| `--rate-limit 1M` | Limit download speed |

## Output Template Variables

| Variable | Example |
|----------|---------|
| `%(title)s` | Video title |
| `%(id)s` | Video ID |
| `%(ext)s` | File extension |
| `%(upload_date)s` | Upload date (YYYYMMDD) |
| `%(duration_string)s` | Duration (HH:MM:SS) |
| `%(channel)s` | Channel name |
| `%(playlist_title)s` | Playlist name |
| `%(playlist_index)03d` | Playlist index (zero-padded) |

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `yt-dlp` not found | Install in a venv: `.venv/bin/pip install yt-dlp` |
| `n challenge solving failed` | Install a JS runtime (Deno recommended) AND `yt-dlp-ejs`. See **Environment Setup** above |
| `Only images are available` | Same as above — n-challenge is blocking all video formats |
| `Requested format is not available` | Same cause — no JS runtime means no video formats are extracted |
| 403 / Forbidden on fragments | Outdated yt-dlp version. Update to latest: `.venv/bin/pip install -U yt-dlp` |
| 403 / rate limited | Use `--cookies-from-browser chrome` and/or `--sleep-interval 5` |
| Merge fails / no audio | Install ffmpeg: `brew install ffmpeg` (or check `/opt/homebrew/bin/ffmpeg`) |
| Age-restricted video | Use `--cookies-from-browser chrome` |
| Outdated / broken | Update: `.venv/bin/pip install -U yt-dlp yt-dlp-ejs` |
| Geo-restricted | Use `--geo-bypass` or a proxy |
| `externally-managed-environment` | Don't pip install into Homebrew Python directly. Use a venv |
| Python 3.9 too old | Use `/opt/homebrew/bin/python3` (3.10+) to create the venv |
| JS runtime "unavailable" in `-v` | Runtime not on PATH. Add to PATH: `PATH="$HOME/.deno/bin:/opt/homebrew/bin:$PATH"` |
| SSL EOF errors during download | Network instability; yt-dlp retries automatically. Usually self-resolving |
