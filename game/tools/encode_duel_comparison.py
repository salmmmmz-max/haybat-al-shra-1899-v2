#!/usr/bin/env python3
"""Assemble four capture_duel.cjs takes into the Arabic phone-view comparison.

Usage: python game/tools/encode_duel_comparison.py TAKES OUTPUT.mp4 [--font font.ttf]
TAKES contains {before,after}-{parry,evade,mix}. Each mix.pcm is stereo 16-bit LE at
44.1 kHz. The machine needs FFmpeg and Pillow with Arabic text shaping (libraqm).
"""
import argparse
import array
import json
from pathlib import Path
import subprocess
import tempfile
import wave

from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT, BAND = 844, 390, 58
RATE, FPS = 44100, 30
SCENES = {"parry": "صدّ الضربة ثم الردّ", "evade": "التنحّي عن الاندفاعة ثم الردّ"}
VERSIONS = {"before": "قبل التعديل", "after": "بعد التعديل"}


def caption(scene, version, title_font, version_font):
    panel = Image.new("RGB", (WIDTH, BAND), "#1d1915")
    pen = ImageDraw.Draw(panel)
    pen.line((0, 0, WIDTH, 0), fill="#a98c60", width=2)
    pen.text((WIDTH - 23, 31), SCENES[scene], font=title_font, direction="rtl", fill="#f7e9ce", anchor="rm")
    pen.text((23, 31), VERSIONS[version], font=version_font, direction="rtl", fill="#e0c89d", anchor="lm")
    return panel


def cut_audio(pcm, first_tick, video_frames):
    start = round(first_tick * RATE / 60) * 4
    samples = video_frames * (RATE // FPS)
    segment = array.array("h", pcm[start:start + samples * 4])
    if len(segment) != samples * 2:
        raise ValueError("The recorded game mix ends before the filmed exchange.")
    # Fade 12 ms on the two cuts. All other samples retain the original game output.
    fade = round(RATE * 0.012)
    for offset in range(fade):
        gain = offset / (fade - 1)
        for frame in (offset, samples - offset - 1):
            for channel in (0, 1):
                index = frame * 2 + channel
                segment[index] = round(segment[index] * gain)
    return segment.tobytes()


def exchange_events(events, first, last):
    return [(e["frame"], e["name"], e["kind"], e["target"]) for e in events if first <= e["frame"] <= last]


def encode(folder, destination, font_path):
    title_font = ImageFont.truetype(str(font_path), 26)
    version_font = ImageFont.truetype(str(font_path), 24)
    destination.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    with tempfile.TemporaryDirectory() as temp:
        picture, sound = Path(temp) / "picture.mp4", Path(temp) / "sound.wav"
        command = ffmpeg + [
            "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{WIDTH}x{HEIGHT+BAND}",
            "-framerate", str(FPS), "-i", "-", "-an", "-c:v", "libx264", "-threads", "2",
            "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", str(picture),
        ]
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder, wave.open(str(sound), "wb") as audio:
            audio.setparams((2, 2, RATE, 0, "NONE", "not compressed"))
            for scene in SCENES:
                for version in VERSIONS:
                    take = folder / f"{version}-{scene}"
                    mix = folder / f"{version}-mix"
                    trace = json.loads((take / "trace.json").read_text())
                    audio_trace = json.loads((mix / "mix.json").read_text())
                    frames = sorted(take.glob("frame-*.jpg"))
                    first, last = trace["first"], trace["last"]
                    visual_events = exchange_events(trace["events"], first, last)
                    if len(frames) != trace["rendered"] or not frames or trace["errors"]:
                        raise ValueError(f"Incomplete picture take in {take}")
                    if not visual_events or exchange_events(audio_trace["events"], first, last) != visual_events:
                        raise ValueError(f"Picture and sound combat events differ for {take}")
                    footer = caption(scene, version, title_font, version_font)
                    frame_out = Image.new("RGB", (WIDTH, HEIGHT + BAND))
                    frame_out.paste(footer, (0, HEIGHT))
                    for frame in frames:
                        with Image.open(frame) as source:
                            if source.size != (WIDTH, HEIGHT):
                                raise ValueError(f"Unexpected phone viewport in {frame}")
                            frame_out.paste(source, (0, 0))
                        encoder.stdin.write(frame_out.tobytes())
                    # Each film frame is drawn after the second tick of its 60 Hz pair.
                    audio.writeframes(cut_audio((mix / "mix.pcm").read_bytes(), first + 1, len(frames)))
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError("FFmpeg could not encode the game images.")
        subprocess.run(ffmpeg + [
            "-i", str(picture), "-i", str(sound), "-map", "0:v", "-map", "1:a", "-c:v", "copy",
            "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(destination),
        ], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("takes", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--font", type=Path, default=Path("/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf"))
    args = parser.parse_args()
    encode(args.takes, args.output, args.font)
