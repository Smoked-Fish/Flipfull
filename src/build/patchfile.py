"""
## Title                what the edits under it do, shown by `flip4.py show` and in errors
in js/foo.js            the file that the edits below change (a glob, or several, comma separated)

replace: OLD            OLD appears once; it becomes NEW
with: NEW
after: ANCHOR           NEW goes right after ANCHOR (or before), which stays
insert: NEW
remove: OLD             OLD appears once and is taken out
append: / prepend:      lines added at the end / start of the file
diff:                   a hunk: ' ' lines stay, '-' lines go, '+' lines come; whole lines
rewrite: FUNCTION       FUNCTION(text) in the mod's <app>.py makes the change
splice from: START      from START up to END becomes FILE (in the mod's folder)
up to: END
with file: FILE
leave out:              stock files (globs) left out of the app
"""

import importlib.util
import re
import sys
from pathlib import Path

from .edits import Add, BuildError, Hunk, Patch, Rewrite, Splice
from .snippets import is_feature_on

INDENT = "    "
OP = re.compile(r"([a-z][a-z ]*[a-z]):(?:[ \t]+(.*?))?[ \t]*$")
ON = re.compile(r"\{\{on(?::([a-z0-9-]+))?\}\}")
INLINE = {"replace", "with", "after", "before", "insert", "remove", "splice from", "up to"}
LINES = {"append", "prepend"}
SINGLE = {"rewrite", "with file"}
ALL_OPS = INLINE | LINES | SINGLE | {"diff", "leave out"}


class PatchFileError(BuildError):
    pass


class Reader:
    def __init__(self, path, mod_id, rel):
        self.path = path
        self.mod = mod_id
        self.rel = rel
        self.lines = path.read_text(encoding="utf-8").split("\n")
        if self.lines and self.lines[-1] == "":
            self.lines.pop()
        self.i = 0

    def error(self, message, line=None):
        return PatchFileError(f"{self.rel}:{(line if line is not None else self.i) + 1}: {message}")

    def on(self, text):
        return ON.sub(lambda m: is_feature_on(m.group(1) or self.mod), text)

    # The lines after an op, indented by 4 spaces, blank lines are kept
    def block(self):
        out = []
        while self.i < len(self.lines):
            line = self.lines[self.i]
            if line.startswith(INDENT):
                out.append(line[len(INDENT):])
            elif line.strip() == "":
                out.append("")
            else:
                break
            self.i += 1
        while out and out[-1] == "":
            out.pop()
        return out

    def hunk(self):
        out = []
        while self.i < len(self.lines):
            line = self.lines[self.i]
            if line == "" or line[0] in " +-":
                out.append(line or " ")
            else:
                break
            self.i += 1
        while out and out[-1].strip() == "":
            out.pop()
        if not out:
            raise self.error("diff: no lines after it")
        bad = [n for n, line in enumerate(out) if line[0] not in " +-"]
        if bad:
            raise self.error("diff: a line starts with something other than ' ', '+' or '-'")
        return out


def read(path, mod_id, rel, python=None):
    r = Reader(path, mod_id, rel)
    edits, leave_out = [], []
    files = None
    title = ""
    group = {}
    group_line = 0

    def finish():
        nonlocal group
        if group:
            edits.extend(make(r, files, group, title, group_line, python))
        group = {}

    while r.i < len(r.lines):
        line = r.lines[r.i]
        stripped = line.strip()
        if stripped.startswith("## "):
            finish()
            title = stripped[3:].strip()
            r.i += 1
            continue
        if stripped == "" or stripped.startswith("#"):
            r.i += 1
            continue
        if line.startswith((" ", "\t")):
            raise r.error("indented text outside an op (indent with 4 spaces, right after the op line)")
        if line.startswith("in "):
            finish()
            files = [f.strip() for f in line[3:].split(",") if f.strip()]
            r.i += 1
            continue
        m = OP.fullmatch(line)
        if not m or m.group(1) not in ALL_OPS:
            raise r.error(f"not an op: {line!r} (ops: in, {', '.join(sorted(ALL_OPS))})")
        op, same_line = m.group(1), m.group(2)
        start = r.i
        r.i += 1
        if op in group or (group and starts_edit(op) and not continues(group, op)):
            finish()
        if not group:
            group_line = start
        if op == "diff":
            if same_line:
                raise r.error("diff: the hunk goes on the lines after it", start)
            group[op] = r.hunk()
            finish()
        elif op == "leave out":
            finish()
            leave_out.extend([same_line] if same_line else r.block())
        elif op in SINGLE:
            if not same_line:
                raise r.error(f"{op}: needs a name on the same line", start)
            group[op] = same_line
        else:
            body = r.block()
            if same_line and body:
                raise r.error(f"{op}: text both on the line and under it", start)
            if op in LINES:
                if same_line:
                    body = [same_line]
                group[op] = "".join(b + "\n" for b in body)
            else:
                group[op] = same_line if same_line else "".join(b.strip() for b in body)
            if not group[op] and op != "with" and op != "insert":
                raise r.error(f"{op}: no text", start)
    finish()
    return edits, leave_out


def starts_edit(op):
    return op in {"replace", "after", "before", "remove", "append", "prepend", "rewrite", "splice from"}


def continues(group, op):
    """after and before together anchor one insert"""
    return {op, *group} <= {"after", "before"}


def make(r, files, group, title, line, python):
    where = f"{r.rel}:{line + 1}"
    if not files:
        raise r.error("which file? put `in FILE` before the edits", line)
    ops = set(group)

    def need(*names, optional=()):
        if not set(names) <= ops or not ops <= set(names) | set(optional):
            want = " + ".join(names) + "".join(f" [+ {o}]" for o in optional)
            raise r.error(f"{' + '.join(sorted(ops))}: expected {want}", line)

    if "replace" in ops:
        need("replace", "with")
        build = lambda f: Patch(f, group["replace"], r.on(group["with"]))
    elif "insert" in ops:
        if not ops & {"after", "before"}:
            raise r.error("insert: needs after: or before: (or both) above it", line)
        need("insert", optional=("after", "before"))
        a, b, new = group.get("after", ""), group.get("before", ""), r.on(group["insert"])
        build = lambda f: Patch(f, a + b, a + new + b)
    elif ops & {"after", "before"}:
        raise r.error(f"{' + '.join(sorted(ops))}: needs insert: under it", line)
    elif "remove" in ops:
        need("remove")
        build = lambda f: Patch(f, group["remove"], "")
    elif "append" in ops or "prepend" in ops:
        op = "append" if "append" in ops else "prepend"
        need(op)
        build = lambda f: Add(f, r.on(group[op]), at_start=op == "prepend")
    elif "diff" in ops:
        old = "".join(l[1:] + "\n" for l in group["diff"] if l[0] in " -")
        new = "".join(l[1:] + "\n" for l in group["diff"] if l[0] in " +")
        if old == new:
            raise r.error("diff: no '+' or '-' lines", line)
        build = lambda f: Hunk(f, old, r.on(new))
    elif "rewrite" in ops:
        need("rewrite")
        fn = function(r, python, group["rewrite"], line)
        build = lambda f: Rewrite(f, fn)
    elif "splice from" in ops:
        need("splice from", "up to", "with file")
        source = r.path.parent / group["with file"]
        if not source.is_file():
            raise r.error(f"with file: there's no {source.name} in the mod's folder", line)
        build = lambda f: Splice(f, group["splice from"], group["up to"], source)
    else:
        raise r.error(f"{' + '.join(sorted(ops))}: not a whole edit", line)
    return [build(f).described(title, where, r.mod) for f in files]


def function(r, python, name, line):
    if python is None or not python.is_file():
        raise r.error(f"rewrite: {name} needs a {r.path.stem}.py next to {r.path.name}", line)
    module = load_python(python, r.mod)
    fn = getattr(module, name, None)
    if not callable(fn):
        raise r.error(f"rewrite: {python.name} has no function {name}", line)
    return fn


_modules = {}


def load_python(path, mod_id):
    path = Path(path).resolve()
    if path not in _modules:
        name = f"mods_{mod_id.replace('-', '_')}_{path.stem}"
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        writes, sys.dont_write_bytecode = sys.dont_write_bytecode, True
        try:
            spec.loader.exec_module(module)
        finally:
            sys.dont_write_bytecode = writes
        _modules[path] = module
    return _modules[path]
