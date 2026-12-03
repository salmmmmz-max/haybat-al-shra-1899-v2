#!/usr/bin/env python3
"""Build the owner comparison from capture_animal_motion.cjs and capture_wolf_ridge.cjs --motion.
Usage: python tools/render_animal_motion.py BEFORE AFTER OUT.html [--before-commit SHA --after-commit SHA] (Pillow, FFmpeg).
Each input directory must contain camel/ and wolf/ from the corresponding checkout.
"""
import argparse
import base64
from html import escape
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from PIL import Image


def uri(data, mime):
    return "data:" + mime + ";base64," + base64.b64encode(data).decode("ascii")


def wide_picture(folder):
    with Image.open(folder / "game.png") as img:
        if img.size != (844, 390):
            raise ValueError("The wide shot must be a native 844×390 frame")
        data = BytesIO()
        img.convert("RGB").save(data, "WEBP", quality=88, method=6)
    return uri(data.getvalue(), "image/webp")


def read_pair(before, after):
    old, new = [json.loads((p / "motion.json").read_text()) for p in (before, after)]
    for key in ("species", "seed", "viewport", "hz", "detailScale", "first", "last", "stride", "still", "crop"):
        if old[key] != new[key]:
            raise ValueError(f"Mismatched {key}")
    expected = list(range(new["first"], new["last"] + 1, new["stride"]))
    for report in (old, new):
        if [frame["tick"] for frame in report["frames"]] != expected:
            raise ValueError("Incomplete capture sequence")
        if report["species"] == "wolf":
            x, y, width, height = report["crop"]
            for frame in report["frames"]:
                px, py = frame["rightHind"]
                if min(px-x, x+width-px, py-y, y+height-py) < 10:
                    raise ValueError(f"Wolf hind paw reaches the crop edge at frame {frame['tick']}")
    for a, b in zip(old["frames"], new["frames"]):
        if a["beat"] != b["beat"] or max(abs(x-y) for x, y in zip(a["position"], b["position"])) > .001 or abs(a["yaw"] - b["yaw"]) > .001:
            raise ValueError(f"Different encounter or route at frame {a['tick']}")
        if abs(a["phase"] - b["phase"]) > .0001 or a["stance"] != b["stance"]:
            raise ValueError(f"Unmatched gait at frame {a['tick']}")
        for key in ("camera", "orientation"):
            if max(abs(x-y) for x, y in zip(a[key], b[key])) > .001:
                raise ValueError(f"Unmatched camera at frame {a['tick']}")
        if abs(a["fov"] - b["fov"]) > .001:
            raise ValueError(f"Different field of view at frame {a['tick']}")
    return new, expected


def paired_detail(before, after, meta, ticks):
    width, height = [side * meta["detailScale"] for side in meta["crop"][2:]]
    with TemporaryDirectory() as tmp:
        directory = Path(tmp)
        poster = BytesIO()
        for index, tick in enumerate(ticks):
            # Before is on the left. Preserve the original detail scale; even sizes support YUV 4:2:0.
            combined = Image.new("RGB", (width * 2 + 4, height + height % 2), "#322b22")
            for i, folder in enumerate((before, after)):
                with Image.open(folder / f"{tick}.png") as detail:
                    if detail.size != (width,height):
                        raise ValueError(f"Unexpected detail dimensions at frame {tick}")
                    combined.paste(detail.convert("RGB"), (i * (width+4), 0))
            combined.save(directory / f"{index:03d}.png")
            if tick == meta["still"]:
                combined.save(poster, "WEBP", quality=94, method=6)
        video = directory / "details.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-stream_loop", "2", "-framerate", str(meta["hz"] / (2*meta["stride"])),
                        "-i", str(directory / "%03d.png"), "-c:v", "libx264", "-preset", "slow", "-crf", "17",
                        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video)], check=True)
        return uri(video.read_bytes(), "video/mp4"), uri(poster.getvalue(), "image/webp")


def section(species, before, after, heading, caption, route, button):
    before, after = before / species, after / species
    meta, ticks = read_pair(before, after)
    clip, poster = paired_detail(before, after,meta, ticks)
    x, y, w, h = meta["crop"]
    box = f"left:{100*x/844:.3f}%;top:{100*y/390:.3f}%;width:{100*w/844:.3f}%;height:{100*h/390:.3f}%"
    shots = []
    for phase, label, folder in (("after","بعد التعديل",after),("before","قبل التعديل",before)):
        shots.append(f'<figure class="{phase}"><img src="{wide_picture(folder)}" width="844" height="390" alt="{heading}، {label}"><i aria-hidden="true" style="{box}"></i></figure>')
    return f'''<article><h2>{heading}</h2><p>{caption}</p>
<fieldset><legend class="sr">اختر لقطة {heading}</legend><input type="radio" name="{species}" id="{species}-a" value="after" checked><label for="{species}-a">بعد التعديل</label>
<input type="radio" name="{species}" id="{species}-b" value="before"><label for="{species}-b">قبل التعديل</label>{"".join(shots)}</fieldset>
<figure class="detail"><figcaption><span>بعد التعديل</span><span>قبل التعديل</span></figcaption><video controls playsinline muted preload="none" poster="{poster}" src="{clip}" aria-label="تفصيل حركة {heading} بنصف السرعة"></video><button class="play" type="button" aria-pressed="false" hidden>شغّل التكبير</button></figure>
<a href="{escape(route,quote=True)}">{button}</a></article>'''


def build(before, after, out, before_commit=None, after_commit=None):
    credit = ""
    if before_commit:
        credit = (f'<footer><small>لقطات اللعب · قبل <bdi dir="ltr">{before_commit[:7]}</bdi>'
                  f' · بعد <bdi dir="ltr">{after_commit[:7]}</bdi></small></footer>')
    cards = [
        section("camel",before, after,"الوضحا تصعد الطعس","كان الخفّ الخلفي الأيمن يغوص في الطعس عند صعود الوضحا. تُظهر اللقطة موضعه حين يلامس الرمل بعد التعديل.","../?try=ride","اركب الوضحا"),
        section("wolf",before, after,"الذئب يغيّر اتجاهه","كان الكفّ الخلفي الأيمن ينزلق على الرمل أثناء الاستدارة. راقب كيف يبقى أقرب إلى موضعه حتى يرفعه الذئب.","../?try=wolf","العب مشهد الذئب"),
    ]
    out.write_text('''<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>خطوات الوضحا والذئب | هيبة الصحراء</title><style>
@font-face{font-family:Tajawal;src:url(../fonts/tajawal-400.woff2)}@font-face{font-family:Tajawal;src:url(../fonts/tajawal-700.woff2);font-weight:700}*{box-sizing:border-box}body{background:#1b1916;color:#f7efdd;font-family:Tajawal,system-ui,sans-serif;margin:0}main{max-width:54rem;margin:auto;padding:clamp(1rem,3vw,2rem)}h1,h2,p,figure{margin:0}h1{font-size:clamp(2rem,6vw,3.4rem);line-height:1.2}h2{font-size:clamp(1.4rem,4vw,2rem)}p{line-height:1.55;color:#ded4c3}header p{margin:.4rem 0}a{display:inline-flex;align-items:center;min-height:44px;color:#f4d8a1;font-weight:700;text-underline-offset:.22rem}article{border-block-start:1px solid #756850;margin-top:1rem;padding-top:1rem}fieldset{position:relative;min-inline-size:0;padding:0;border:0;margin:.5rem 0}.sr{position:absolute;clip-path:inset(50%);height:1px;width:1px;overflow:hidden}input{opacity:0;position:absolute}label{min-height:44px;display:inline-flex;align-items:center;color:#f5ecdb;font-weight:700;padding:.45rem .9rem;border:1px solid #8b7d68;border-radius:4px;margin-inline-end:.35rem;cursor:pointer}input:checked+label{background:#ead5a9;color:#291e15}a:focus-visible,input:focus-visible+label{outline:2px solid #feecbb;outline-offset:3px}fieldset figure{position:relative;margin-top:.45rem;display:none}input[value=after]:checked~.after,input[value=before]:checked~.before{display:block}fieldset i{position:absolute;outline:2px solid #fff4bf;box-shadow:0 0 0 3px #49391d}img,video{width:100%;height:auto;display:block}.detail{max-width:40rem;margin:.5rem auto 0}.detail figcaption{display:grid;grid-template-columns:1fr 1fr;text-align:center;font-weight:700;padding:.3rem 0}.detail video{background:#30291e}.play{margin-top:.3rem;min-height:44px;padding:.25rem .85rem;border:1px solid #8b7d68;border-radius:4px;color:#f5ecdb;background:#2c2720;font:700 1rem Tajawal,system-ui;cursor:pointer}.play:focus-visible{outline:2px solid #feecbb;outline-offset:3px}footer{margin-top:1rem;color:#c1b9ac}
</style></head><body><main><header><h1>خطوات الوضحا والذئب</h1><p>بدّل لقطة اللعب بين قبل التعديل وبعده. شغّل المقطع لرؤية الحركة المكبّرة جنبًا إلى جنب بنصف سرعتها.</p><nav aria-label="اللعب"><a href="../">ادخل القصة</a></nav></header>''' + "".join(cards) + credit + """</main><script>
document.querySelectorAll(".detail").forEach(function (figure) {
  const video = figure.querySelector("video");
  const button = figure.querySelector("button");
  video.controls = false;
  button.hidden = false;
  function update() {
    button.textContent = video.paused ? "شغّل التكبير" : "أوقف التكبير";
    button.setAttribute("aria-pressed", String(!video.paused));
  }
  button.addEventListener("click", async function () {
    if (video.paused) {
      try { await video.play(); }
      catch { video.controls = true; button.hidden = true; }
    } else video.pause();
  });
  video.addEventListener("play", update);
  video.addEventListener("pause", update);
  video.addEventListener("ended", update);
});
</script></body></html>""")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--before-commit")
    parser.add_argument("--after-commit")
    args = parser.parse_args()
    if args.before_commit or args.after_commit:
        if not all(re.fullmatch(r"[0-9a-f]{7,40}", ref or "") for ref in (args.before_commit, args.after_commit)):
            parser.error("Supply both hexadecimal commit IDs (7–40 characters).")
    build(args.before, args.after, args.out, args.before_commit, args.after_commit)
