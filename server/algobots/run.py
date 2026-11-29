"""Isolated entry point: only this directory is added, not working directory."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from replay import replay
import json
print(json.dumps(replay(json.load(sys.stdin)), ensure_ascii=False, allow_nan=False))
