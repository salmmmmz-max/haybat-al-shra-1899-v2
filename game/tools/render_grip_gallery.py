#!/usr/bin/env python3
"""Produce the self-contained matched hand comparison (requires Pillow).
For each checkout, build the game with --dev and run capture_duel.cjs GAME DIR/SCENE
--grips SCENE for duel, guard and wadi. Then run this file BEFORE_DIR AFTER_DIR OUT.html.
"""
from base64 import b64encode
from io import BytesIO
from html import escape
from pathlib import Path
import json
import sys
from PIL import Image

def image_uri(file, detail=False):
    with Image.open(file) as opened:
        image = opened.convert("RGB")
    buffer = BytesIO()
    image.save(buffer, format="WEBP", lossless=detail, quality=84, method=6)
    return "data:image/webp;base64," + b64encode(buffer.getvalue()).decode()

def frames(folder):
    rows = []
    for manifest in sorted(folder.glob("*/hands.json")):
        data = json.loads(manifest.read_text())
        for frame in data["ticks"]:
            rows.append((data["scene"], frame))
    return sorted(rows, key=lambda row: (row[1]["role"] != "dhari", row[0] == "wadi", row[1]["tick"]))


def build(before, after, out):
    cards = []
    old_frames = {(scene, frame["tick"]): frame for scene, frame in frames(before)}
    new_frames = frames(after)
    if not new_frames or set(old_frames) != {(scene, frame["tick"]) for scene, frame in new_frames}:
        raise ValueError("Capture directories contain different or missing scenes")
    for scene, new in new_frames:
        tick = new["tick"]
        stem = f"{tick:04d}"
        old = old_frames[scene, tick]
        role = new["role"]
        title = new["title"]
        for key in ("role", "source", "actor", "state", "pose", "overlay"):
            if old.get(key) != new.get(key):
                raise ValueError(f"{scene}/{tick}: {key} differs")
        for key in ("camera", "orientation"):
            if max(abs(x-y) for x,y in zip(old[key],new[key])) > 1e-5:
                raise ValueError(f"{scene}/{tick}: camera changed")
        if abs(old["fov"] - new["fov"]) > 1e-5:
            raise ValueError(f"{scene}/{tick}: camera zoom changed")
        x,y,w,h = new["source"]
        ident = f"{scene}-{tick}"
        def scene_img(directory, phase):
            uri = image_uri(directory / scene / f"normal-{stem}.png")
            return f'<figure class="wide {phase}"><img width="844" height="390" src="{uri}" alt="{escape(title)}"><i aria-hidden="true" style="left:{100*x/844:.3f}%;top:{100*y/390:.3f}%;width:{100*w/844:.3f}%;height:{100*h/390:.3f}%"></i></figure>'
        def detail(directory, label):
            uri = image_uri(directory / scene / f"{role}-{stem}.png", True)
            return f'<figure><figcaption>{label}</figcaption><img width="{w*4}" height="{h*4}" src="{uri}" alt="تفصيل اليد والمقبض {label}"></figure>'
        cards.append(f"""<article><h2>{escape(title)}</h2>
        <fieldset><legend>لقطة اللعب</legend>
        <input type="radio" id="a-{ident}" name="{ident}" value="after" checked><label for="a-{ident}">بعد التعديل</label>
        <input type="radio" id="b-{ident}" name="{ident}" value="before"><label for="b-{ident}">قبل التعديل</label>
        {scene_img(after,'after')}{scene_img(before,'before')}</fieldset>
        <div class="details">{detail(after,'بعد التعديل')}{detail(before,'قبل التعديل')}</div></article>""")
    html = """<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>قبضة السيف | هيبة الصحراء</title>
<style>
@font-face{font-family:Tajawal;src:url(../fonts/tajawal-400.woff2)}@font-face{font-family:Tajawal;src:url(../fonts/tajawal-700.woff2);font-weight:700}
*{box-sizing:border-box}body{margin:0;background:#1b1916;color:#f6eedf;font-family:Tajawal,system-ui,sans-serif}main{width:min(100%,54rem);margin:auto;padding:clamp(.8rem,3vw,2rem)}
h1{margin:0;font-size:clamp(2rem,7vw,3.5rem);line-height:1.2}header p{margin:.45rem 0 1.5rem;color:#ddd1bc;line-height:1.6}article{margin:0 0 2rem;border-block-start:1px solid #766954;padding-block-start:1rem}
h2{margin:0 0 .7rem;font-size:clamp(1.3rem,4vw,1.9rem)}fieldset{position:relative;margin:0;padding:0;border:0;min-inline-size:0}legend{font-size:1rem;font-weight:700;padding:0;margin:0 0 .15rem}figure{margin:0}img{display:block;width:100%;height:auto}.wide{position:relative;display:none;background:#332d24;margin-block-start:.35rem}.wide i{position:absolute;outline:2px solid #fff0a6;box-shadow:0 0 0 3px #392912;pointer-events:none}
input{position:absolute;opacity:0}label{display:inline-block;padding:.55rem .9rem;border:1px solid #85765e;border-radius:.25rem;margin-inline-end:.3rem;cursor:pointer}input:checked+label{background:#ead4a8;color:#271f14;border-color:#ead4a8;font-weight:bold}input:focus-visible+label{outline:2px solid white;outline-offset:2px}
input[value=after]:checked~.after,input[value=before]:checked~.before{display:block}.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem;max-width:30rem;margin:.6rem auto 0}.details figcaption{font-weight:bold;text-align:center;padding:.35rem}.details img{aspect-ratio:44/34;outline:1px solid #675b48}
</style><main><header><h1>قبضة السيف</h1><p>المربّع يحدّد موضع اليد في كاميرا اللعب. تحته تكبير للموضع نفسه قبل التعديل وبعده.</p></header>""" + "".join(cards) + "</main></html>"
    out.write_text(html)

if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit('render_grip_gallery.py BEFORE AFTER OUT.html')
    build(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
