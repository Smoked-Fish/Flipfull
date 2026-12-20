import difflib
import os
import re
import sys
import zipfile

from . import mods
from .edits import BuildError, PatchError, Rewrite
from .paths import FIRMWARE, STOCK

CONTEXT_CHARS = 70
CONTEXT_LINES = 2
LONG_LINE = 400
TOKEN = re.compile(r"\w+|\s+|.", re.S)
FEATURE_CHECK = re.compile(re.escape('!!(window.FlipfullFeatures&&FlipfullFeatures["') + r'([a-z0-9-]+)"\]\)')


class Colors:
    def __init__(self, on):
        if on and os.name == "nt":
            os.system("")
        self.on = on

    def __call__(self, code, text):
        return f"\x1b[{code}m{text}\x1b[0m" if self.on and text else text

    def old(self, t, marked=True):
        return self("31", t) if self.on or not marked else f"[-{t}-]"

    def new(self, t, marked=True):
        return self("32", t) if self.on or not marked else f"{{+{t}+}}"

    def dim(self, t):
        return self("2", t)

    def head(self, t):
        return self("1;36", t)


def run(ids, firmware=None, color=None):
    c = Colors(sys.stdout.isatty() if color is None else color)
    try:
        every = mods.load()
    except BuildError as e:
        sys.exit(f"show: {e}")
    if not ids:
        return summary(every, c)
    known = {m.id: m for m in every}
    unknown = [i for i in ids if i not in known]
    if unknown:
        sys.exit(f"show: no mod {', '.join(unknown)} (`flip4.py show` lists them)")
    fw = firmware or FIRMWARE[-1]
    if fw not in FIRMWARE:
        sys.exit(f"show: firmware is one of {', '.join(FIRMWARE)}")
    overlays = mods.overlays(every)
    for i in ids:
        detail(known[i], overlays, fw, c)


def summary(every, c):
    section = None
    for m in every:
        if m.section != section:
            section = m.section
            print("\n" + c.head(section or "Shared by several mods (mods/_common)"))
        what = []
        for app in m.changes():
            n = len(m.edits.get(app, []))
            parts = [f"{n} change{'s' * (n != 1)}"] if n else []
            if app in m.files:
                k = sum(1 for p in m.files[app].rglob('*') if p.is_file())
                parts.append(f"{k} file{'s' * (k != 1)}")
            what.append(f"{app} ({', '.join(parts)})")
        shared = sorted(set(m.overlays()) - set(m.changes()))
        if shared:
            what.append(f"uses mods/_common's code in {' '.join(shared)}")
        for stage in m.stages():
            what.append(f"{stage}.sh")
        what += [n for n in ("prefs.js", "autoconfig.js", "blocked.hosts") if m.has(n)]
        if m.info.get("apps"):
            what.append(f"app {m.info['apps']}")
        on = "on " if m.info.get("default") == "on" else "   "
        title = m.info.get("title", "")
        print(f"  {on}{m.id:22} {title}")
        if what:
            print(c.dim(f"       {'':22} {'; '.join(what)}"))
    print(c.dim("\n`on` mods start on. `flip4.py show MOD` shows each change a mod makes."))


def detail(m, overlays, fw, c):
    print(c.head(f"{m.id}: {m.info.get('title', 'shared by several mods')}"))
    if m.info.get("about"):
        print(m.info["about"])
    for key in ("requires", "apps", "services"):
        if m.info.get(key):
            print(c.dim(f"{key}: {m.info[key]}"))
    for app in m.changes():
        print()
        zip_path = STOCK / fw / app / "application.zip"
        if not zip_path.is_file():
            print(c.dim(f"{app}: no stock app for {fw}"))
            continue
        before = stock_texts(zip_path, overlays[app], m)
        for e, path, old, new, error in m_changes(m, app, overlays[app], before):
            print(c.head(f"{e.where}  {app}/{path}") + (f"  {e.title}" if e.title else ""))
            if isinstance(e, Rewrite):
                print(c.dim(f"    rewrite: {e.function.__name__} in mods/{m.id}/{app}.py"))
            if error:
                print(c.old(f"    doesn't apply to {fw}'s app: {error}"))
            elif old is None:
                print(c.dim(f"    ({fw}'s app has no such file)"))
            else:
                print(diff(placeholders(old), placeholders(new), c))
            print()
        if m.leave_out.get(app):
            print(c.head(f"{app}: leaves out ") + " ".join(m.leave_out[app]))
        if app in m.files:
            files = sorted(p.relative_to(m.files[app]).as_posix() for p in m.files[app].rglob("*") if p.is_file())
            print(c.head(f"{app}: adds ") + f"(mods/{m.id}/{app}.files/) " + " ".join(files))
    where = placements(m)
    if where:
        print(c.head("\nWhere its files go:"))
        for src, dst, what in where:
            print(f"  {src:28} -> {dst}")
            print(c.dim(f"  {'':28}    {what}"))
    print()

def placements(m):
    out = []
    for app in sorted(set(m.changes()) | set(m.overlays())):
        how = "patched into" if app in m.changes() else "uses mods/_common's changes in"
        names = [n for n in (f"{app}.patch", f"{app}.files/") if (m.folder / n.rstrip("/")).exists()]
        out.append((" + ".join(names) or f"(overlays = {app} in mod.ini)",
                    f"userinit/overlays/{app}/<firmware>/application.zip",
                    f"{how} the {app} app, bind-mounted over the stock {app} app at boot"))
    for stage in m.stages():
        out.append((f"{stage}.sh", f"userinit/steps/{stage}/{m.id}.sh",
                    "run early in each boot, before the UI starts, and when the mod is switched on"
                    if stage == "post-fs-data" else "run at each boot once the phone has started"))
    if m.has("prefs.js"):
        out.append(("prefs.js", f"userinit/etc/prefs.d/{m.id}.js",
                    "its user_pref lines go in Flipfull's block of the Gecko profile's user.js"))
    if m.has("autoconfig.js"):
        out.append(("autoconfig.js", f"userinit/etc/autoconfig.d/{m.id}.js",
                    "joined into the autoconfig file Gecko runs at startup"))
    if m.has("blocked.hosts"):
        out.append(("blocked.hosts", f"userinit/etc/hosts.d/{m.id}.hosts",
                    "joined with the other on mods' lists into a hosts file mounted over /system/etc/hosts"))
    if (m.folder / "etc").is_dir():
        out.append(("etc/", f"userinit/etc/{m.id}/", "read by its scripts as $USERINIT/etc/" + m.id + "/"))
    return out

def stock_texts(zip_path, overlay, mod):
    with zipfile.ZipFile(zip_path) as z:
        names = set(z.namelist())
        wanted = {n for n in names for e in overlay.edits if e.mod == mod.id and e.matches(n)}
        return {n: z.read(n).decode("utf-8") for n in names if any(e.matches(n) for e in overlay.edits) or n in wanted}


def m_changes(m, app, overlay, texts):
    texts = dict(texts)
    for e in overlay.edits:
        for path in sorted(p for p in texts if e.matches(p)):
            old = texts[path]
            try:
                new = e.apply(old)
            except PatchError as err:
                if e.mod == m.id:
                    yield e, path, old, old, err
                continue
            texts[path] = new
            if e.mod == m.id:
                yield e, path, old, new, None
        if e.mod == m.id and not any(e.matches(p) for p in texts):
            yield e, e.path, None, None, None


def placeholders(text):
    return FEATURE_CHECK.sub(lambda m: "{{on:" + m.group(1) + "}}", text)


def diff(old, new, c):
    if old == new:
        return c.dim("    (no change)")
    a, b = old.splitlines(keepends=True), new.splitlines(keepends=True)
    if max(map(len, a + b), default=0) > LONG_LINE:
        return minified_diff(old, new, c)
    out = []
    for group in difflib.SequenceMatcher(None, a, b, autojunk=False).get_grouped_opcodes(CONTEXT_LINES):
        if out:
            out.append(c.dim("    ..."))
        for tag, i1, i2, j1, j2 in group:
            if tag == "equal":
                out += [c.dim("    " + x.rstrip("\n")) for x in a[i1:i2]]
            if tag in ("delete", "replace"):
                out += [c.old("  - " + x.rstrip("\n"), marked=False) for x in a[i1:i2]]
            if tag in ("insert", "replace"):
                out += [c.new("  + " + x.rstrip("\n"), marked=False) for x in b[j1:j2]]
    return "\n".join(out)


def minified_diff(old, new, c):
    p = 0
    while p < len(old) and p < len(new) and old[p] == new[p]:
        p += 1
    s = 0
    while s < len(old) - p and s < len(new) - p and old[-1 - s] == new[-1 - s]:
        s += 1
    lo, hi_old, hi_new = p, len(old) - s, len(new) - s
    ta, tb = TOKEN.findall(old[lo:hi_old]), TOKEN.findall(new[lo:hi_new])
    pieces = [c.dim("..." + old[max(0, lo - CONTEXT_CHARS):lo])]
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ta, tb, autojunk=False).get_opcodes():
        if tag == "equal":
            same = "".join(ta[i1:i2])
            if len(same) > 2 * CONTEXT_CHARS:
                same = same[:CONTEXT_CHARS] + c.dim(" ... ") + same[-CONTEXT_CHARS:]
            pieces.append(c.dim(same))
        if tag in ("delete", "replace"):
            pieces.append(c.old("".join(ta[i1:i2])))
        if tag in ("insert", "replace"):
            pieces.append(c.new("".join(tb[j1:j2])))
    pieces.append(c.dim(old[hi_old:hi_old + CONTEXT_CHARS] + "..."))
    return "    " + "".join(pieces).replace("\n", "\n    ")
