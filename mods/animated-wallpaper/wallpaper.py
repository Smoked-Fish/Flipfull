import re

from build.edits import PatchError

STRINGS_DATE = "202609230900"
def newer_strings(text):
    tag = re.search(r'<meta name="availableLanguages" content="([^"]*)">', text)
    if not tag:
        raise PatchError("no availableLanguages")
    langs = re.sub(r":(\d{12})\b", lambda m: ":" + max(m.group(1), STRINGS_DATE), tag.group(1))
    return text[:tag.start(1)] + langs + text[tag.end(1):]
