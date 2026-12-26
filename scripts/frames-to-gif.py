"""Turns the frames from record-demo.mjs into docs/demo.gif (~10 fps)."""
import json
from pathlib import Path

from PIL import Image

src = Path(".shots/demo")
times = json.loads((src / "times.json").read_text())
picked, last = [], -1
for i, t in enumerate(times):
    if t - last >= 0.095:
        picked.append((i, t))
        last = t
frames = [Image.open(src / f"{i:05d}.jpg").convert("RGB").resize((640, 400), Image.LANCZOS) for i, _ in picked]
# One shared palette, taken from several moments, avoids colour flicker between frames.
strip = Image.new("RGB", (640, 400 * 8))
for k in range(6):
    strip.paste(frames[(len(frames) - 1) * (k + 1) // 7], (0, 400 * k))
# The colour swatches are tiny, so enlarge the toolbar to give their colours a place in the palette.
strip.paste(frames[0].crop((80, 10, 560, 58)).resize((640, 800)), (0, 2400))
palette = strip.quantize(255)
out = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
durations = [round((b[1] - a[1]) * 1000) for a, b in zip(picked, picked[1:])] + [800]
Path("docs").mkdir(exist_ok=True)
out[0].save("docs/demo.gif", save_all=True, append_images=out[1:], duration=durations, loop=0, optimize=True)
print(f"{len(out)} frames, {Path('docs/demo.gif').stat().st_size / 1e6:.1f} MB")
