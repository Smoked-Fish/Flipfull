"""
mods/sections.txt      mod order in the app
mods/_common/          shared changes
mods/<id>/mod.ini      title, about, default
mods/<id>/<app>.patch  changes to the stock app <app> (src/build/patchfile.py)
mods/<id>/<app>.py     functions that a `rewrite:` in <app>.patch names
mods/<id>/<app>.files/ files put into <app> (paths as in its application.zip)
mods/<id>/post-fs-data.sh, boot-completed.sh        run at that stage of the boot while the mod is on
mods/<id>/prefs.js, autoconfig.js, blocked.hosts    Gecko prefs, Gecko autoconfig, hosts to block
mods/<id>/etc/         files those use, on the phone in /data/local/userinit/etc/<id>/

The build turns them into userinit/features.ini, userinit/steps/, userinit/etc/ and the overlays.
"""

import configparser
import functools
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path

from . import patchfile
from .edits import BuildError, Overlay, Splice
from .paths import MODS, ROOT, STOCK, USERINIT

COMMON = "_common"
SECTIONS = MODS / "sections.txt"
APPS_INI = STOCK / "apps.ini"
KEYS = {"title", "about", "default", "dev", "requires", "ask-off", "apps", "services", "overlays"}
INFERRED = {"section": "comes from mods/sections.txt", "steps": "is post-fs-data.sh / boot-completed.sh",
            "prefs": "is prefs.js", "autoconfig": "is autoconfig.js", "hosts": "is blocked.hosts"}
STAGES = ("post-fs-data", "boot-completed")
SHOWS = ("reopen", "restart", "ui")


@dataclass
class Mod:
    id: str
    folder: Path
    section: str = ""
    info: dict = field(default_factory=dict)
    edits: dict = field(default_factory=dict)
    leave_out: dict = field(default_factory=dict)
    files: dict = field(default_factory=dict)

    @property
    def rel(self):
        return self.folder.relative_to(ROOT).as_posix()

    def changes(self):
        """the stock apps the mod changes"""
        return sorted(set(self.edits) | set(self.files))

    def overlays(self):
        return sorted(set(self.changes()) | set(self.info.get("overlays", "").split()))

    def stages(self):
        return [s for s in STAGES if (self.folder / f"{s}.sh").is_file()]

    def has(self, name):
        return (self.folder / name).is_file()


def read_sections():
    if not SECTIONS.is_file():
        raise BuildError(f"{SECTIONS.relative_to(ROOT)} is missing")
    out, section = [], ""
    for n, line in enumerate(SECTIONS.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[0].isspace():
            if not section:
                raise BuildError(f"mods/sections.txt:{n}: {line.strip()} comes before any section")
            out.append((section, line.strip(), n))
        else:
            section = line.strip()
    return out


@functools.cache
def load():
    listed = read_sections()
    folders = {p.name for p in MODS.iterdir() if p.is_dir() and p.name not in ("__pycache__",)}
    bad = []
    seen = set()
    for section, mid, n in listed:
        if mid in seen:
            bad.append(f"mods/sections.txt:{n}: {mid} is listed twice")
        seen.add(mid)
        if mid not in folders:
            bad.append(f"mods/sections.txt:{n}: there's no folder mods/{mid}/")
        if not re.fullmatch(r"[a-z0-9-]+", mid):
            bad.append(f"mods/sections.txt:{n}: {mid}: a mod id is lowercase letters, digits and dashes")
    for name in sorted(folders - seen - {COMMON}):
        bad.append(f"mods/{name}/ isn't in mods/sections.txt, so it would be left out")
    if bad:
        raise BuildError("\n  ".join(bad))
    mods = [read_mod(COMMON, "")] if (MODS / COMMON).is_dir() else []
    mods += [read_mod(mid, section) for section, mid, n in listed]
    check_mods(mods)
    return mods


def read_mod(mid, section):
    folder = MODS / mid
    mod = Mod(mid, folder, section)
    ini = folder / "mod.ini"
    if mid == COMMON:
        if ini.exists():
            raise BuildError(f"mods/{COMMON}/mod.ini: {COMMON} is always in, it has no mod.ini")
    elif not ini.is_file():
        raise BuildError(f"mods/{mid}/mod.ini is missing")
    else:
        mod.info = read_ini(ini, mid)
    for patch in sorted(folder.glob("*.patch")):
        app = patch.stem
        edits, leave_out = patchfile.read(patch, mid, f"mods/{mid}/{patch.name}", folder / f"{app}.py")
        mod.edits[app] = edits
        mod.leave_out[app] = leave_out
    for files in sorted(folder.glob("*.files")):
        if files.is_dir():
            mod.files[files.name[:-len(".files")]] = files
    check_names(mod)
    return mod

NAMES = {
    "mod.ini": "its title, description and settings",
    "post-fs-data.sh": "runs early in the boot",
    "boot-completed.sh": "runs once the phone has started",
    "prefs.js": "Gecko prefs",
    "autoconfig.js": "Gecko autoconfig",
    "blocked.hosts": "hosts to block",
    "etc": "files its scripts use (a folder)",
    "<app>.patch": "changes to the stock app <app>",
    "<app>.files": "files added to the stock app <app> (a folder)",
    "<app>.py": "functions <app>.patch rewrites with",
}

def check_names(mod):
    spliced = {e.source.name for edits in mod.edits.values() for e in edits if isinstance(e, Splice)}
    unknown = []
    for p in sorted(mod.folder.iterdir()):
        name, stem = p.name, p.name.split(".")[0]
        if name == "__pycache__":
            continue
        if p.is_dir():
            ok = name == "etc" or (name.endswith(".files") and stem != "")
        else:
            ok = (name in NAMES and name != "etc") or name in spliced \
                 or name.endswith(".patch") or (name.endswith(".py") and stem in mod.edits)
        if not ok:
            unknown.append(name + "/" * p.is_dir())
    if unknown:
        known = "\n".join(f"      {n + '/' * NAMES[n].endswith('(a folder)'):20} {d}" for n, d in NAMES.items())
        raise BuildError(f"mods/{mod.id}/: the build doesn't know {', '.join(unknown)}. "
                         f"A mod's folder holds:\n{known}\n"
                         f"    (and a file a patch splices in with `with file:`)")


def read_ini(path, mid):
    ini = configparser.ConfigParser(interpolation=None)
    try:
        ini.read_string("[mod]\n" + path.read_text(encoding="utf-8"), source=str(path))
    except configparser.Error as e:
        raise BuildError(f"mods/{mid}/mod.ini: {e}")
    info = dict(ini["mod"])
    bad = []
    for key in info:
        if key in INFERRED:
            bad.append(f"{key}: {INFERRED[key]} in the mod's folder")
        elif key not in KEYS:
            bad.append(f"{key}: not a key; the keys are {', '.join(sorted(KEYS))}")
    if not info.get("title") or not info.get("about"):
        bad.append("no title or about")
    if info.get("default") not in ("on", "off"):
        bad.append("default: on or off")
    if info.get("dev", "no") not in ("yes", "no"):
        bad.append("dev: yes or no")
    if bad:
        raise BuildError(f"mods/{mid}/mod.ini:\n    " + "\n    ".join(bad))
    return info


def check_mods(mods):
    ids = {m.id for m in mods}
    bad = []
    for m in mods:
        for name in m.info.get("requires", "").split():
            if name not in ids or name == COMMON:
                bad.append(f"mods/{m.id}/mod.ini requires: there's no mod {name}")
        for app in m.changes():
            if not any((STOCK / fw / app / "application.zip").is_file() for fw in firmware_dirs()):
                bad.append(f"{m.rel}: changes {app}, but there's no stock app in "
                           f"{STOCK.relative_to(ROOT).as_posix()}/<firmware>/{app}/")
    if bad:
        raise BuildError("\n  ".join(bad))


def firmware_dirs():
    return [p.name for p in STOCK.iterdir() if p.is_dir()]


def app_settings():
    ini = configparser.ConfigParser(interpolation=None)
    ini.read(APPS_INI, encoding="utf-8-sig")
    out = {}
    for app in ini.sections():
        shows = ini[app].get("shows", "reopen")
        if shows not in SHOWS:
            raise BuildError(f"{APPS_INI.relative_to(ROOT).as_posix()} [{app}] shows: {' or '.join(SHOWS)}")
        out[app] = {"shows": shows, "overwrite": ini[app].get("overwrite", "no") == "yes"}
    return out


def overlays(mods):
    settings = app_settings()
    apps = [a for a in settings if any(a in m.changes() for m in mods)]
    apps += sorted({a for m in mods for a in m.changes()} - set(apps))
    out = {}
    for app in apps:
        s = settings.get(app, {"shows": "reopen", "overwrite": False})
        out[app] = Overlay(
            edits=[e for m in mods for e in m.edits.get(app, [])],
            remove=[r for m in mods for r in m.leave_out.get(app, [])],
            files=[m.files[app] for m in mods if app in m.files],
            shows=s["shows"],
            overwrite=s["overwrite"],
        )
    return out


def features_ini(mods):
    out = ["# Generated by flip4.py build\n"]
    section = None
    for m in mods:
        if m.id == COMMON:
            continue
        info = m.info
        lines = [f"[{m.id}]", f"title = {info['title']}"]
        # a release leaves out dev mods
        if m.section != section and info.get("dev") != "yes":
            out.append(f"\n# {m.section}\n")
            lines.append(f"section = {m.section}")
            section = m.section
        lines.append(f"about = {info['about']}")
        lines.append(f"default = {info['default']}")
        for key in ("dev", "requires", "ask-off", "apps", "services"):
            if info.get(key):
                lines.append(f"{key} = {info[key]}")
        needs = {
            "overlays": " ".join(m.overlays()),
            "steps": m.id if m.stages() else "",
            "prefs": m.id if m.has("prefs.js") else "",
            "autoconfig": m.id if m.has("autoconfig.js") else "",
            "hosts": m.id if m.has("blocked.hosts") else "",
        }
        lines += [f"{k} = {v}" for k, v in needs.items() if v]
        out.append("\n".join(lines) + "\n\n")
    return "".join(out).rstrip("\n") + "\n"


def write_userinit(mods):
    etc = USERINIT / "etc"
    shutil.rmtree(USERINIT / "steps", ignore_errors=True)
    if etc.is_dir():
        for p in etc.iterdir():
            if p.is_dir() and p.name != "hosts.d":
                shutil.rmtree(p)
    for p in (etc / "hosts.d").glob("*.hosts"):
        if p.name != "base.hosts":
            p.unlink()

    def put(src, dst):
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)

    for m in mods:
        if m.id == COMMON:
            continue
        for stage in m.stages():
            put(m.folder / f"{stage}.sh", USERINIT / "steps" / stage / f"{m.id}.sh")
        for name, where in (("prefs.js", "prefs.d"), ("autoconfig.js", "autoconfig.d")):
            if m.has(name):
                put(m.folder / name, etc / where / f"{m.id}.js")
        if m.has("blocked.hosts"):
            put(m.folder / "blocked.hosts", etc / "hosts.d" / f"{m.id}.hosts")
        if (m.folder / "etc").is_dir():
            for p in sorted((m.folder / "etc").rglob("*")):
                if p.is_file():
                    put(p, etc / m.id / p.relative_to(m.folder / "etc"))
    text = features_ini(mods)
    (USERINIT / "features.ini").write_bytes(text.encode("utf-8"))
