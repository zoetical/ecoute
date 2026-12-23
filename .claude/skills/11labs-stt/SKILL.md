---
name: 11labs-stt
description: Transcribe audio/video files using the ElevenLabs Scribe API (speech-to-text). Use when you need to convert audio or video to text, generate SRT subtitles, or perform speaker diarization.
---

# ElevenLabs Speech-to-Text (Scribe)

Transcribe audio and video files via the ElevenLabs `scribe_v1` API, with automatic artifact logging, SRT export, and speaker diarization support.

## When to use this skill

- **Audio/video transcription** — convert MP3, MP4, WAV, M4A, etc. to text
- **Subtitle generation** — produce SRT files for YouTube or other platforms
- **Speaker diarization** — identify and label different speakers
- **Multi-language transcription** — Chinese, English, Japanese, and more
- **Course/meeting processing** — transcribe lectures, meetings, livestreams

## Prerequisites

1. **Python 3.9+** with `requests` installed (`pip install requests`)
2. **ElevenLabs API key** in the `ELEVENLABS_API_KEY` environment variable.

## Quick Start

The transcription script is located at:
```
.claude/skills/11labs-stt/scripts/transcribe.py
```

### Basic transcription

```bash
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "path/to/audio.mp3"
```

### With speaker diarization

```bash
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "path/to/audio.mp3" \
  --diarize \
  --num-speakers 2
```

### With SRT subtitle export

```bash
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "path/to/audio.mp3" \
  --diarize \
  --additional-formats-json '[{"format":"srt"}]'
```

### Custom output directory and label

```bash
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "path/to/audio.mp3" \
  --output-root "./transcriptions" \
  --label "my-session"
```

### Multiple files at once

```bash
python .claude/skills/11labs-stt/scripts/transcribe.py \
  --inputs "file1.mp3" "file2.mp4" "file3.wav"
```

## Output Structure

Each run creates a timestamped directory under the output root:

```
outputs/elevenlabs-stt/
└── 20260223-150000-my-session/
    ├── run-summary.json          # Overall run metadata
    └── artifacts/
        └── audio_filename/
            ├── request.json      # API request payload
            ├── response.json     # Full API response
            ├── transcript.txt    # Plain text transcript
            └── root_srt.srt     # SRT file (if requested)
```

## Full CLI Reference

| Flag | Default | Description |
|------|---------|-------------|
| `--inputs` | *required* | Audio/video file paths (supports multiple) |
| `--label` | `run` | Suffix for the run directory name |
| `--output-root` | `outputs/elevenlabs-stt` | Override output directory |
| `--model-id` | `scribe_v1` | ElevenLabs model ID |
| `--language-code` | auto-detect | ISO-639-3 hint (e.g., `eng`, `zho`, `jpn`) |
| `--diarize` | off | Enable speaker diarization |
| `--no-diarize` | — | Explicitly disable diarization |
| `--num-speakers` | auto | Expected number of speakers |
| `--diarization-threshold` | — | Diarization sensitivity (0–1) |
| `--timestamps-granularity` | `word` | `none`, `word`, or `character` |
| `--tag-audio-events` | off | Detect laughter, applause, etc. |
| `--additional-formats-json` | — | JSON for extra exports: `'[{"format":"srt"}]'` |
| `--temperature` | — | Sampling temperature (0–1) |
| `--seed` | — | Random seed for reproducibility |
| `--timeout` | `600` | Request timeout in seconds per file |
| `--disable-logging` | off | Zero-retention mode (enterprise only) |

## Supported File Formats

`.aac`, `.flac`, `.m4a`, `.mp3`, `.mp4`, `.mpeg`, `.ogg`, `.opus`, `.wav`, `.webm`

## Post-Processing Tips

After transcription, common next steps include:

1. **Branding cleanup** — fix misheard brand names (e.g., "Open Cloud" → "OpenClaw")
2. **Filler removal** — remove filler words like "呃" for cleaner text
3. **SRT formatting** — normalize timestamps for YouTube (`HH:MM:SS,mmm` format)
4. **YouTube timestamps** — generate clickable Markdown timestamps linking to video

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `RuntimeError: API key not found` | Set `ELEVENLABS_API_KEY` env var |
| `quota exceeded` / 402 error | Check your ElevenLabs plan limits |
| Timeout on large files | Increase `--timeout` (default 600s) |
| Wrong language detected | Use `--language-code` to hint the language |
| `requests` not found | Run `pip install requests` |
