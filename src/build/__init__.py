"""
Targets, all of them unless some are named:
  overlays  every stock app the mods change, or one by name (launcher, system, ...)
  apps      every one of Flipfull's own apps, userinit/apps/<name>/, or one by name

Every build first reads mods/ and writes what the phone reads from it into userinit/
(features.ini, steps/, etc/), and checks it.

  mods.py             reads mods/ (mods/README.md has the format) and puts the overlays together
  patchfile.py        reads a mod's <app>.patch into edits
  edits.py            the edits (Patch, Hunk, Rewrite, Add, Splice), and text helpers for rewrites
  snippets.py         JS and HTML that edits put in
  zips.py             writes the application.zip files
  features.py         checks userinit/features.ini, and the features each overlay reads
  camera_profiles.py  checks mods/camera-rework/etc/profiles.xml
  ads.py              what the music and video no-ads mods share for taking the ads out
"""

import sys
from functools import partial

from . import mods, zips
from .camera_profiles import check_camera_profiles
from .edits import BuildError
from .features import check_features, release_features
from .paths import APPS_SRC

# Flipfull's own apps, by the folder that is zipped
APPS = {p.name: p for p in sorted(APPS_SRC.iterdir()) if (p / "manifest.webmanifest").is_file()}


def build(names=None):
    """Builds the named targets, or all of them. Failures exit with their reasons."""
    try:
        every = mods.load()
        overlays = mods.overlays(every)
        mods.write_userinit(every)
        check_features(overlays, APPS)
        check_camera_profiles()
    except BuildError as e:
        sys.exit(f"build failed: {e}")
    targets = {
        **{name: partial(zips.build_overlay, name, overlay) for name, overlay in overlays.items()},
        **{name: partial(zips.build_app, name, folder, released=name == "flipfull") for name, folder in APPS.items()},
    }
    groups = {"overlays": list(overlays), "apps": list(APPS)}
    names = [target for name in names or targets for target in groups.get(name, [name])]
    unknown = [name for name in names if name not in targets]
    if unknown:
        sys.exit(f"build failed: unknown target {', '.join(unknown)}; "
                 f"choose from {', '.join([*groups, *targets])}")
    failed = []
    for name in names:
        try:
            targets[name]()
        except BuildError as e:
            failed.append(f"{name}: {e}" if not str(e).startswith(name) else str(e))
    if failed:
        sys.exit("build failed:\n  " + "\n  ".join(failed))
