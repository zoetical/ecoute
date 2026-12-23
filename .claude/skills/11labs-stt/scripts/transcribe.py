#!/usr/bin/env python3
"""ElevenLabs Speech-to-Text Skill Script.

Submits local audio / video files to https://api.elevenlabs.io/v1/speech-to-text,
logs every payload + response under a configurable output directory, and writes
plain-text transcripts plus requested export formats for downstream reuse.

This is a portable version designed for easy migration across projects.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import textwrap

# ============================================================================
# CONFIGURATION - Modify these constants to adapt to your project structure
# ============================================================================

# Default output directory for transcription artifacts
DEFAULT_OUTPUT_ROOT = Path("outputs/elevenlabs-stt")

# Path to API keys file (optional, can use environment variable instead)
# Set to None to only use environment variables
API_KEYS_PATH: Optional[Path] = None

# Environment variable name for the API key
ELEVENLABS_KEY_ENV = "ELEVENLABS_API_KEY"

# Alternative key names to try (in order of preference)
ALTERNATIVE_KEY_NAMES = ["WORK_ELEVENLABS_API_KEY", "MY_ELEVENLABS_API_KEY"]

# ============================================================================

ELEVENLABS_URL = "https://api.elevenlabs.io/v1/speech-to-text"

MIME_MAP = {
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".mpeg": "video/mpeg",
    ".ogg": "audio/ogg",
    ".opus": "audio/opus",
    ".wav": "audio/wav",
    ".webm": "audio/webm",
}


def _default_run_dir(output_root: Path, label: Optional[str]) -> Path:
    timestamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    suffix = label.strip().replace(" ", "-") if label else "run"
    run_dir = output_root / f"{timestamp}-{suffix}"
    run_dir.mkdir(parents=True, exist_ok=True)
    return run_dir


def _load_api_key_from_file(config_path: Path, key_names: List[str]) -> Optional[str]:
    """Load API key from a config file."""
    if not config_path.exists():
        return None

    for raw_line in config_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        if name.strip() in key_names:
            key = value.strip()
            if key.startswith("sk_"):
                return key
    return None


def _load_api_key() -> str:
    """Load API key from environment variables or config file."""
    # Try primary environment variable
    env_value = os.environ.get(ELEVENLABS_KEY_ENV)
    if env_value and env_value.strip().startswith("sk_"):
        return env_value.strip()

    # Try alternative environment variable names
    for alt_name in ALTERNATIVE_KEY_NAMES:
        env_value = os.environ.get(alt_name)
        if env_value and env_value.strip().startswith("sk_"):
            return env_value.strip()

    # Try config file if specified
    if API_KEYS_PATH:
        all_key_names = [ELEVENLABS_KEY_ENV] + ALTERNATIVE_KEY_NAMES
        key = _load_api_key_from_file(API_KEYS_PATH, all_key_names)
        if key:
            return key

    raise RuntimeError(
        f"ElevenLabs API key not found. Please set {ELEVENLABS_KEY_ENV} environment variable "
        f"or configure API_KEYS_PATH in the script."
    )


def _ensure_inputs(paths: Optional[Sequence[str]]) -> List[Path]:
    expanded = [Path(p).expanduser().resolve() for p in (paths or [])]
    if not expanded:
        raise FileNotFoundError("No input files provided. Supply --inputs <file ...>.")
    missing = [str(p) for p in expanded if not p.exists()]
    if missing:
        raise FileNotFoundError(f"Input files not found: {', '.join(missing)}")
    return expanded


def _json_argument(value: Optional[str], flag_name: str) -> Tuple[Optional[str], Optional[Any]]:
    if value is None:
        return None, None
    candidate = value
    candidate_path = Path(value)
    if candidate_path.exists():
        candidate = candidate_path.read_text(encoding="utf-8")
    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{flag_name} must be valid JSON or a readable file path.") from exc
    return json.dumps(parsed, ensure_ascii=False), parsed


def _bool_to_str(value: bool) -> str:
    return "true" if value else "false"


def _detect_mime(path: Path) -> str:
    return MIME_MAP.get(path.suffix.lower(), "application/octet-stream")


def _safe_identifier(path: Path) -> str:
    safe = path.stem.replace("/", "_").replace(" ", "_")
    return safe[:80] if len(safe) > 80 else safe


def _build_base_form_data(args: argparse.Namespace) -> Dict[str, str]:
    data: Dict[str, str] = {"model_id": args.model_id}
    if args.language_code:
        data["language_code"] = args.language_code
    if args.tag_audio_events:
        data["tag_audio_events"] = _bool_to_str(True)
    if args.num_speakers is not None:
        data["num_speakers"] = str(args.num_speakers)
    if args.timestamps_granularity:
        data["timestamps_granularity"] = args.timestamps_granularity
    if args.diarize is not None:
        data["diarize"] = _bool_to_str(args.diarize)
    if args.diarization_threshold is not None:
        data["diarization_threshold"] = str(args.diarization_threshold)
    if args.file_format:
        data["file_format"] = args.file_format
    if args.cloud_storage_url:
        data["cloud_storage_url"] = args.cloud_storage_url
    if args.webhook is not None:
        data["webhook"] = _bool_to_str(args.webhook)
    if args.webhook_id:
        data["webhook_id"] = args.webhook_id
    if args.temperature is not None:
        data["temperature"] = str(args.temperature)
    if args.seed is not None:
        data["seed"] = str(args.seed)
    if args.use_multi_channel is not None:
        data["use_multi_channel"] = _bool_to_str(args.use_multi_channel)
    return data


def _collect_additional_formats(response: Any) -> List[Tuple[str, Dict[str, Any]]]:
    entries: List[Tuple[str, Dict[str, Any]]] = []
    if not isinstance(response, dict):
        return entries
    base_formats = response.get("additional_formats") or []
    for idx, item in enumerate(base_formats):
        if isinstance(item, dict):
            entries.append(("root", item))
    transcripts = response.get("transcripts") or []
    for idx, chunk in enumerate(transcripts):
        if not isinstance(chunk, dict):
            continue
        channel = chunk.get("channel_index")
        label = f"channel{channel}" if channel is not None else f"chunk{idx}"
        for item in chunk.get("additional_formats") or []:
            if isinstance(item, dict):
                entries.append((label, item))
    return entries


def _write_additional_formats(response: Any, artifact_dir: Path) -> List[str]:
    written: List[str] = []
    for label, entry in _collect_additional_formats(response):
        fmt = str(entry.get("requested_format") or entry.get("format") or "extra")
        extension = entry.get("file_extension") or ("." + fmt if not fmt.startswith(".") else fmt)
        if not extension.startswith("."):
            extension = f".{extension}"
        base_name = f"{label}_{fmt}{extension}".replace("..", ".")
        target = artifact_dir / base_name
        content = entry.get("content", "") or ""
        if entry.get("is_base64_encoded"):
            try:
                decoded = base64.b64decode(content)
            except Exception:
                decoded = content.encode("utf-8", errors="ignore")
            target.write_bytes(decoded)
        else:
            target.write_text(str(content), encoding="utf-8")
        written.append(str(target))
    return written


def _flatten_transcript(response: Any) -> str:
    if isinstance(response, str):
        return response
    if not isinstance(response, dict):
        return json.dumps(response, ensure_ascii=False)
    if response.get("text"):
        return str(response["text"])
    transcripts = response.get("transcripts")
    if isinstance(transcripts, list):
        parts: List[str] = []
        for idx, chunk in enumerate(transcripts):
            if not isinstance(chunk, dict):
                continue
            prefix = []
            channel = chunk.get("channel_index")
            if channel is not None:
                prefix.append(f"Channel {channel}")
            transcription_id = chunk.get("transcription_id")
            if transcription_id:
                prefix.append(f"ID {transcription_id}")
            label = (" ".join(prefix) + ": ") if prefix else ""
            text_value = chunk.get("text") or ""
            if text_value:
                parts.append(f"{label}{text_value}".strip())
        if parts:
            return "\n\n".join(parts)
    if response.get("message"):
        return str(response["message"])
    return ""


def _transcribe(
    *,
    media_path: Path,
    api_key: str,
    form_data: Dict[str, str],
    params: Dict[str, str],
    timeout: int,
) -> Tuple[Any, bool]:
    import requests

    headers = {"xi-api-key": api_key}
    mime = _detect_mime(media_path)
    with media_path.open("rb") as payload:
        files = {"file": (media_path.name, payload, mime)}
        response = requests.post(
            ELEVENLABS_URL,
            headers=headers,
            params=params,
            data=form_data,
            files=files,
            timeout=timeout,
        )
    if response.status_code != 200:
        raise RuntimeError(
            f"ElevenLabs API error {response.status_code}: {response.text[:4000]}"
        )
    try:
        return response.json(), True
    except ValueError:
        return response.text, False


def _write_artifacts(
    *,
    artifact_dir: Path,
    source_path: Path,
    form_data: Dict[str, str],
    params: Dict[str, str],
    response_payload: Any,
    as_json: bool,
) -> Dict[str, str]:
    artifact_dir.mkdir(parents=True, exist_ok=True)
    request_record = {
        "url": ELEVENLABS_URL,
        "params": params,
        "form_data": form_data,
        "source_file": str(source_path),
    }
    (artifact_dir / "request.json").write_text(
        json.dumps(request_record, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    outputs: Dict[str, str] = {"request": str(artifact_dir / "request.json")}

    if as_json:
        response_file = artifact_dir / "response.json"
        response_file.write_text(
            json.dumps(response_payload, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        outputs["response"] = str(response_file)
    else:
        response_file = artifact_dir / "response.txt"
        response_file.write_text(str(response_payload), encoding="utf-8")
        outputs["response"] = str(response_file)

    text_content = _flatten_transcript(response_payload)
    if text_content:
        transcript_file = artifact_dir / "transcript.txt"
        transcript_file.write_text(text_content, encoding="utf-8")
        outputs["transcript"] = str(transcript_file)

    additional_files = _write_additional_formats(response_payload, artifact_dir)
    if additional_files:
        outputs["additional_formats"] = additional_files

    return outputs


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="ElevenLabs Speech-to-Text wrapper with automatic artifact logging."
    )
    parser.add_argument(
        "--inputs",
        nargs="+",
        required=True,
        help="Audio/video file paths to transcribe (supports multiple files).",
    )
    parser.add_argument(
        "--label",
        default=None,
        help="Optional suffix for the run directory (default: 'run').",
    )
    parser.add_argument(
        "--output-root",
        default=None,
        help=f"Override default output directory (default: {DEFAULT_OUTPUT_ROOT}).",
    )
    parser.add_argument(
        "--model-id",
        default="scribe_v1",
        help="ElevenLabs model ID (default: scribe_v1).",
    )
    parser.add_argument(
        "--language-code",
        default=None,
        help="ISO-639-3 language code hint (e.g., eng, zho, jpn).",
    )
    parser.add_argument(
        "--tag-audio-events",
        action="store_true",
        help="Enable detection of non-speech events (laughter, applause).",
    )
    parser.add_argument(
        "--num-speakers",
        type=int,
        default=None,
        help="Expected number of speakers (helps diarization).",
    )
    parser.add_argument(
        "--timestamps-granularity",
        choices=["none", "word", "character"],
        default="word",
        help="Timestamp granularity for the transcript (default: word).",
    )
    parser.add_argument(
        "--diarize",
        action="store_true",
        default=None,
        help="Enable speaker diarization.",
    )
    parser.add_argument(
        "--no-diarize",
        action="store_false",
        dest="diarize",
        help="Explicitly disable speaker diarization.",
    )
    parser.add_argument(
        "--diarization-threshold",
        type=float,
        default=None,
        help="Diarization threshold (0-1).",
    )
    parser.add_argument(
        "--additional-formats-json",
        default=None,
        help="JSON string or file path for additional export formats (SRT, HTML, Docx).",
    )
    parser.add_argument(
        "--file-format",
        choices=["pcm_s16le_16", "other"],
        default=None,
        help="Audio encoding hint for the API.",
    )
    parser.add_argument(
        "--cloud-storage-url",
        default=None,
        help="Remote URL for the API to fetch the file directly.",
    )
    parser.add_argument(
        "--webhook",
        action="store_true",
        default=None,
        help="Enable async webhook mode.",
    )
    parser.add_argument(
        "--no-webhook",
        action="store_false",
        dest="webhook",
        help="Explicitly disable webhook (use sync mode).",
    )
    parser.add_argument(
        "--webhook-id",
        default=None,
        help="Webhook ID configured in ElevenLabs.",
    )
    parser.add_argument(
        "--webhook-metadata",
        default=None,
        help="Custom webhook metadata (JSON string or file path).",
    )
    parser.add_argument(
        "--temperature",
        type=float,
        default=None,
        help="Sampling temperature (0-1).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Random seed for reproducibility.",
    )
    parser.add_argument(
        "--use-multi-channel",
        action="store_true",
        default=None,
        help="Process each audio channel independently.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=600,
        help="Request timeout per file in seconds (default: 600).",
    )
    parser.add_argument(
        "--disable-logging",
        action="store_true",
        help="Set enable_logging=false for zero-retention (enterprise only).",
    )
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> None:
    args = parse_args(argv)

    output_root = Path(args.output_root).expanduser() if args.output_root else DEFAULT_OUTPUT_ROOT
    output_root.mkdir(parents=True, exist_ok=True)
    run_dir = _default_run_dir(output_root, args.label)

    inputs = _ensure_inputs(args.inputs)
    api_key = _load_api_key()

    additional_formats_str, additional_formats_parsed = _json_argument(
        args.additional_formats_json, "--additional-formats-json"
    )
    webhook_metadata_str, webhook_metadata_parsed = _json_argument(
        args.webhook_metadata, "--webhook-metadata"
    )

    base_form_data = _build_base_form_data(args)
    if additional_formats_str:
        base_form_data["additional_formats"] = additional_formats_str
    if webhook_metadata_str:
        base_form_data["webhook_metadata"] = webhook_metadata_str

    query_params: Dict[str, str] = {}
    if args.disable_logging:
        query_params["enable_logging"] = "false"

    run_summary: Dict[str, Any] = {
        "run_dir": str(run_dir),
        "inputs": [str(p) for p in inputs],
        "artifacts": [],
        "errors": [],
        "options": {
            "model_id": args.model_id,
            "language_code": args.language_code,
            "timestamps_granularity": args.timestamps_granularity,
            "additional_formats": additional_formats_parsed,
            "webhook_metadata": webhook_metadata_parsed,
        },
    }

    print(f"📁 Output directory: {run_dir}")
    print(f"🎯 Processing {len(inputs)} file(s)...")

    for i, media_path in enumerate(inputs, 1):
        identifier = _safe_identifier(media_path)
        artifact_dir = run_dir / "artifacts" / identifier
        artifact_dir.mkdir(parents=True, exist_ok=True)
        print(f"  [{i}/{len(inputs)}] {media_path.name}...", end=" ", flush=True)
        try:
            form_data = dict(base_form_data)
            form_data["timestamps_granularity"] = args.timestamps_granularity
            response_payload, as_json = _transcribe(
                media_path=media_path,
                api_key=api_key,
                form_data=form_data,
                params=dict(query_params),
                timeout=args.timeout,
            )
            artifacts = _write_artifacts(
                artifact_dir=artifact_dir,
                source_path=media_path,
                form_data=form_data,
                params=query_params,
                response_payload=response_payload,
                as_json=as_json,
            )
            run_summary["artifacts"].append({
                "input": str(media_path),
                "artifact_dir": str(artifact_dir),
                "files": artifacts,
            })
            print("✅")
        except Exception as exc:
            message = textwrap.shorten(str(exc), width=400)
            run_summary["errors"].append({"input": str(media_path), "error": message})
            (artifact_dir / "error.txt").write_text(str(exc), encoding="utf-8")
            print(f"❌ {message[:60]}...")

    summary_path = run_dir / "run-summary.json"
    summary_path.write_text(json.dumps(run_summary, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\n📋 Summary: {summary_path}")
    print(f"   ✅ Success: {len(run_summary['artifacts'])}")
    print(f"   ❌ Errors:  {len(run_summary['errors'])}")

    if run_summary["errors"]:
        raise SystemExit(
            "One or more files failed to transcribe. See run-summary.json for details."
        )


if __name__ == "__main__":
    main()
