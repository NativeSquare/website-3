#!/usr/bin/env bash
# One-time tool install for the launch runner (Mac or Linux). Creates launch/.venv with requests, Pillow and faster-whisper,
# and checks for ffmpeg. launch.py re-runs itself under this venv automatically, so `python3 launch/launch.py …` just works.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-python3}"
echo "▸ Python: $($PY --version)"
[ -d "$HERE/.venv" ] || $PY -m venv "$HERE/.venv"
"$HERE/.venv/bin/pip" install -q --upgrade pip
echo "▸ Installing requests, Pillow, faster-whisper (first run downloads ~100 MB)"
"$HERE/.venv/bin/pip" install -q -r "$HERE/requirements.txt"
if command -v ffmpeg >/dev/null 2>&1; then echo "▸ ffmpeg: $(command -v ffmpeg)"; else
  echo "▸ ffmpeg NOT found. Mac: brew install ffmpeg   Linux: sudo apt install ffmpeg   (or set FFMPEG=/path/to/ffmpeg in .env)"; fi
echo "▸ Done. The first transcribe downloads the whisper model (medium.en, ~1.5 GB) once."
