import json

def appearance_label(text):
    strings = json.loads(text)
    strings.append({"$i": "ff-appearance", "$v": "Appearance"})
    return json.dumps(strings, ensure_ascii=False, separators=(",", ":"))
