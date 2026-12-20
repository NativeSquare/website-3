#!/usr/bin/env python3
"""Launch runner: the Mac half of "a new client's ads live in under an hour" (18 Nov 2026).
The app (your deployment, client page → Status / Campaign) connects the ad account, holds the copy, reviews and approves creatives,
runs the landing page and publishes to Ads Manager. This script does the heavy lifting that cannot run on Vercel:

  python3 launch/launch.py <slug> pull            # client brief + every raw asset from Drive → clients/<slug>/
  python3 launch/launch.py <slug> transcribe      # faster-whisper on every video → transcripts/, text pushed to the app
  python3 launch/launch.py <slug> statics --yes   # GPT Image 2 statics from prompts/*.txt (or the built-in templates) → statics/
  python3 launch/launch.py <slug> videos          # simple-ad edits (banners, captions, portrait + square) → videos/
  python3 launch/launch.py <slug> push            # upload statics/ + videos/ to Drive 05 Creative output and list them in the app
  python3 launch/launch.py <slug> generate        # Claude writes landing copy + quiz + ad copy in the app (key from Vercel or .env)
  python3 launch/launch.py <slug> doc             # rewrite the client's onboarding doc in Drive
  python3 launch/launch.py <slug> copy            # print the brief + the copy skeleton (hand-written copy: copy --file copy.json)
  python3 launch/launch.py <slug> status          # where the launch is
  python3 launch/launch.py <slug> todo [--campaign pt]    # the app's Status tab: the go-live checklist, no Meta calls
  python3 launch/launch.py <slug> check [--campaign pt]   # same list after asking Meta + the live page (account, pixel, UTMs, review)
  python3 launch/launch.py <slug> done <key> [--note "…"] # tick a row by hand when Claude has done it outside the app ("tick off ads live")
  python3 launch/launch.py <slug> undo <key>              # untick. Keys: ad_account page_pixel offer copy landing pixel_on_page handoff
                                                          #   routing creatives campaign ads_utm ads_review ads_live (or the label, loosely)

The Library (what Claude builds from; app → Library; table templates, migration 0014). No slug in front:
  python3 launch/launch.py library [landing|video|static|copy] [--retired] [--json]   # read BEFORE building for a client
  python3 launch/launch.py template show <name|id>
  python3 launch/launch.py template add --kind landing --name "…" [--summary "…"] [--tags gym,pt] [--source path] [--preview img|mp4] [--file path]
                                                                      # --file: the file goes into the template's own Drive folder (01 Agency OS / Templates / <kind> / <name>)
          [--preview-url https://…] [--spec file.json] [--notes "…"] [--from <slug>/<campaign-slug>] [--from-creative <slug>/<name|id>]
  python3 launch/launch.py template retire <name|id> --why "…"     # Sam: "we don't like that one any more" (never deletes)
  python3 launch/launch.py template restore <name|id>
  python3 launch/launch.py template use <name|id> --campaign <slug>/<cslug> | --creative <slug>/<name|id>   # stamp "built from"
  python3 launch/launch.py template edit <name|id> [--name …] [--summary …] [--tags …] [--source …] [--notes …] [--file path]

The Sales CRM (the agency's own pipeline; app → Sales CRM; table prospects, migration 0016). No slug in front:
  python3 launch/launch.py crm [open|won|lost|all] [--q text] [--json]
  python3 launch/launch.py prospect add --name "Smith Roofing" [--contact "Dave Smith"] [--phone 07…] [--email …] [--trade Roofing] [--area Leeds] [--value 497] [--status new] [--about "…"]
  python3 launch/launch.py prospect move "<name>" <new|contacted|call_booked|no_show|pitched|follow_up|won|not_now|lost> [--note "…"] [--call 2026-12-12T14:00]
  python3 launch/launch.py prospect note "<name>" "what happened"
  python3 launch/launch.py prospect edit "<name>" [--phone …] [--value …] [--next "Send proposal" --next-at 2026-12-12]
  When a GHL pipeline is connected, every change is pushed to GHL at once.
  python3 launch/launch.py <slug> report <file.md|.html|.pdf|.docx> [--name "…"]   # into the client's Drive "07 Reports & learnings"; .md/.html become a Google Doc; app → Reports

Several steps in one go: `pull transcribe statics videos push --yes`. Flags: --yes (spend money without asking), --draft (fast
video encodes), --prompts DIR, --photos a.jpg,b.jpg (refs for statics), --clips a.mov,b.mov (video order), --cta "text",
--mode stitch|each|both, --model gpt-image-2.
Needs .env.leadengine (or .env) at the repo root: LAUNCH_SECRET + APP_URL (required), OPENAI_API_KEY (statics), ANTHROPIC_API_KEY (generate),
FFMPEG and WHISPER_PYTHON (optional: found automatically after `bash launch/setup.sh`). See .env.example.
"""
import os, shutil, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
# Re-run under launch/.venv when it exists (created by launch/setup.sh), so a plain `python3 launch/launch.py` works everywhere.
_VENV_PY = HERE / ".venv" / "bin" / "python"
if _VENV_PY.exists() and Path(sys.executable).resolve() != _VENV_PY.resolve() and not os.environ.get("LAUNCH_NO_VENV"):
    os.execv(str(_VENV_PY), [str(_VENV_PY), *sys.argv])

import base64, io, json, mimetypes, re, subprocess, time  # noqa: E402

import requests  # noqa: E402
from PIL import Image  # noqa: E402

CLIENTS = ROOT / "clients"
IMG = (".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif")
VID = (".mp4", ".mov", ".m4v", ".webm")
STATIC_COST_USD = 0.20


def env(path):
    out = {}
    if Path(path).exists():
        for line in open(path):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    return out


E = env(ROOT / (".env.leadengine" if (ROOT / ".env.leadengine").exists() else ".env"))
SAMOS = {}


def _first(*vals):
    return next((v for v in vals if v), None)


APP = (_first(E.get("APP_URL"), E.get("LEADENGINE_APP"), os.environ.get("APP_URL")) or "http://localhost:4900").rstrip("/")
SECRET = _first(E.get("LAUNCH_SECRET"), os.environ.get("LAUNCH_SECRET"))
OPENAI = _first(E.get("OPENAI_API_KEY"), os.environ.get("OPENAI_API_KEY"), SAMOS.get("OPENAI_API_KEY"))
ANTHROPIC = _first(E.get("ANTHROPIC_API_KEY"), os.environ.get("ANTHROPIC_API_KEY"), SAMOS.get("ANTHROPIC_API_KEY"))
# Tools: .env wins, then the venv from launch/setup.sh, then whatever is on PATH.
FF = Path(_first(E.get("FFMPEG"), shutil.which("ffmpeg"), "ffmpeg"))
FFPROBE = FF.with_name("ffprobe") if FF.parent != Path(".") else Path(shutil.which("ffprobe") or "ffprobe")
WHISPER_PY = Path(_first(E.get("WHISPER_PYTHON"), str(_VENV_PY) if _VENV_PY.exists() else None, sys.executable))
if not SECRET:
    sys.exit(f"LAUNCH_SECRET missing from {ROOT / '.env'} (same value as the app's LAUNCH_SECRET on Vercel). See .env.example")


def api(action, **payload):
    payload["action"] = action
    r = requests.post(f"{APP}/api/launch", json=payload, headers={"authorization": f"Bearer {SECRET}"}, timeout=120)
    try:
        j = r.json()
    except Exception:
        sys.exit(f"{action}: HTTP {r.status_code} {r.text[:300]}")
    if not j.get("ok"):
        sys.exit(f"{action}: {j.get('error') or j.get('message') or r.status_code}")
    return j


_gtok = {"t": None, "exp": 0}


def gtoken():
    if not _gtok["t"] or time.time() > _gtok["exp"]:
        j = api("google_token")
        _gtok["t"], _gtok["exp"] = j["token"], time.time() + j.get("expires_in", 3000) - 120
    return _gtok["t"]


def gget(url, **params):
    params["supportsAllDrives"] = "true"
    return requests.get(url, params=params, headers={"authorization": f"Bearer {gtoken()}"}, timeout=600)


class Client:
    def __init__(self, slug):
        j = api("get", slug=slug)
        self.a = j["account"]
        self.creatives = j["creatives"]
        self.campaigns = j.get("campaigns") or []
        self.slug = slug
        self.dir = CLIENTS / slug
        for d in ("raw", "brand", "transcripts", "prompts", "statics", "videos", "work"):
            (self.dir / d).mkdir(parents=True, exist_ok=True)
        self.drive = self.a.get("drive") or {}
        self.brand = self.a.get("brand") or {}
        self.profile = self.a.get("profile") or {}
        self.launch = self.a.get("launch") or {}

    @property
    def id(self):
        return self.a["id"]

    def campaign(self, ref):
        """A campaign row by slug or name (case-insensitive); None → the primary one."""
        if not ref:
            return next((c for c in self.campaigns if c.get("is_primary")), self.campaigns[0] if self.campaigns else None)
        hit = [c for c in self.campaigns if c["slug"] == ref or c["name"].lower() == ref.lower() or c["id"] == ref]
        if not hit:
            sys.exit(f"no campaign '{ref}' on {self.slug}; have: {', '.join(c['slug'] for c in self.campaigns) or 'none'}")
        return hit[0]

    def creative(self, ref):
        hit = [c for c in self.creatives if c["id"] == ref or c["name"].lower() == ref.lower() or (c.get("headline") or "").lower() == ref.lower()]
        if not hit:
            hit = [c for c in self.creatives if ref.lower() in c["name"].lower()]
        if len(hit) != 1:
            sys.exit(f"{len(hit)} creatives match '{ref}' on {self.slug}" + (": " + ", ".join(c["name"] for c in hit[:8]) if hit else ""))
        return hit[0]

    @property
    def name(self):
        return self.a["name"]

    @property
    def town(self):
        return self.profile.get("town") or self.a.get("area") or ""

    def logo(self):
        for p in sorted((self.dir / "brand").glob("*")):
            if p.suffix.lower() in IMG and "logo" in p.name.lower():
                return p
        for p in sorted((self.dir / "brand").glob("*")):
            if p.suffix.lower() in IMG:
                return p
        return None

    def brief(self):
        p, b, a = self.profile, self.brand, self.a
        lines = [
            f"# {a['name']} · launch brief", "",
            f"- Trade: {a.get('trade') or ''}  · Category: {a.get('category') or ''}  · Town: {self.town}  · Radius: {p.get('radius_miles') or ''} miles",
            f"- Website: {a.get('website') or ''}  · WhatsApp: {a.get('whatsapp_number') or a.get('contact_phone') or ''}  · Hours: {p.get('hours') or ''}  · Who answers: {p.get('answers_phone') or ''}",
            f"- Offer (what they want more of): {p.get('offer') or ''}", f"- Price anchor: {p.get('price_anchor') or ''}",
            f"- Target customer: {p.get('target') or ''}", f"- Why people pick them: {p.get('why') or ''}", f"- Proof: {p.get('proof') or ''}",
            f"- Rules (never say): {p.get('rules') or ''}", f"- Voice: {b.get('voice') or p.get('voice') or ''}  · Tagline: {b.get('tagline') or ''}",
            f"- Colours: {b.get('colour') or ''} / {b.get('colour2') or ''}  · Font: {b.get('font') or ''}",
            "", "## Assets", ""]
        for f in sorted((self.dir / "raw").glob("*")):
            lines.append(f"- {f.name} ({f.stat().st_size // 1024} KB)")
        tx = self.launch.get("scan", {}).get("transcripts") or {}
        if tx:
            lines += ["", "## Transcripts", ""]
            for k, v in tx.items():
                lines += [f"### {k}", v, ""]
        return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- pull
def pull(c):
    scan = api("assets", accountId=c.id)["scan"]
    files = scan.get("files", [])
    # iPhone uploads can collide on a case-insensitive Mac disk (IMG_3507.MOV and IMG_3507.mov are two clips):
    # a second file with the same lower-cased name gets the Drive id tacked on so both survive.
    seen = {}
    for f in files:
        seen.setdefault(f["name"].lower(), []).append(f["id"])
    got = 0
    for f in files:
        name = f["name"]
        if len(seen[name.lower()]) > 1 and f["id"] != seen[name.lower()][0]:
            name = f"{Path(name).stem}-{f['id'][:6]}{Path(name).suffix}"
        ext = Path(name).suffix.lower()
        if f["kind"] not in ("image", "video") and not f["mime"].startswith("application/vnd.google-apps"):
            continue
        folder = c.dir / ("brand" if f["folder"].startswith("brand") else "raw")
        dest = folder / name
        if f["mime"].startswith("application/vnd.google-apps.document"):
            dest = folder / (Path(name).stem + ".txt")
            if dest.exists():
                continue
            r = gget(f"https://www.googleapis.com/drive/v3/files/{f['id']}/export", mimeType="text/plain")
            dest.write_bytes(r.content)
            got += 1
            continue
        if dest.exists() and dest.stat().st_size == int(f.get("size") or 0):
            continue
        r = gget(f"https://www.googleapis.com/drive/v3/files/{f['id']}", alt="media")
        if r.status_code != 200:
            print(f"  skip {name}: {r.status_code}")
            continue
        dest.write_bytes(r.content)
        got += 1
        if ext in (".heic", ".heif"):  # iPhone stills → sRGB JPEG next to the original
            out = dest.with_suffix(".jpg")
            subprocess.run(["sips", "-s", "format", "jpeg", "--matchTo", "/System/Library/ColorSync/Profiles/sRGB Profile.icc", str(dest), "--out", str(out)], capture_output=True)
        print(f"  pulled {name}")
    (c.dir / "brief.md").write_text(c.brief())
    print(f"pull: {got} new files · {scan.get('images', 0)} photos · {scan.get('videos', 0)} videos → {c.dir}")
    print(f"brief: {c.dir / 'brief.md'}")


# ---------------------------------------------------------------- transcribe
WHISPER_SNIPPET = r'''
import json, sys
from faster_whisper import WhisperModel
model = WhisperModel("medium.en", device="cpu", compute_type="int8")
for path, out in zip(sys.argv[1::2], sys.argv[2::2]):
    segs, _ = model.transcribe(path, word_timestamps=True, vad_filter=True)
    words, text = [], []
    for s in segs:
        text.append(s.text.strip())
        for w in (s.words or []):
            words.append({"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2)})
    json.dump({"clip": path.split("/")[-1], "text": " ".join(text), "words": words}, open(out, "w"), indent=1)
    print("transcribed", path.split("/")[-1], len(words), "words")
'''


def transcribe(c):
    vids = [p for p in sorted((c.dir / "raw").glob("*")) if p.suffix.lower() in VID]
    todo = [(p, c.dir / "transcripts" / (p.stem + ".json")) for p in vids if not (c.dir / "transcripts" / (p.stem + ".json")).exists()]
    if todo:
        if not WHISPER_PY.exists():
            sys.exit(f"whisper python missing: {WHISPER_PY}. Run `bash launch/setup.sh` once (installs faster-whisper into launch/.venv)")
        args = []
        for p, o in todo:
            args += [str(p), str(o)]
        subprocess.run([str(WHISPER_PY), "-c", WHISPER_SNIPPET, *args], check=True)
    tx = {}
    for p in vids:
        j = c.dir / "transcripts" / (p.stem + ".json")
        if j.exists():
            tx[p.name] = json.load(open(j))["text"]
    if tx:
        api("scan_note", accountId=c.id, transcripts=tx)
    (c.dir / "brief.md").write_text(Client(c.slug).brief())
    print(f"transcribe: {len(tx)} videos ({len(todo)} new)")


# ---------------------------------------------------------------- statics
TEMPLATES = {
    "hero-photo": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). Use the supplied photo as the full-bleed hero image, lightly graded, with a soft dark gradient rising from the bottom third. Over the gradient, one big headline in a very heavy WIDE grotesk display face (Archivo Black or Helvetica Black style, normal letter width, never condensed, never tall narrow Impact-style letters), white, left aligned: \"{headline}\". Under it one short line in medium weight: \"{sub}\". Bottom left: the company logo reproduced exactly as supplied, small, on a small white rounded label. Bottom right: a small pill button in {colour2} with white text \"{cta}\". Nothing else. No extra words anywhere.",
    "offer-card": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). Flat design: a solid {colour} background. Top left the company logo reproduced exactly as supplied, small, white version if the background is dark. Centre: one huge headline in a very heavy WIDE grotesk display face (Archivo Black style, never condensed), white: \"{headline}\". Below it three short lines each with a small {colour2} tick: \"{b1}\", \"{b2}\", \"{b3}\". Bottom: a wide rounded button in {colour2} with white text \"{cta}\". Generous margins, nothing else, no extra words.",
    "photo-split": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). Top 55% is the supplied photo, edge to edge, lightly graded. Bottom 45% is a solid {colour} panel. On the panel: one big headline in a very heavy WIDE grotesk display face (Archivo Black style, never condensed), white: \"{headline}\". One short line under it: \"{sub}\". Bottom row: the company logo reproduced exactly as supplied (small, white version on dark) on the left and a {colour2} pill button \"{cta}\" on the right. No other words.",
    "people-of": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). The supplied photo fills the frame, lightly graded. A big eyebrow line at the top in a {colour2} rounded label: \"{town_upper} HOMEOWNERS\" (or \"{town_upper} LOCALS\" if that reads better). Centre-left a very heavy WIDE grotesk headline (Archivo Black style, never condensed), white with a soft shadow: \"{headline}\". Bottom: small company logo exactly as supplied on a white label, and the line \"{proof}\" in a small white pill. Nothing else.",
    "before-after": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). Two supplied photos side by side as a before / after pair, each labelled with a small {colour2} tag reading BEFORE and AFTER in heavy wide capitals. Under the pair a solid {colour} band with one headline in a very heavy WIDE grotesk display face (Archivo Black style, never condensed), white: \"{headline}\", and a {colour2} pill button \"{cta}\". Company logo exactly as supplied, small, in the band on the left. No other words.",
    "review-card": "Make one finished Meta feed advert image, portrait 4:5, for {name} ({trade}, {town}). A warm off-white background. Top: five {colour2} stars in a row and the line \"{proof}\" in medium weight. Centre: one short customer-style headline in a very heavy WIDE grotesk display face (Archivo Black style, never condensed), near-black: \"{headline}\". Bottom third: the supplied photo in a rounded card with a soft shadow. Under it the company logo exactly as supplied, small, and a {colour2} pill button \"{cta}\". No invented customer names, no other words.",
}
CONSTRAINTS = ("\n\nConstraints. The FIRST supplied image is the company logo: reproduce it exactly, never redraw or restyle it, keep its colours. "
               "Use ONLY the words given in quotes above; no other text, no invented numbers, no prices unless quoted, no fake customer names. "
               "Typography: a very heavy WIDE grotesk display face with normal letter width, never condensed, never tall narrow Impact-style letters. "
               "Photos: use the supplied photos as they are (real work, real place), do not invent people, vehicles or jobs. British English. "
               "Clean, high contrast, readable on a phone at a glance, 4:5 portrait, print-sharp.")


def fill(tpl, c, headline, sub, cta, bullets, proof):
    b = (bullets + ["", "", ""])[:3]
    return tpl.format(name=c.name, trade=c.a.get("trade") or "", town=c.town or "your area", town_upper=(c.town or "LOCAL").upper(),
                      colour=c.brand.get("colour") or "#1B1B1B", colour2=c.brand.get("colour2") or "#FF3100", headline=headline, sub=sub, cta=cta,
                      b1=b[0] or "Free, no-obligation quote", b2=b[1] or "Local, fully insured", b3=b[2] or "Fast turnaround", proof=proof or "Rated 5 stars locally")


def photos_for(c, flag):
    if flag:
        return [c.dir / "raw" / x.strip() for x in flag.split(",") if x.strip()]
    imgs = [p for p in sorted((c.dir / "raw").glob("*")) if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")]
    imgs.sort(key=lambda p: p.stat().st_size, reverse=True)
    return imgs[:6]


def gen_image(prompt, refs, out, size="1024x1536", model="gpt-image-2"):
    files = [("image[]", (r.name, open(r, "rb"), mimetypes.guess_type(r.name)[0] or "image/png")) for r in refs]
    data = {"model": model, "prompt": prompt, "size": size, "n": "1", "quality": "high"}
    r = requests.post("https://api.openai.com/v1/images/edits", headers={"Authorization": f"Bearer {OPENAI}"}, data=data, files=files, timeout=600)
    j = r.json()
    if "data" not in j:
        print(f"  FAILED {out.name}: {str(j.get('error', j))[:300]}")
        return False
    raw = base64.b64decode(j["data"][0]["b64_json"])
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    # centre-crop to 4:5 and settle on 1080x1350
    W, H = im.size
    tw, th = (W, int(W * 1.25)) if H >= W * 1.25 else (int(H / 1.25), H)
    im = im.crop(((W - tw) // 2, (H - th) // 2, (W - tw) // 2 + tw, (H - th) // 2 + th)).resize((1080, 1350), Image.LANCZOS)
    im.save(out, "PNG", optimize=True)
    return True


def statics(c, args):
    if not OPENAI:
        sys.exit(f"OPENAI_API_KEY missing: add it to {ROOT / '.env'} (statics are drawn with GPT Image)")
    pdir = Path(args.get("--prompts") or (c.dir / "prompts"))
    copy = c.launch.get("copy") or {}
    titles = copy.get("titles") or [f"{c.profile.get('offer') or c.a.get('trade') or 'Our service'} in {c.town or 'your area'}"]
    landing = c.launch.get("landing") or {}
    cta = args.get("--cta") or landing.get("cta") or "Get a free quote"
    sub = landing.get("sub") or c.profile.get("why") or ""
    bullets = landing.get("bullets") or []
    proof = landing.get("proof") or c.profile.get("proof") or ""
    logo = c.logo()
    photos = photos_for(c, args.get("--photos"))
    prompts = sorted(pdir.glob("*.txt"))
    jobs = []
    if prompts:
        for p in prompts:
            jobs.append((p.stem, p.read_text(), photos[:2]))
    else:
        order = ["hero-photo", "offer-card", "photo-split", "people-of", "review-card"] + (["before-after"] if len(photos) >= 2 else [])
        for i, key in enumerate(order):
            headline = titles[i % len(titles)]
            refs = photos[i % max(1, len(photos)):][:1] if key != "before-after" else photos[:2]
            jobs.append((f"{i + 1:02d}-{key}", fill(TEMPLATES[key], c, headline, sub, cta, bullets, proof), refs))
            (pdir / f"{i + 1:02d}-{key}.txt").write_text(fill(TEMPLATES[key], c, headline, sub, cta, bullets, proof))
    todo = [(n, p, r) for n, p, r in jobs if not (c.dir / "statics" / f"{n}.png").exists()]
    cost = len(todo) * STATIC_COST_USD
    print(f"statics: {len(todo)} to generate (~${cost:.2f} on the OpenAI key) · logo: {logo.name if logo else 'NONE'} · photos: {len(photos)}")
    if not todo:
        return
    if "--yes" not in args:
        sys.exit("Add --yes to spend it (cost check rule).")
    for n, prompt, refs in todo:
        refs = ([logo] if logo else []) + [r for r in refs if r.exists()]
        full = prompt + CONSTRAINTS if "Constraints." not in prompt else prompt
        if not logo:  # no logo in 01 Brand yet: never let the model invent one (it drew a fake "TEST" mark on 18 Nov 2026)
            full = re.sub(r"the company logo[^.,;]*", f'the company name "{c.name}" set small in the same heavy wide grotesk', full, flags=re.I)
            full = full.replace("The FIRST supplied image is the company logo: reproduce it exactly, never redraw or restyle it, keep its colours. ", "Do not draw any logo or brand mark. ")
        ok = gen_image(full, refs, c.dir / "statics" / f"{n}.png", model=args.get("--model") or "gpt-image-2")
        print(f"  {'made' if ok else 'skip'} {n}.png")


# ---------------------------------------------------------------- videos
def videos(c, args):
    sys.path.insert(0, str(HERE))
    import video_build  # noqa: E402
    clips = [c.dir / "raw" / x.strip() for x in args["--clips"].split(",")] if args.get("--clips") else [p for p in sorted((c.dir / "raw").glob("*")) if p.suffix.lower() in VID]
    clips = [p for p in clips if p.exists()]
    if not clips:
        print("videos: no clips in raw/")
        return
    landing = c.launch.get("landing") or {}
    cta = args.get("--cta") or landing.get("cta") or f"Book your free quote with {c.name}"
    job = dict(name=c.slug, clips=[str(p) for p in clips], transcripts=str(c.dir / "transcripts"), out=str(c.dir / "videos"), work=str(c.dir / "work"),
               ink=c.brand.get("colour") or "#1B1B1B", accent=c.brand.get("colour2") or "#FF3100", logo=str(c.logo()) if c.logo() else None, cta=cta,
               mode=args.get("--mode") or "both", draft="--draft" in args, ffmpeg=str(FF))
    made = video_build.run_job(job)
    print(f"videos: {len(made)} files → {c.dir / 'videos'}")


# ---------------------------------------------------------------- push
def thumb_data_url(path, kind, work):
    if kind == "video":
        frame = work / (path.stem + "-thumb.jpg")
        subprocess.run([str(FF), "-v", "error", "-y", "-ss", "1.0", "-i", str(path), "-frames:v", "1", "-q:v", "3", str(frame)], capture_output=True)
        src = frame
    else:
        src = path
    im = Image.open(src).convert("RGB")
    im.thumbnail((360, 450))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=78)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(), im.size


def probe(path):
    r = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", str(path)], capture_output=True, text=True)
    try:
        j = json.loads(r.stdout)
        s = j["streams"][0]
        return int(s["width"]), int(s["height"]), float(j["format"]["duration"])
    except Exception:
        return None, None, None


def drive_upload(path, folder_id, name=None, convert_to=None, data=None, mime=None):
    """Resumable upload into a Drive folder. data= uploads bytes instead of the file; convert_to= a Google type
    (e.g. application/vnd.google-apps.document for an HTML report that should open as a Google Doc)."""
    mime = mime or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    body = data if data is not None else path.read_bytes()
    size = len(body)
    meta = {"name": name or path.name, "parents": [folder_id]}
    if convert_to:
        meta["mimeType"] = convert_to
    r = requests.post("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true",
                      headers={"authorization": f"Bearer {gtoken()}", "content-type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)},
                      json=meta, timeout=120)
    loc = r.headers.get("location")
    if not loc:
        sys.exit(f"upload session failed: {r.status_code} {r.text[:200]}")
    up = requests.put(loc, data=body, headers={"content-type": mime, "content-length": str(size)}, timeout=3600)
    if up.status_code not in (200, 201):
        sys.exit(f"upload failed: {up.status_code} {up.text[:200]}")
    return up.json()["id"]


def md_to_html(md):
    """Enough Markdown for a report: headings, bullets, numbered lists, bold, paragraphs."""
    import html as _h
    out, lst = [], None
    def close():
        nonlocal lst
        if lst:
            out.append(f"</{lst}>"); lst = None
    for line in md.splitlines():
        t = line.rstrip()
        if not t.strip():
            close(); continue
        esc = _h.escape(t.strip())
        esc = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", esc)
        m = re.match(r"^(#{1,3})\s+(.*)", t.strip())
        if m:
            close(); out.append(f"<h{len(m.group(1))}>{esc[len(m.group(1)) + 1:]}</h{len(m.group(1))}>"); continue
        if re.match(r"^[-*]\s+", t.strip()):
            if lst != "ul": close(); out.append("<ul>"); lst = "ul"
            out.append(f"<li>{esc[2:]}</li>"); continue
        if re.match(r"^\d+[.)]\s+", t.strip()):
            if lst != "ol": close(); out.append("<ol>"); lst = "ol"
            item = re.sub(r"^\d+[.)]\s+", "", esc)
            out.append(f"<li>{item}</li>"); continue
        close(); out.append(f"<p>{esc}</p>")
    close()
    return "<html><body style=\"font-family:Arial,sans-serif;font-size:11pt\">" + "\n".join(out) + "</body></html>"


def report(c, args, path):
    """A report into the client's Drive '07 Reports & learnings'. .md / .html open as a Google Doc; anything else is filed as is. Shows on app → Reports."""
    folder = c.drive.get("reports")
    if not folder:
        sys.exit("this client has no Drive folders yet (app → client → Settings → Drive → Create)")
    p = Path(path).expanduser()
    if not p.exists():
        sys.exit(f"no such file {p}")
    name = args.get("--name") or p.stem.replace("-", " ").replace("_", " ")
    if p.suffix.lower() in (".md", ".html", ".htm"):
        html = md_to_html(p.read_text()) if p.suffix.lower() == ".md" else p.read_text()
        fid = drive_upload(p, folder, name=name, convert_to="application/vnd.google-apps.document", data=html.encode("utf-8"), mime="text/html")
        print(f"Google Doc: https://docs.google.com/document/d/{fid}/edit")
    else:
        fid = drive_upload(p, folder, name=name + p.suffix)
        print(f"filed: https://drive.google.com/file/d/{fid}/view")
    print(f"folder: https://drive.google.com/drive/folders/{folder}   ·   app: {APP}/reports")


def push(c):
    out_folder = c.drive.get("output")
    if not out_folder:
        sys.exit("client has no 05 Creative output folder id (rebuild Drive from Manage)")
    ledger_p = c.dir / "pushed.json"
    ledger = json.load(open(ledger_p)) if ledger_p.exists() else {}
    rows = []
    for kind, folder, exts in (("static", "statics", (".png", ".jpg", ".jpeg")), ("video", "videos", (".mp4",))):
        for p in sorted((c.dir / folder).glob("*")):
            if p.suffix.lower() not in exts or p.name.startswith("."):
                continue
            key = f"{folder}/{p.name}"
            if key in ledger and ledger[key].get("size") == p.stat().st_size:
                continue
            fid = drive_upload(p, out_folder)
            thumb, _ = thumb_data_url(p, kind, c.dir / "work")
            if kind == "video":
                w, h, d = probe(p)
            else:
                w, h = Image.open(p).size
                d = None
            fmt = "9x16" if (w and h and h > w * 1.5) else "1x1" if (w and h and abs(w - h) < 10) else "4x5" if (w and h and h > w) else "16x9"
            headline = re.sub(r"^\d+-", "", p.stem).replace("-", " ").replace("_", " ").strip().capitalize()
            rows.append(dict(kind=kind, name=p.name, format=fmt, width=w, height=h, duration_s=d, drive_file_id=fid, thumb=thumb, headline=headline))
            ledger[key] = {"id": fid, "size": p.stat().st_size, "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
            json.dump(ledger, open(ledger_p, "w"), indent=1)
            print(f"  uploaded {p.name} → {fid}")
    if rows:
        j = api("register", accountId=c.id, rows=rows)
        print(f"push: {j.get('message')}")
    else:
        print("push: nothing new")


# ---------------------------------------------------------------- generate / doc
def generate(c, args):
    """Claude writes the landing page copy, the quiz questions and the ad copy from the profile, offer, transcripts and proof.
    Runs in the app (api/launch generate); the key comes from Vercel when set, else from .env through this call."""
    key = ANTHROPIC
    j = api("generate", accountId=c.id, anthropic_key=key, what=args.get("--what") or "all")
    print("generate:", j.get("message"))
    land = (j.get("landing") or {})
    if land:
        print("  headline:", land.get("headline"))
        for q in land.get("questions") or []:
            print("  Q:", q.get("q"), "·", ", ".join(o.get("label", "") if isinstance(o, dict) else str(o) for o in q.get("options", [])))
    for i, b_ in enumerate((j.get("copy") or {}).get("bodies") or []):
        print(f"  body {i + 1}:", b_.replace(chr(10), " / ")[:160])
    print("  titles:", (j.get("copy") or {}).get("titles"))


def doc(c):
    j = api("doc", accountId=c.id)
    print("doc:", j.get("url"))


# ---------------------------------------------------------------- copy / status
def copy_step(c, args):
    f = args.get("--file")
    if f:
        j = json.load(open(f))
        print(api("copy", accountId=c.id, copy=j)["message"])
        return
    print(c.brief())
    print("\nWrite the copy per .claude/skills/launch-client/SKILL.md, save as clients/%s/copy.json\n{\"bodies\":[...3],\"titles\":[...3],\"descriptions\":[\"...\"]}\nthen: python3 launch/launch.py %s copy --file clients/%s/copy.json" % (c.slug, c.slug, c.slug))


def status(c):
    L, a = c.launch, c.a
    meta = a.get("meta") or {}
    cr = c.creatives
    rows = [
        ("Ad account", bool(meta.get("ad_account_id") and meta.get("page_id")), f"{meta.get('ad_account_id') or '-'} page {meta.get('page_id') or '-'}"),
        ("Drive", bool(c.drive.get("raw")), c.drive.get("url") or ""),
        ("Scanned", bool(L.get("scan", {}).get("at")), f"{L.get('scan', {}).get('images', 0)} photos · {L.get('scan', {}).get('videos', 0)} videos · {len(L.get('scan', {}).get('transcripts') or {})} transcribed"),
        ("Copy", bool((L.get("copy") or {}).get("bodies")), f"{len((L.get('copy') or {}).get('bodies') or [])} bodies"),
        ("Statics", any(x["kind"] == "static" for x in cr), f"{sum(x['kind'] == 'static' for x in cr)}"),
        ("Videos", any(x["kind"] == "video" for x in cr), f"{sum(x['kind'] == 'video' for x in cr)}"),
        ("Approved", any(x["status"] in ("approved", "published") for x in cr), f"{sum(x['status'] in ('approved', 'published') for x in cr)}"),
        ("Landing", (L.get("landing") or {}).get("status") == "live", (L.get("landing") or {}).get("url") or ""),
        ("CRM tested", bool((L.get("crm") or {}).get("tested_at")), ""),
        ("Ads Manager", bool((L.get("campaign") or {}).get("ads")), f"{len((L.get('campaign') or {}).get('ads') or {})} ads · {(L.get('campaign') or {}).get('status') or ''}"),
    ]
    for label, ok, sub in rows:
        print(f"  [{'x' if ok else ' '}] {label:12s} {sub}")
    print(f"  app: {APP}/clients/{c.slug}/launch")


# ---------------------------------------------------------------- Library (templates, migration 0014)
KINDS = ("landing", "video", "static", "copy", "other")


def parse_flags(argv):
    """['--kind', 'landing', 'x', '--json'] → ({'--kind': 'landing', '--json': True}, ['x'])"""
    flags, rest, i = {}, [], 0
    while i < len(argv):
        t = argv[i]
        if t.startswith("--"):
            if i + 1 < len(argv) and not argv[i + 1].startswith("--"):
                flags[t] = argv[i + 1]
                i += 1
            else:
                flags[t] = True
        else:
            rest.append(t)
        i += 1
    return flags, rest


def tpl_find(ref):
    rows = api("templates")["templates"]
    hit = [t for t in rows if t["id"] == ref or t["id"].startswith(ref) or t["name"].lower() == ref.lower()]
    if not hit:
        hit = [t for t in rows if ref.lower() in t["name"].lower()]
    if len(hit) != 1:
        sys.exit(f"{len(hit)} templates match '{ref}'" + (": " + " | ".join(t["name"] for t in hit[:8]) if hit else ""))
    return hit[0]


def tpl_print(t, full=False):
    print(f"\n[{t['kind']}] {t['name']}   id {t['id'][:8]} · {t['status']} · used by {t.get('used_by', 0)} client(s)")
    if t.get("summary"):
        print(f"  {t['summary']}")
    if t.get("tags"):
        print(f"  tags: {', '.join(t['tags'])}")
    if t.get("source"):
        print(f"  source: {t['source']}")
    if t.get("preview_url"):
        print(f"  example: {t['preview_url']}")
    if t.get("notes"):
        print(f"  notes: {t['notes']}")
    if t.get("verdict"):
        print(f"  verdict: {t['verdict']}")
    spec = t.get("spec") or {}
    land = spec.get("landing")
    if full:
        print("  spec:")
        print("  " + json.dumps(spec, indent=1, ensure_ascii=False).replace("\n", "\n  "))
    elif land:
        print(f"  page: \"{land.get('headline')}\" · {len(land.get('questions') or [])} questions · add-ons {spec.get('addons') or []} · CTA {land.get('cta')}")
    elif spec:
        print(f"  spec keys: {', '.join(list(spec.keys())[:10])}")


def library_cmd(argv):
    flags, rest = parse_flags(argv)
    kind = next((a for a in rest if a in KINDS), None)
    status = "retired" if "--retired" in flags else "active"
    payload = {"status": status}
    if kind:
        payload["kind"] = kind
    rows = api("templates", **payload)["templates"]
    if "--json" in flags:
        print(json.dumps(rows, indent=1, ensure_ascii=False))
        return
    print(f"Library · {status} · {kind or 'all kinds'} · {len(rows)}")
    for t in rows:
        tpl_print(t)
    if not rows:
        print("  (empty) · add one: launch.py template add --kind landing --name '…' --from <slug>/<campaign>")
    print(f"\nfull recipe: launch.py template show <name>   ·   app: {APP}/library")


def template_cmd(argv):
    if not argv:
        sys.exit("template show|add|edit|retire|restore|use …  (see --help text at the top of launch.py)")
    sub, flags_rest = argv[0], argv[1:]
    flags, rest = parse_flags(flags_rest)
    if sub == "show":
        tpl_print(tpl_find(rest[0]), full=True)
        return
    if sub in ("retire", "restore"):
        t = tpl_find(rest[0])
        payload = {"id": t["id"], "status": "retired" if sub == "retire" else "active"}
        if flags.get("--why"):
            payload["verdict"] = flags["--why"]
        elif sub == "retire":
            sys.exit("say why: template retire <name> --why \"…\"  (Claude reads it so the same thing is not built again)")
        print(api("template_status", **payload)["message"])
        return
    if sub == "use":
        t = tpl_find(rest[0])
        payload = {"id": t["id"]}
        if flags.get("--campaign"):
            slug, _, cref = flags["--campaign"].partition("/")
            payload["campaignId"] = Client(slug).campaign(cref or None)["id"]
        if flags.get("--creative"):
            slug, _, cref = flags["--creative"].partition("/")
            payload["creativeId"] = Client(slug).creative(cref)["id"]
        print(api("template_use", **payload)["message"])
        return
    if sub in ("add", "edit"):
        payload = {}
        for flag, key in (("--kind", "kind"), ("--name", "name"), ("--summary", "summary"), ("--tags", "tags"), ("--source", "source"), ("--preview-url", "preview_url"), ("--notes", "notes")):
            if flags.get(flag) not in (None, True):
                payload[key] = flags[flag]
        if flags.get("--spec"):
            payload["spec"] = json.load(open(flags["--spec"]))
        if flags.get("--preview"):
            pth = Path(flags["--preview"])
            kind = "video" if pth.suffix.lower() in VID else "static"
            payload["preview"], _ = thumb_data_url(pth, kind, Path("/tmp"))
        stamp = {}
        if flags.get("--from"):
            slug, _, cref = flags["--from"].partition("/")
            camp = Client(slug).campaign(cref or None)
            payload["from_campaign_id"] = camp["id"]
            payload.setdefault("kind", "landing")
            stamp["campaignId"] = camp["id"]
        if flags.get("--from-creative"):
            slug, _, cref = flags["--from-creative"].partition("/")
            cr = Client(slug).creative(cref)
            payload["from_creative_id"] = cr["id"]
            payload.setdefault("kind", cr["kind"])
            stamp["creativeId"] = cr["id"]
        if sub == "edit":
            payload["id"] = tpl_find(rest[0])["id"]
        elif "kind" not in payload or "name" not in payload:
            sys.exit("template add needs --kind and --name (or --from / --from-creative, which fill them)")
        j = api("template_save", **payload)
        t = j["template"]
        print(f"{j['message']} · id {t['id']}")
        if flags.get("--file"):
            f = Path(flags["--file"]).expanduser()
            if not f.exists():
                sys.exit(f"no such file {f}")
            folder = api("template_drive", id=t["id"])
            drive_upload(f, folder["drive_folder_id"])
            print(f"{f.name} → {folder['drive_url']}")
        elif t.get("drive_url"):
            print(f"Drive folder: {t['drive_url']}")
        if stamp and sub == "add":
            print(api("template_use", id=t["id"], **stamp)["message"])
        print(f"app: {APP}/library")
        return
    sys.exit(f"unknown template command {sub}")


# ---------------------------------------------------------------- the Status tab (go-live checklist)
GOLIVE_KEYS = ["ad_account", "page_pixel", "offer", "copy", "landing", "pixel_on_page", "handoff", "routing", "creatives", "campaign", "ads_utm", "ads_review", "ads_live"]


def crm_cmd(argv):
    flags, rest = parse_flags(argv)
    group = next((a for a in rest if a in ("open", "won", "lost", "all")), "open")
    rows = api("prospects", group=group, q=flags.get("--q") or "")["prospects"]
    if "--json" in flags:
        print(json.dumps(rows, indent=1, ensure_ascii=False))
        return
    print(f"Sales CRM · {group} · {len(rows)}")
    for p in rows:
        nxt = (p.get("next_action") or "") + (f" by {p['next_at'][:10]}" if p.get("next_at") else "")
        bits = [p["status"], p.get("contact_name") or "", p.get("phone") or p.get("email") or "", f"${float(p['value_gbp']):g}/mo" if p.get("value_gbp") else "", nxt.strip()]
        print(f"  {p['name'][:34]:<34} " + " · ".join(b for b in bits if b))
    if not rows:
        print("  (empty)")
    print(f"\napp: {APP}/crm   ·   prospect add --name … | prospect move \"<name>\" <status> [--note …] | prospect note \"<name>\" \"…\"")


def prospect_cmd(argv):
    if not argv:
        sys.exit("prospect add|move|note|edit …  (see the usage text at the top of launch.py)")
    sub, flags_rest = argv[0], argv[1:]
    flags, rest = parse_flags(flags_rest)
    payload = {}
    for flag, key in (("--name", "name"), ("--contact", "contact_name"), ("--phone", "phone"), ("--email", "email"), ("--trade", "trade"), ("--area", "area"), ("--website", "website"),
                      ("--source", "source"), ("--value", "value_gbp"), ("--call", "call_at"), ("--next", "next_action"), ("--next-at", "next_at"), ("--note", "note"), ("--about", "notes"), ("--status", "status")):
        if flags.get(flag) not in (None, True):
            payload[key] = flags[flag]
    if sub == "add":
        if "name" not in payload:
            sys.exit('prospect add --name "Smith Roofing" [--contact …] [--phone …] [--email …] [--trade …] [--area …] [--value 497] [--status new]')
    elif sub == "move":
        if len(rest) < 2:
            sys.exit('prospect move "<name>" <status>   (new contacted call_booked no_show pitched follow_up won not_now lost)')
        payload["name"], payload["status"], payload["only_existing"] = rest[0], rest[1], True
    elif sub == "note":
        if len(rest) < 2:
            sys.exit('prospect note "<name>" "what happened"')
        payload["name"], payload["note"], payload["only_existing"] = rest[0], rest[1], True
    elif sub == "edit":
        if not rest:
            sys.exit('prospect edit "<name>" --phone … --value … --next "…" --next-at YYYY-MM-DD')
        payload["name"], payload["only_existing"] = rest[0], True
    else:
        sys.exit(f"unknown prospect command {sub}")
    j = api("prospect_save", **payload)
    print(j["message"])
    print(f"app: {APP}/crm")


def golive_key(text):
    """'ads live' / 'Ads live' / 'ads_live' / 'utm' → a checklist key."""
    t = text.strip().lower().replace(" ", "_").replace("-", "_")
    if t in GOLIVE_KEYS:
        return t
    hits = [k for k in GOLIVE_KEYS if t in k or k in t]
    if len(hits) == 1:
        return hits[0]
    sys.exit(f"which row? '{text}' matches {hits or 'nothing'}; keys: {' '.join(GOLIVE_KEYS)}")


def print_golive(rows, c, camp):
    for n, it in enumerate(rows, 1):
        mark = "x" if it["done"] else ("?" if it["auto"] is None else " ")
        hand = ""
        if it.get("manual") and it["auto"] is not True:
            m = it["manual"]
            hand = f"  (ticked by hand{' · ' + m['by'].split('@')[0] if m.get('by') else ''}{' · ' + m['note'] if m.get('note') else ''})"
        print(f"  [{mark}] {n:2d}. {it['label']:40s} {it['detail'][:110]}{hand}")
    done = sum(1 for r in rows if r["done"])
    nxt = next((r["label"] for r in rows if not r["done"]), None)
    print(f"  {done} of {len(rows)} done" + (f" · next: {nxt}" if nxt else " · everything ticked") + f" · app: {APP}/clients/{c.slug}/status" + (f"?campaign={camp['slug']}" if camp else ""))


def _golive_payload(c, args):
    payload = {"accountId": c.id}
    camp = c.campaign(args.get("--campaign")) if c.campaigns else None
    if camp:
        payload["campaignId"] = camp["id"]
        print(f"  campaign: {camp['name']} ({camp['slug']})")
    return payload, camp


def todo(c, args):
    payload, camp = _golive_payload(c, args)
    print_golive(api("golive", **payload)["golive"], c, camp)


def check(c, args):
    payload, camp = _golive_payload(c, args)
    j = api("check", **payload)
    print(f"  {j['message']}")
    print_golive(j["golive"], c, camp)


def mark(c, args, key, done=True):
    payload, camp = _golive_payload(c, args)
    j = api("check_mark", key=golive_key(key), done=done, note=args.get("--note", ""), **payload)
    print(f"  {j['message']}")
    print_golive(j["golive"], c, camp)


def main():
    argv = sys.argv[1:]
    if argv and argv[0] == "library":
        return library_cmd(argv[1:])
    if argv and argv[0] == "template":
        return template_cmd(argv[1:])
    if argv and argv[0] == "crm":
        return crm_cmd(argv[1:])
    if argv and argv[0] == "prospect":
        return prospect_cmd(argv[1:])
    if not argv:
        sys.exit(__doc__)
    slug = argv[0]
    steps, args, i = [], {}, 1
    while i < len(argv):
        t = argv[i]
        if t.startswith("--"):
            if t in ("--yes", "--draft"):
                args[t] = True
            else:
                args[t] = argv[i + 1]
                i += 1
        else:
            steps.append(t)
        i += 1
    c = Client(slug)
    print(f"{c.name} ({slug})")
    # `done <key>` / `undo <key>` take the next token as the row
    queue, k = [], 0
    while k < len(steps):
        if steps[k] in ("done", "undo", "report"):
            if k + 1 >= len(steps):
                sys.exit(f"{steps[k]} needs a row, e.g. `{steps[k]} ads_live`" if steps[k] != "report" else "report needs a file, e.g. `report work/nov-report.md`")
            queue.append((steps[k], steps[k + 1])); k += 2
        else:
            queue.append((steps[k], None)); k += 1
    for s, arg in queue or [("status", None)]:
        print(f"── {s}" + (f" {arg}" if arg else ""))
        if s == "pull":
            pull(c)
        elif s == "transcribe":
            transcribe(c)
        elif s == "statics":
            statics(Client(slug), args)
        elif s == "videos":
            videos(Client(slug), args)
        elif s == "push":
            push(c)
        elif s == "copy":
            copy_step(c, args)
        elif s == "generate":
            generate(c, args)
        elif s == "doc":
            doc(c)
        elif s == "status":
            status(Client(slug))
        elif s == "check":
            check(Client(slug), args)
        elif s == "todo":
            todo(Client(slug), args)
        elif s == "done":
            mark(Client(slug), args, arg, True)
        elif s == "undo":
            mark(Client(slug), args, arg, False)
        elif s == "report":
            report(c, args, arg)
        else:
            sys.exit(f"unknown step {s}")


if __name__ == "__main__":
    main()
