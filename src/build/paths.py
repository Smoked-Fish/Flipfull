from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
USERINIT = ROOT / "userinit"

# mods/<id>/: every mod, and mods/sections.txt, their order
MODS = ROOT / "mods"
APPS_SRC = SRC / "apps"
STOCK = SRC / "stock-apps"
FIRMWARE = ["7AC0", "7AC9"]

# uBO Lite for KaiOS
UBOL = SRC / "ubol"
