"""FM Radio: RDS text under the frequency, RDS station names, and Options > Appearance"""

import json

from ..edits import Overlay, Patch, Rewrite, insert_after, insert_before

HEAD = (
    '    <link rel="stylesheet" href="flipfull/radio.css" type="text/css">\n'
    '    <script defer="" src="flipfull/radio.js"></script>\n'
)

RDS = (
    '          <div id="ff-rds" aria-live="polite"><div id="ff-ps"></div><div id="ff-rt"></div></div>\n'
)


def appearance_label(text):
    """The Options menu's Appearance item, in every language the app has"""
    strings = json.loads(text)
    strings.append({"$i": "ff-appearance", "$v": "Appearance"})
    return json.dumps(strings, ensure_ascii=False, separators=(",", ":"))


OVERLAY = Overlay(edits=[
    insert_after("index.html", '<link rel="stylesheet" href="style/fm.css" type="text/css">\n', HEAD),
    insert_before("index.html", '          <div id="recorder-timer"', RDS),
    Rewrite("locales-obj/*.json", appearance_label),
    # set up before the stock app draws its first frequency
    Patch("js/startup.js", "FMRadio.init();", "window.FlipfullRadio&&FlipfullRadio.init(),FMRadio.init();"),
    Patch("js/cache_restore.js", "window.HTML_CACHE_VERSION = '4';", "window.HTML_CACHE_VERSION = '4-ff2';"),
])
