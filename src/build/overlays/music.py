"""No ads, and the song and play state for the outer screen (FlipfullNowPlaying)"""

from ..edits import (Overlay, Rewrite, cut, insert_after, remove_css_rules, remove_exact, remove_if_block, remove_span,
                     replace_exact)
from ..snippets import script
from ..ads import MANIFESTS, no_ads, no_ads_dependency

AD_STATES = '{NOT_INITIALIZED:"NOT_INITIALIZED",ERROR:"ERROR",LOADING:"LOADING",READY:"READY"}'


@no_ads
def music_bind(text):
    # 7AC9 ships bind.js unminified
    if "var BannerAd = {" in text:
        return music_bind_source(text)
    text = cut(text, "BannerAd={", "BannerAd", then=",")
    text = cut(text, "var RadioAd={", "RadioAd", then=";")
    text = cut(text, "function showFullscreenAd(){", "showFullscreenAd")
    text = remove_exact(text, f"const BANNER_AD_STATES={AD_STATES},FULL_COLLAPSE_ANIMATION_DURATION_MS=500;",
                        "banner states")
    text = remove_exact(text, f"const RADIO_AD_STATES={AD_STATES},RADIO_FULL_COLLAPSE_ANIMATION_DURATION_MS=500;",
                        "radio ad states")
    text = remove_exact(text, ',0<Number(window.localStorage.getItem("musicCount"))&&!BannerAd.initialized'
                        '&&BannerAd.init()', "banner start", count=2)
    text = remove_exact(text, ",RadioAd.initialized||RadioAd.init()", "radio ad start")
    text = replace_exact(text,
                         "if(this.anchor.lastChild)for(;!BannerAd.isBannerAdNode(this.anchor.lastChild);)"
                         "this.anchor.removeChild(this.anchor.lastChild)",
                         "for(;this.anchor.lastChild;)this.anchor.removeChild(this.anchor.lastChild)",
                         "song list clean-up")
    text = replace_exact(text,
                         "{if(RadioAd.isBannerAdNode(this.anchor.lastChild))return;"
                         "this.anchor.removeChild(this.anchor.lastChild)}",
                         "this.anchor.removeChild(this.anchor.lastChild)",
                         "radio list clean-up")
    text = replace_exact(text, "removeNodewithoutBanner", "removeAllNodes", "clean-up name", count=2)
    text = replace_exact(text, ",showFullscreenAd())", ")", "fullscreen ad at start")
    # without the SDK the app thinks it's the list-only version, make it the full one
    text = remove_exact(text, '"function"==typeof getKaiAd&&', "full version (list back key)")
    text = remove_exact(text, '"function"!=typeof getKaiAd||', "full version (start)")
    return text


def music_bind_source(text):
    text = cut(text, "var BannerAd = {", "BannerAd", then=";")
    text = cut(text, "var RadioAd = {", "RadioAd", then=";")
    text = cut(text, "function showFullscreenAd() {", "showFullscreenAd")
    text = cut(text, "const BANNER_AD_STATES = {", "banner states", then=";")
    text = cut(text, "const RADIO_AD_STATES = {", "radio ad states", then=";")
    text = remove_exact(text, "if (Number(window.localStorage.getItem('musicCount')) > 0 &&\n"
                        "        !BannerAd.initialized) {\n"
                        "      BannerAd.init();\n"
                        "    }\n", "banner start", count=2)
    text = remove_if_block(text, "            if (!RadioAd.initialized) {", "radio ad start")
    text = replace_exact(text,
                         "    if (this.anchor.lastChild) {\n"
                         "      while (!BannerAd.isBannerAdNode(this.anchor.lastChild)) {\n"
                         "        this.anchor.removeChild(this.anchor.lastChild);\n"
                         "      } \n"
                         "    }\n",
                         "    while (this.anchor.lastChild) {\n"
                         "      this.anchor.removeChild(this.anchor.lastChild);\n"
                         "    }\n",
                         "song list clean-up")
    text = replace_exact(text,
                         "      if (!RadioAd.isBannerAdNode(this.anchor.lastChild)) {\n"
                         "        this.anchor.removeChild(this.anchor.lastChild);\n"
                         "      } else {\n"
                         "        return;\n"
                         "      }\n",
                         "      this.anchor.removeChild(this.anchor.lastChild);\n",
                         "radio list clean-up")
    text = replace_exact(text, "removeNodewithoutBanner", "removeAllNodes", "clean-up name", count=2)
    text = remove_exact(text, "\n  showFullscreenAd();\n", "fullscreen ad at start")
    # without the SDK the app thinks it's the list-only version, make it the full one
    text = replace_exact(text, "} else if (typeof getKaiAd === 'function') {", "} else {",
                         "full version (list back key)")
    text = remove_exact(text, "typeof getKaiAd !== 'function' || ", "full version (start)")
    text = remove_exact(text, "/* exported BannerAd */\n/* global getKaiAd, setElClassesByCond, SoftKeyStore */\n",
                        "banner lint comments")
    return replace_exact(text, "/* global musicdb, App, BannerAd,", "/* global musicdb, App,", "list lint comment")


@no_ads
def music_app(text):
    # 7AC0 indents music.js by 4, 7AC9 by 2
    u = "    " if "\n    let isShowFullscreenAds" in text else "  "
    text = remove_exact(text, f"{u}let isShowFullscreenAds = false;\n", "fullscreen ad flag")
    text = remove_exact(text,
                        f"{u * 3}if (!isShowFullscreenAds) {{\n"
                        f"{u * 4}showFullscreenAd();\n"
                        f"{u * 3}}}\n",
                        "fullscreen ad on return")
    text = replace_exact(text, "typeof getKaiAd === 'function' && e.key !== 'EndCall'",
                         "e.key !== 'EndCall'", "full version (overlay back key)")
    text = remove_if_block(text, f"{u * 2}if (typeof getKaiAd !== 'function' && document.hidden",
                           "list-only version block")
    return text


@no_ads
def music_index(text):
    text = remove_exact(text, script("js/ads/kaiads.v5.min.js", attrs=""), "SDK loader")
    for f in ("js/ui/banner_ad.js", "js/icecast/radio_ad.js"):
        text = remove_exact(text, f'    <!-- <script defer type="text/javascript" data-src="{f}"></script> -->\n', f)
    for prefix in ("", "i-"):
        text = remove_span(text,
                           f'            <div id="{prefix}banner-ad-placeholder">',
                           f'<div id="{prefix}banner-ad-container" tabindex="-1"></div>\n',
                           f"{prefix}banner placeholder markup")
    return text


@no_ads
def music_css(text):
    return remove_css_rules(text, "banner-ad", lambda n: n >= 3, "expected the banner styles")


NO_ADS = [
    Rewrite("js/bind.js", music_bind),
    Rewrite("js/music.js", music_app),
    Rewrite("index.html", music_index),
    Rewrite("style/main.css", music_css),
    Rewrite(MANIFESTS, no_ads_dependency),
]

NOW_PLAYING = [
    insert_after("index.html",
                 script("js/bind.js", attrs='defer="" type="text/javascript"'),
                 script("js/flipfull_now_playing.js", attrs='defer="" type="text/javascript"')),
    insert_after("js/communications.js",
                 "MusicComm.prototype.notifyMetadataChanged = function (metadata) {\n",
                 "    FlipfullNowPlaying.metadata(metadata);\n"),
    insert_after("js/communications.js",
                 "MusicComm.prototype.notifyStatusChanged = function (info) {\n",
                 "    FlipfullNowPlaying.status(info);\n"),
]

OVERLAY = Overlay(
    overwrite=True,
    edits=[
        *NO_ADS,
        *NOW_PLAYING,
    ],
    remove=[
        "js/ads/kaiads.v5.min.js", ".KaiAds.appinfo.json",
        "js/ui/banner_ad.js", "js/icecast/radio_ad.js",
        # unused
        "js/db.js", "js/ui/views/list_view.js",
        "js/ui/views/mainlist_view.js", "js/icecast/icecast_view.js",
    ],
)
