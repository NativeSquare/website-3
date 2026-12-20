"""Simple client video ads from phone clips (the £1 trial ad recipe, generalised; 18 Nov 2026).
Portrait 1080x1920 and square 1080x1080: brand-colour banners top and bottom with the client's logo + CTA, footage cover-cropped
in between (portrait window over blurred fill when the source is taller than the box), burnt-in captions from the whisper
transcripts, speech-trimmed clips, voice normalised. Pure ffmpeg + PIL. Called by launch.py (`run_job`)."""
import json, math, os, re, subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).resolve().parent
FONT_XB = str(HERE / "fonts" / "Figtree-ExtraBold.ttf")
FPS = 24
FORMATS = {"portrait": dict(W=1080, H=1920, BAN=230, cap=60, gap=64), "square": dict(W=1080, H=1080, BAN=140, cap=46, gap=36)}
MAX_WORDS, MAX_CHARS = 4, 28
FIX = {"meta": "Meta", "facebook": "Facebook", "inquiries": "enquiries"}


def hexrgb(h):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(x * 2 for x in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(rgb):
    return 0.2126 * rgb[0] / 255 + 0.7152 * rgb[1] / 255 + 0.0722 * rgb[2] / 255


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(" ".join(str(x) for x in cmd) + "\n" + r.stderr[-3000:])


def probe(ff, path):
    """Width, height (after rotation) and duration. ffprobe builds differ on what they can list, so ask in pieces."""
    fp = ff.replace("ffmpeg", "ffprobe")
    def ask(entries):
        r = subprocess.run([fp, "-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "json", path], capture_output=True, text=True)
        try:
            return json.loads(r.stdout or "{}")
        except json.JSONDecodeError:
            return {}
    j = ask("stream=width,height:format=duration")
    s = (j.get("streams") or [{}])[0]
    w, h = int(s.get("width", 0)), int(s.get("height", 0))
    dur = float((j.get("format") or {}).get("duration", 0) or 0)
    if not (w and h and dur):
        raise SystemExit(f"ffprobe could not read {path}")
    rot = 0
    t = ask("stream_tags=rotate")
    try:
        rot = int(float(((t.get("streams") or [{}])[0].get("tags") or {}).get("rotate", 0)))
    except Exception:
        pass
    sd = ask("stream_side_data=rotation")
    for d in ((sd.get("streams") or [{}])[0].get("side_data_list") or []):
        if "rotation" in d:
            try:
                rot = int(float(d["rotation"]))
            except Exception:
                pass
    if rot % 180:
        w, h = h, w
    return w, h, dur


def speech_bounds(ff, path, dur):
    """First and last speech via silencedetect (-28 dB / 0.25 s). Falls back to the whole clip."""
    r = subprocess.run([ff, "-v", "info", "-i", path, "-af", "silencedetect=n=-28dB:d=0.25", "-f", "null", "-"], capture_output=True, text=True)
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    first = 0.0
    if starts and starts[0] < 0.05 and ends:
        first = ends[0]
    last = dur
    if starts and (not ends or starts[-1] > (ends[-1] if ends else 0)):
        last = starts[-1]
    return max(0.0, first - 0.2), min(dur, last + 0.25), first


def even(x):
    return int(x) // 2 * 2


class Brand:
    def __init__(self, job):
        self.ink = hexrgb(job.get("ink") or "#1B1B1B")
        self.accent = hexrgb(job.get("accent") or "#FF3100")
        self.paper = (255, 255, 255) if lum(self.ink) < 0.55 else (20, 20, 20)
        self.logo = job.get("logo")
        self.cta = job.get("cta") or "Book your free quote today"
        self.name = job.get("display_name") or ""

    def banner(self, fmt):
        f = FORMATS[fmt]
        W, H, BAN = f["W"], f["H"], f["BAN"]
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        for y0 in (0, H - BAN):
            d.rectangle([0, y0, W, y0 + BAN], fill=self.ink + (255,))
        rule = max(4, BAN // 50)
        d.rectangle([0, BAN - rule, W, BAN], fill=self.accent + (255,))
        d.rectangle([0, H - BAN, W, H - BAN + rule], fill=self.accent + (255,))
        font = ImageFont.truetype(FONT_XB, int(BAN * 0.30))
        logo = None
        if self.logo and Path(self.logo).exists():
            logo = Image.open(self.logo).convert("RGBA")
            lh = int(BAN * 0.56)
            logo = logo.resize((max(1, int(logo.width * lh / logo.height)), lh), Image.LANCZOS)
            if logo.width > W * 0.4:
                lw = int(W * 0.4)
                logo = logo.resize((lw, max(1, int(logo.height * lw / logo.width))), Image.LANCZOS)
        text = self.cta
        tw = d.textlength(text, font=font)
        maxw = W - 2 * int(BAN * 0.25) - (logo.width + int(BAN * 0.3) if logo else 0)
        while tw > maxw and font.size > 18:
            font = ImageFont.truetype(FONT_XB, font.size - 2)
            tw = d.textlength(text, font=font)
        asc, desc = font.getmetrics()
        total = (logo.width + int(BAN * 0.3) if logo else 0) + tw
        x0 = (W - total) / 2
        for y0 in (0, H - BAN):
            cy = y0 + BAN / 2
            x = x0
            if logo:
                img.alpha_composite(logo, (int(x), int(cy - logo.height / 2)))
                x += logo.width + int(BAN * 0.3)
            d.text((x, cy - (asc + desc) / 2), text, font=font, fill=self.paper + (255,))
        return img

    def pill(self, fmt, text):
        f = FORMATS[fmt]
        W, H, BAN = f["W"], f["H"], f["BAN"]
        font = ImageFont.truetype(FONT_XB, f["cap"])
        probe_d = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
        pad_x, pad_y = int(f["cap"] * 0.46), int(f["cap"] * 0.26)
        tw = probe_d.textlength(text, font=font)
        asc, desc = font.getmetrics()
        pw, ph = int(tw + 2 * pad_x), int(asc + desc + 2 * pad_y)
        img = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, pw, ph], radius=int(ph * 0.28), fill=self.ink + (205,))
        d.text((pad_x, pad_y), text, font=font, fill=self.paper + (255,))
        return img, (W - pw) // 2, H - BAN - f["gap"] - ph

    def shadow(self, fmt, fw, fh, win_w, spread=26):
        pad = spread * 3
        img = Image.new("RGBA", (fw + 2 * pad, fh + 2 * pad), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        wx = pad + (fw - win_w) // 2
        d.rectangle([wx, pad, wx + win_w, pad + fh], fill=(0, 0, 0, 150))
        return img.filter(ImageFilter.GaussianBlur(spread)).crop((pad, pad, pad + fw, pad + fh))


def picture_graph(ff, clip, fmt, work, brand):
    f = FORMATS[fmt]
    fw, fh = f["W"], f["H"] - 2 * f["BAN"]
    sw, sh = clip["w"], clip["h"]
    post = f"hqdn3d=1.5:1.5:3:3,eq=contrast=1.06:saturation=1.05,cas=0.4,fps={FPS},format=yuv420p[v]"
    src_ar, box_ar = sw / sh, fw / fh
    if src_ar >= box_ar * 0.85:
        # cover crop; keep heads: bias the window towards the top when we cut height
        if src_ar >= box_ar:
            ch = sh
            cw = even(sh * box_ar)
            cx, cy = (sw - cw) // 2, 0
        else:
            cw = sw
            ch = even(sw / box_ar)
            cx, cy = 0, int((sh - ch) * 0.18)
        return f"[0:v]crop={cw}:{ch}:{cx}:{cy},scale={fw}:{fh}:flags=lanczos,{post}", []
    # tall source in a wide box: centred window over blurred fill of the same footage + shadow
    win_w = even(fh * src_ar)
    shadow = work / f"shadow_{fmt}_{win_w}.png"
    if not shadow.exists():
        brand.shadow(fmt, fw, fh, win_w).save(shadow)
    bgh = even(sw / box_ar)
    bgy = max(0, (sh - bgh) // 2)
    fc = (f"[0:v]split[a][b];[a]scale={win_w}:{fh}:flags=lanczos[win];"
          f"[b]crop={sw}:{bgh}:0:{bgy},scale=270:-2,gblur=sigma=9,scale={fw}:{fh}:flags=bicubic,eq=brightness=-0.10:saturation=1.15[bg];"
          f"[bg][1:v]overlay=0:0[bgs];[bgs][win]overlay={(fw - win_w) // 2}:0,{post}")
    return fc, ["-loop", "1", "-i", str(shadow)]


def segment(ff, clip, fmt, work, brand, draft):
    d = clip["end"] - clip["start"]
    n = round(d * FPS)
    dexact = n / FPS
    tag = re.sub(r"[^A-Za-z0-9]+", "_", Path(clip["file"]).stem)
    vpath = work / f"{tag}_{fmt}.mp4"
    apath = work / f"{tag}.wav"
    if not vpath.exists():
        fc, extra = picture_graph(ff, clip, fmt, work, brand)
        run([ff, "-v", "error", "-y", "-ss", f"{clip['start']:.3f}", "-t", f"{d + 0.5:.3f}", "-i", clip["file"], *extra, "-filter_complex", fc, "-map", "[v]", "-an", "-frames:v", str(n),
             "-c:v", "libx264", "-crf", "23" if draft else "15", "-preset", "veryfast" if draft else "medium", str(vpath)])
    if not apath.exists():
        tmp = str(apath) + ".tmp.wav"
        run([ff, "-v", "error", "-y", "-ss", f"{clip['start']:.3f}", "-t", f"{d:.3f}", "-i", clip["file"], "-vn", "-ac", "2", "-ar", "48000",
             "-af", f"afftdn=nr=14:nf=-42,highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=9,afade=t=in:d=0.03,afade=t=out:st={max(0, d - 0.03):.3f}:d=0.03", tmp])
        run([ff, "-v", "error", "-y", "-i", tmp, "-af", f"apad=whole_dur={dexact:.4f},atrim=0:{dexact:.4f}", "-ar", "48000", str(apath)])
        os.remove(tmp)
    return vpath, apath, dexact


def chunks(clause):
    n = len(clause)
    if n == 0:
        return []
    text = " ".join(w[2] for w in clause)
    if n <= MAX_WORDS and len(text) <= MAX_CHARS:
        return [clause]
    k = max(2, math.ceil(n / MAX_WORDS))
    while True:
        size = math.ceil(n / k)
        parts = [clause[i:i + size] for i in range(0, n, size)]
        if all(len(" ".join(w[2] for w in c)) <= MAX_CHARS for c in parts) or size <= 1:
            return parts
        k += 1


def captions(timeline, tdir):
    groups = []
    for clip, off in timeline:
        tp = Path(tdir) / (Path(clip["file"]).stem + ".json")
        if not tp.exists():
            continue
        tx = json.load(open(tp))
        clip_len = clip["end"] - clip["start"]
        words, first = [], True
        for w in tx["words"]:
            s, e = w["s"] - clip["start"], w["e"] - clip["start"]
            if first:
                s = max(s, clip["speech"] - clip["start"])
                first = False
            if e <= 0 or s >= clip_len:
                continue
            t = w["w"]
            low = re.sub(r"[.,?!]$", "", t.lower())
            if low in FIX:
                t = FIX[low] + t[len(low):]
            words.append([off + max(s, 0), off + min(e, clip_len), t])
        clauses, cur = [], []
        for i, w in enumerate(words):
            cur.append(w)
            nxt = words[i + 1] if i + 1 < len(words) else None
            if re.search(r"[.?!]$", w[2]) or (re.search(r",$", w[2]) and len(cur) >= 2) or (nxt and nxt[0] - w[1] > 0.6):
                clauses.append(cur)
                cur = []
        if cur:
            clauses.append(cur)
        for cl in clauses:
            for ch in chunks(cl):
                groups.append([ch[0][0], ch[-1][1], " ".join(w[2] for w in ch), off + clip_len])
    out = []
    for i, (s, e, t, cut) in enumerate(groups):
        nxt = groups[i + 1][0] if i + 1 < len(groups) else e + 1
        e2 = min(max(e + 0.15, s + 0.5), nxt - 0.02, cut)
        out.append((round(s, 3), round(e2, 3), re.sub(r"[,.]$", "", t)))
    return out


def build(ff, clips, fmt, work, out_dir, name, brand, tdir, draft):
    f = FORMATS[fmt]
    W, H, BAN = f["W"], f["H"], f["BAN"]
    vlist, alist, timeline, t = [], [], [], 0.0
    for c in clips:
        v, a, d = segment(ff, c, fmt, work, brand, draft)
        vlist.append(v)
        alist.append(a)
        timeline.append((c, t))
        t += d
    total = t
    tag = f"{name}_{fmt}"
    for kind, items in (("v", vlist), ("a", alist)):
        (work / f"{kind}_{tag}.txt").write_text("".join(f"file '{p}'\n" for p in items))
    body = work / f"body_{tag}.mp4"
    voice = work / f"voice_{name}.wav"
    run([ff, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(work / f"v_{tag}.txt"), "-c", "copy", str(body)])
    if not voice.exists():
        run([ff, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(work / f"a_{tag}.txt"), "-af", "loudnorm=I=-14:TP=-1.5:LRA=9", "-ar", "48000", str(voice)])
    bpng = work / f"banner_{fmt}.png"
    brand.banner(fmt).save(bpng)
    caps = captions(timeline, tdir)
    ink = "0x%02x%02x%02x" % brand.ink
    inputs = ["-i", str(body), "-i", str(bpng)]
    chain = [f"[0:v]pad={W}:{H}:0:{BAN}:color={ink}[p];[p][1:v]overlay=0:0[v0]"]
    for i, (s, e, text) in enumerate(caps):
        img, x, y = brand.pill(fmt, text)
        p = work / f"cap_{tag}_{i:03d}.png"
        img.save(p)
        inputs += ["-i", str(p)]
        chain.append(f"[v{i}][{i + 2}:v]overlay={x}:{y}:enable='between(t,{s},{e})'[v{i + 1}]")
    last = f"[v{len(caps)}]"
    out = Path(out_dir) / f"{name}-{fmt}-{W}x{H}{'-DRAFT' if draft else ''}.mp4"
    run([ff, "-v", "error", "-y", *inputs, "-i", str(voice), "-filter_complex", ";".join(chain), "-map", last, "-map", f"{len(caps) + 2}:a", "-r", str(FPS),
         "-c:v", "libx264", "-crf", "23" if draft else "18", "-preset", "veryfast" if draft else "slow", "-pix_fmt", "yuv420p",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.3f}", str(out)])
    print(f"  {out.name} ({total:.1f}s, {len(caps)} captions)")
    return out


def run_job(job):
    ff = job["ffmpeg"]
    work = Path(job["work"])
    work.mkdir(parents=True, exist_ok=True)
    Path(job["out"]).mkdir(parents=True, exist_ok=True)
    brand = Brand(job)
    clips = []
    for p in job["clips"]:
        w, h, dur = probe(ff, p)
        start, end, speech = speech_bounds(ff, p, dur)
        if end - start < 1.5:
            print(f"  skip {Path(p).name}: no speech found")
            continue
        clips.append(dict(file=p, w=w, h=h, start=start, end=end, speech=speech))
    if not clips:
        return []
    made = []
    mode = job.get("mode", "both")
    base = re.sub(r"[^a-z0-9]+", "-", job["name"].lower()).strip("-")
    sets = []
    if mode in ("stitch", "both") and len(clips) > 1:
        sets.append((f"{base}-stitch", clips))
    if mode in ("each", "both"):
        for c in clips:
            if c["end"] - c["start"] >= 8:
                sets.append((f"{base}-{re.sub(r'[^a-z0-9]+', '-', Path(c['file']).stem.lower())}", [c]))
    if not sets:
        sets.append((f"{base}-ad", clips))
    for name, cl in sets:
        for fmt in ("portrait", "square"):
            made.append(build(ff, cl, fmt, work, job["out"], name, brand, job["transcripts"], job.get("draft", False)))
    return made
