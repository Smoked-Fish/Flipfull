from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
USERINIT = ROOT / "userinit"

# src/overlays/<name>/
OVERLAY_SRC = SRC / "overlays"
# src/overlays/base/<firmware>/<name>/: the stock apps of each firmware, oldest first
BASE = OVERLAY_SRC / "base"
FIRMWARE = ["7AC0", "7AC9"]

# uBO Lite for KaiOS
UBOL = SRC / "ubol"
