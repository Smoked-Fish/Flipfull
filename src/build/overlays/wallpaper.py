import re

from ..edits import Overlay, Patch, PatchError, Rewrite, append, insert_before

# picked files show as a video's first frame or as an image
THUMBNAILS = [
    Patch("js/pick.js",
          'const t=document.createElement("img");'
          't.alt="",t.classList.add("wallpaper"),t.dataset.filename=e,t.src=e+s,this.wallpapers.appendChild(t)}),'
          'this.navigation()})},',
          'const t=this.createThumbnail(e,s);'
          't.classList.add("wallpaper"),t.dataset.filename=e,this.wallpapers.appendChild(t)}),'
          'this.navigation()})},'
          'createThumbnail(e,s){if(/.mp4$/i.test(e)){const t=document.createElement("video");'
          'return t.muted=!0,t.preload="auto",t.src=e+"#t=0.1",t}'
          'const t=document.createElement("img");return t.alt="",t.src=e+s,t},'),
    Patch("js/pick.js",
          'this.imageList=this.wallpapers.querySelectorAll("img")',
          'this.imageList=this.wallpapers.querySelectorAll(".wallpaper")'),
    Patch("js/pick.js", "`Could not read sound file: ${", "`Could not read wallpaper file: ${"),
    Patch("js/pick.js",
          "this.returnResult(!1,{type:e.type,blob:e,name:t,filename:t})",
          "this.returnResult(!1,{type:e.type,blob:e,name:t,"
          "filename:/\\.(mp4|gif|webp)$/i.test(t)?t.split(\"/\").pop():t})"),
    append("style/wallpaper.css",
           "\n#frame > video,\nvideo.wallpaper {\n  object-fit: cover;\n}\n"
           "\n#frame > video {\n  width: 100%;\n  height: 100%;\n}\n"),
]

# the Gallery and Files can share MP4s to it
SHARE_VIDEOS = [
    Patch("manifest*.webmanifest", '"type":"image/*","number":1', '"type":["image/*","video/mp4"],"number":1'),
]

NOT_ENOUGH_STORAGE = {
    "en-US": "Not enough storage space to save the wallpaper.",
    "es-US": "No hay suficiente espacio de almacenamiento para guardar el fondo de pantalla.",
    "ko-KR": "배경화면을 저장할 저장 공간이 "
             "부족합니다.",
    "zh-CN": "存储空间不足，无法保存壁纸",
}

STRINGS = [
    insert_before(f"locales-obj/{lang}.json", '{"$i":"save",',
                  '{"$i":"not-enough-storage","$v":"' + text + '"},')
    for lang, text in NOT_ENOUGH_STORAGE.items()
]

STRINGS_DATE = "202609230900"

def newer_strings(text):
    tag = re.search(r'<meta name="availableLanguages" content="([^"]*)">', text)
    if not tag:
        raise PatchError("no availableLanguages")
    langs = re.sub(r":(\d{12})\b", lambda m: ":" + max(m.group(1), STRINGS_DATE), tag.group(1))
    return text[:tag.start(1)] + langs + text[tag.end(1):]

OVERLAY = Overlay(
    edits=[
        *THUMBNAILS,
        *SHARE_VIDEOS,
        *STRINGS,
        Rewrite("*.html", newer_strings),
    ],
)
