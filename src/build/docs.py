import sys

from . import mods
from .edits import BuildError
from .paths import ROOT

README = ROOT / "README.md"
START = "<!-- FEATURES:START -->"
END = "<!-- FEATURES:END -->"


def cell(text):
    return text.replace("|", "\\|")


def feature_list(every):
    out = ["## Features", ""]
    section = None
    for m in every:
        if m.id == mods.COMMON or m.info.get("dev") == "yes":
            continue
        if m.section != section:
            if section is not None:
                out.append("")
            section = m.section
            out += [f"### {section}", "", "| Feature | About |", "|---|---|"]
        about = cell(m.info["about"])
        out.append(f"| **{cell(m.info['title'])}** | {about} |")
    return "\n".join(out) + "\n\n"


def with_list(text, every):
    if text.count(START) != 1 or text.count(END) != 1 or text.index(START) > text.index(END):
        raise BuildError(f"README.md needs one {START}, and one {END} after it, around the feature list")
    head, rest = text.split(START, 1)
    tail = rest.split(END, 1)[1]
    return f"{head}{START}\n{feature_list(every)}{END}{tail}"


def current():
    text = README.read_text(encoding="utf-8")
    new = with_list(text, mods.load())
    return new == text, new


def run(check=False):
    try:
        up_to_date, new = current()
    except BuildError as e:
        sys.exit(f"docs: {e}")
    if up_to_date:
        print("README.md's feature list is up to date")
    elif check:
        sys.exit("README.md's feature list isn't the mods': `flip4.py docs` writes it")
    else:
        README.write_text(new, encoding="utf-8", newline="\n")
        print("README.md: wrote the feature list from the mods")
