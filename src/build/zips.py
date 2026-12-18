import fnmatch
import hashlib
import re
import shutil
import subprocess
import zipfile
from pathlib import PurePosixPath

from .edits import BuildError, PatchError, features_read
from .features import check_feature_reads
from .paths import FIRMWARE, ROOT, STOCK, USERINIT
from .snippets import FEATURES_SCRIPT

ZIP_DATE = (2026, 1, 1, 0, 0, 0)
SHOWS = ("reopen", "restart", "reload", "ui")
INDEX_PAGE = re.compile(r"index[^/]*\.html")
HEAD = re.compile(r"<head(\s[^>]*)?>\n?")


def zip_entry(path):
    info = zipfile.ZipInfo(path, date_time=ZIP_DATE)
    info.external_attr = 0o644 << 16
    return info


def overlay_bases(name):
    bases = [(fw, STOCK / fw / name) for fw in FIRMWARE if (STOCK / fw / name / "application.zip").is_file()]
    if not bases:
        raise BuildError(f"{name}: no stock app in {STOCK.relative_to(ROOT).as_posix()}/<firmware>/{name}/")
    return bases


def stock_md5(base):
    if (base / "stock.md5").is_file():
        return (base / "stock.md5").read_text(encoding="utf-8").split()[0]
    return hashlib.md5((base / "application.zip").read_bytes()).hexdigest()


def build_overlay(name, overlay):
    if overlay.shows not in SHOWS:
        raise BuildError(f"{name}: shows is {' or '.join(SHOWS)}, not {overlay.shows}")
    bases = overlay_bases(name)
    out = USERINIT / "overlays" / name
    added = overlay_files(name, overlay)
    reads = set().union(*(e.features() for e in overlay.edits),
                        *(features_read(data.decode("utf-8")) for path, data in added.items()
                          if path.endswith((".js", ".html"))))
    check_feature_reads(name, reads)
    check_removed(name, overlay, bases)
    shutil.rmtree(out, ignore_errors=True)
    for fw, base in bases:
        variant = out / fw
        variant.mkdir(parents=True)
        zip_out = variant / "application.zip"
        try:
            write_overlay_zip(name, overlay, dict(added), bool(reads), base / "application.zip", zip_out)
        except BuildError as e:
            shutil.rmtree(out, ignore_errors=True)
            raise BuildError(f"{fw}: {e}")
        if (base / "manifest.webmanifest").exists():
            text = (base / "manifest.webmanifest").read_bytes().decode("utf-8")
            edits = [e for e in overlay.edits if e.matches("manifest.webmanifest")]
            (variant / "manifest.webmanifest").write_bytes(
                apply_edits(name, "manifest.webmanifest", text, edits).encode("utf-8"))
        (variant / "stock.md5").write_text(stock_md5(base) + "\n", encoding="utf-8", newline="\n")
        print(f"{name:10} -> {zip_out.relative_to(ROOT)} ({zip_out.stat().st_size} bytes)")
    (out / "shows").write_text(overlay.shows + "\n", encoding="utf-8", newline="\n")
    if overlay.overwrite:
        (out / "overwrite").write_bytes(b"")


def removed(overlay, path):
    return any(fnmatch.fnmatchcase(path, r) for r in overlay.remove)


def write_overlay_zip(name, overlay, added, reads_features, stock_zip, dest):
    with zipfile.ZipFile(stock_zip) as zin:
        check_paths(name, overlay, zin.namelist())
        with zipfile.ZipFile(dest, "w") as zout:
            for info in zin.infolist():
                path = info.filename
                if removed(overlay, path):
                    continue
                data = added.pop(path, None)
                if data is None:
                    data = zin.read(path)
                edits = [e for e in overlay.edits if e.matches(path)]
                if edits:
                    data = apply_edits(name, path, data.decode("utf-8"), edits).encode("utf-8")
                if reads_features and INDEX_PAGE.fullmatch(path):
                    data = with_features_script(name, path, data.decode("utf-8")).encode("utf-8")
                zout.writestr(info, data, compress_type=info.compress_type)
            for path, data in added.items():
                zout.writestr(zip_entry(path), data, compress_type=zipfile.ZIP_DEFLATED)


# features.js, written on the phone, sets window.FlipfullFeatures before the page's own scripts run
def with_features_script(name, path, text):
    head = HEAD.search(text)
    if not head:
        raise BuildError(f"{name}/{path}: no <head> to load features.js in")
    return text[:head.end()] + FEATURES_SCRIPT + text[head.end():]


def overlay_files(name, overlay):
    found = {}
    for folder in overlay.files:
        for p in folder.rglob("*"):
            if not p.is_file():
                continue
            rel = p.relative_to(folder).as_posix()
            if rel in found:
                raise BuildError(f"{name}: {rel} is in both {found[rel].parent.relative_to(ROOT).as_posix()} "
                                 f"and {folder.relative_to(ROOT).as_posix()}")
            found[rel] = p
    return {rel: found[rel].read_bytes() for rel in sorted(found, key=PurePosixPath)}


def check_removed(name, overlay, bases):
    names = set()
    for fw, base in bases:
        with zipfile.ZipFile(base / "application.zip") as z:
            names.update(z.namelist())
    missing = [r for r in overlay.remove if not any(fnmatch.fnmatchcase(n, r) for n in names)]
    if missing:
        raise BuildError(f"{name}: files to remove not in any base zip: {missing}")


def check_paths(name, overlay, names):
    kept = [n for n in names if not removed(overlay, n)]
    unmatched = [f"{e.where}: in {e.path}" for e in overlay.edits if not any(e.matches(n) for n in kept)]
    if unmatched:
        raise BuildError(f"{name}: files to change that the stock app doesn't have:\n    " + "\n    ".join(unmatched))


def apply_edits(name, path, text, edits):
    for edit in edits:
        try:
            text = edit.apply(text)
        except PatchError as e:
            title = f" ({edit.title})" if edit.title else ""
            raise BuildError(f"{edit.where or name}{title}, {name}/{path}: {e}")
    return text


def release_version():
    try:
        tag = subprocess.run(["git", "-C", str(ROOT), "describe", "--tags", "--abbrev=0"],
                             capture_output=True, text=True, encoding="utf-8", errors="replace").stdout.strip()
    except OSError:
        return None
    m = re.fullmatch(r"v?(\d+(?:\.\d+)*)", tag)
    return m.group(1) if m else None


def with_version(manifest, version):
    text, n = re.subn(r'("version"\s*:\s*")[^"]*(")', rf"\g<1>{version}\g<2>", manifest.decode("utf-8"), count=1)
    if not n:
        raise BuildError("the manifest has no version")
    return text.encode("utf-8")


def build_app(name, folder, released=False):
    out = USERINIT / "apps" / name
    out.mkdir(parents=True, exist_ok=True)
    zip_out = out / "application.zip"
    manifest = (folder / "manifest.webmanifest").read_bytes()
    version = release_version() if released else None
    if version:
        manifest = with_version(manifest, version)
    with zipfile.ZipFile(zip_out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(folder.rglob("*")):
            if path.is_file():
                rel = path.relative_to(folder).as_posix()
                data = manifest if rel == "manifest.webmanifest" else path.read_bytes()
                z.writestr(zip_entry(rel), data, compress_type=zipfile.ZIP_DEFLATED)
    (out / "manifest.webmanifest").write_bytes(manifest)
    print(f"{name:10} -> {zip_out.relative_to(ROOT)}{f' (version {version})' if version else ''}")
