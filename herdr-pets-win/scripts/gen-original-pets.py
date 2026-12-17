import math
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_SHEETS = os.path.join(ROOT, "assets", "sheets")
OUT_FRAMES = os.path.join(ROOT, "assets", "frames")


def make_strip(frames, out_path):
    cw, ch = frames[0].size
    strip = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.paste(f, (i * cw, 0), f)
    strip.save(out_path)


def add_outline(img, color, radius_px):
    # Clean uniform matte outline around alpha silhouette
    alpha = img.split()[3]
    expanded = alpha.filter(ImageFilter.MaxFilter(radius_px * 2 + 1))
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    fill = Image.new("RGBA", img.size, color)
    out.paste(fill, (0, 0), expanded)
    out = Image.alpha_composite(out, img)
    return out


def draw_eyes(d, cx, cy, spacing, ew, eh, color, mode="normal", s=2):
    lx, rx = cx - spacing, cx + spacing
    if mode == "resting":
        for x in (lx, rx):
            d.rounded_rectangle([x - ew * 1.15, cy - 3 * s, x + ew * 1.15, cy + 3 * s], radius=3 * s, fill=color)
    elif mode == "celebrate":
        for x in (lx, rx):
            pts = [
                (x - ew * 1.15, cy + eh * 0.32),
                (x, cy - eh * 0.45),
                (x + ew * 1.15, cy + eh * 0.32),
            ]
            d.line(pts, fill=color, width=int(6 * s), joint="curve")
            for p in pts:
                r = 3 * s
                d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=color)
    elif mode == "blocked":
        for x in (lx, rx):
            d.ellipse([x - ew * 1.05, cy - eh * 1.15, x + ew * 1.05, cy + eh * 1.15], fill=color)
            # Tiny sparkle shine
            d.ellipse([x - ew * 0.45, cy - eh * 0.65, x + ew * 0.05, cy - eh * 0.15], fill=(255, 255, 255, 255))
    else:
        for x in (lx, rx):
            d.rounded_rectangle([x - ew * 0.85, cy - eh, x + ew * 0.85, cy + eh], radius=ew * 0.85, fill=color)
            d.ellipse([x - ew * 0.35, cy - eh * 0.55, x + ew * 0.1, cy - eh * 0.1], fill=(255, 255, 255, 230))


# =========================================================================
# 1. MOCHI — Soft Cream-Peach Squishy Cat-Bun
# =========================================================================
def draw_mochi(pose="working", frame=0):
    W, H = 520, 560
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    cream = (255, 238, 214, 255)
    shade = (247, 214, 178, 255)
    ear_in = (255, 176, 188, 255)
    blush = (255, 162, 180, 220)
    eye = (44, 34, 40, 255)
    paw = (242, 198, 158, 255)
    outline = (166, 128, 106, 255)

    cx = cw // 2
    foot_y = int(ch * 0.82)

    sx, sy, hop, tilt = 1.0, 1.0, 0, 0.0
    arm_l, arm_r = 0, 0
    foot_l, foot_r = 0, 0
    eye_mode = "normal"

    if pose == "working":
        seq = [(-5, -10, 1.0, 1.02, 14, -14), (0, 0, 1.02, 0.98, 0, 0), (5, -10, 1.0, 1.02, -14, 14), (0, 0, 1.02, 0.98, 0, 0)]
        tilt, hop, sx, sy, foot_l, foot_r = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        hop = -14 if frame % 2 == 0 else -24
        arm_r = -65 if frame % 2 == 0 else -82
        tilt = -3 if frame % 2 == 0 else 3
    elif pose == "celebrate":
        eye_mode = "celebrate"
        seq = [(-8, -34, 0.95, 1.06), (0, -8, 1.04, 0.95), (8, -34, 0.95, 1.06), (0, 0, 1.02, 0.98)]
        tilt, hop, sx, sy = seq[frame % 4]
        arm_l, arm_r = -72, -72
    else:
        eye_mode = "resting"
        sx = 1.12 if frame % 2 == 0 else 1.15
        sy = 0.78 if frame % 2 == 0 else 0.75

    bw = int(140 * S * sx)
    bh = int(185 * S * sy)
    by = foot_y - bh + hop * S

    # Feet (hidden in resting)
    if pose != "resting":
        d.ellipse([cx - int(bw * 0.52) + foot_l * S, foot_y - 26 * S + hop * S, cx - int(bw * 0.14) + foot_l * S, foot_y + 10 * S + hop * S], fill=paw)
        d.ellipse([cx + int(bw * 0.14) + foot_r * S, foot_y - 26 * S + hop * S, cx + int(bw * 0.52) + foot_r * S, foot_y + 10 * S + hop * S], fill=paw)

    # Stubby arms
    al_y = by + int(bh * 0.45) + arm_l * S
    ar_y = by + int(bh * 0.45) + arm_r * S
    d.ellipse([cx - bw - 18 * S, al_y, cx - bw + 44 * S, al_y + 62 * S], fill=cream)
    d.ellipse([cx + bw - 44 * S, ar_y, cx + bw + 18 * S, ar_y + 62 * S], fill=cream)

    # Little cat-bun ears
    for side in (-1, 1):
        ex = cx + side * int(bw * 0.58)
        ey = by + int(bh * 0.08)
        ear_poly = [(ex - 36 * S, ey + 34 * S), (ex + side * 6 * S, ey - 38 * S), (ex + 36 * S, ey + 34 * S)]
        d.polygon(ear_poly, fill=cream)
        in_poly = [(ex - 18 * S, ey + 24 * S), (ex + side * 3 * S, ey - 16 * S), (ex + 18 * S, ey + 24 * S)]
        d.polygon(in_poly, fill=ear_in)

    # Main squishy body
    d.rounded_rectangle([cx - bw, by, cx + bw, by + bh], radius=int(bh * 0.48), fill=cream)
    # Soft bottom belly shade
    d.chord([cx - bw + 6 * S, by + int(bh * 0.45), cx + bw - 6 * S, by + bh], 0, 180, fill=shade)

    # Blush cheeks
    face_y = by + int(bh * 0.48)
    d.ellipse([cx - 102 * S, face_y + 10 * S, cx - 56 * S, face_y + 38 * S], fill=blush)
    d.ellipse([cx + 56 * S, face_y + 10 * S, cx + 102 * S, face_y + 38 * S], fill=blush)

    # Eyes
    draw_eyes(d, cx, face_y, 52 * S, 15 * S, 22 * S, eye, mode=eye_mode, s=S)

    # Tiny w-smile
    if pose != "resting":
        my = face_y + 22 * S
        d.arc([cx - 16 * S, my - 6 * S, cx, my + 12 * S], 0, 180, fill=eye, width=4 * S)
        d.arc([cx, my - 6 * S, cx + 16 * S, my + 12 * S], 0, 180, fill=eye, width=4 * S)

    img = add_outline(img, outline, 5 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


# =========================================================================
# 2. DUCK — Plump Sunny Yellow Duckling
# =========================================================================
def draw_duck(pose="working", frame=0):
    W, H = 520, 560
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    yellow = (255, 224, 88, 255)
    shade = (244, 192, 48, 255)
    beak = (248, 134, 48, 255)
    blush = (255, 164, 158, 220)
    eye = (44, 34, 28, 255)
    outline = (176, 128, 36, 255)

    cx = cw // 2
    foot_y = int(ch * 0.83)

    sx, sy, hop, tilt = 1.0, 1.0, 0, 0.0
    wing_l, wing_r = 0, 0
    foot_l, foot_r = 0, 0
    eye_mode = "normal"

    if pose == "working":
        seq = [(-6, -12, 1.0, 1.02, 16, -16, -10, 10), (0, 0, 1.02, 0.98, 0, 0, 0, 0), (6, -12, 1.0, 1.02, -16, 16, 10, -10), (0, 0, 1.02, 0.98, 0, 0, 0, 0)]
        tilt, hop, sx, sy, foot_l, foot_r, wing_l, wing_r = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        hop = -14 if frame % 2 == 0 else -26
        wing_r = -64 if frame % 2 == 0 else -80
        wing_l = -18
        tilt = -3 if frame % 2 == 0 else 3
    elif pose == "celebrate":
        eye_mode = "celebrate"
        seq = [(-8, -34, 0.96, 1.06), (0, -8, 1.04, 0.96), (8, -34, 0.96, 1.06), (0, 0, 1.02, 0.98)]
        tilt, hop, sx, sy = seq[frame % 4]
        wing_l, wing_r = -68, -68
    else:
        eye_mode = "resting"
        sx = 1.12 if frame % 2 == 0 else 1.15
        sy = 0.80 if frame % 2 == 0 else 0.77

    bw = int(134 * S * sx)
    bh = int(196 * S * sy)
    by = foot_y - bh - 12 * S + hop * S

    # Little orange feet
    if pose != "resting":
        d.ellipse([cx - 82 * S + foot_l * S, foot_y - 24 * S + hop * S, cx - 16 * S + foot_l * S, foot_y + 12 * S + hop * S], fill=beak)
        d.ellipse([cx + 16 * S + foot_r * S, foot_y - 24 * S + hop * S, cx + 82 * S + foot_r * S, foot_y + 12 * S + hop * S], fill=beak)

    # Wings
    wl_y = by + int(bh * 0.45) + wing_l * S
    wr_y = by + int(bh * 0.45) + wing_r * S
    d.ellipse([cx - bw - 26 * S, wl_y, cx - bw + 54 * S, wl_y + 72 * S], fill=shade)
    d.ellipse([cx + bw - 54 * S, wr_y, cx + bw + 26 * S, wr_y + 72 * S], fill=shade)

    # Cute hair tuft on top
    d.ellipse([cx - 24 * S, by - 26 * S, cx + 10 * S, by + 20 * S], fill=yellow)
    d.ellipse([cx - 4 * S, by - 34 * S, cx + 28 * S, by + 16 * S], fill=yellow)

    # Round plump body
    d.ellipse([cx - bw, by, cx + bw, by + bh], fill=yellow)
    d.chord([cx - bw + 6 * S, by + int(bh * 0.48), cx + bw - 6 * S, by + bh], 0, 180, fill=shade)

    # Face
    face_y = by + int(bh * 0.44)
    d.ellipse([cx - 102 * S, face_y + 12 * S, cx - 58 * S, face_y + 38 * S], fill=blush)
    d.ellipse([cx + 58 * S, face_y + 12 * S, cx + 102 * S, face_y + 38 * S], fill=blush)
    draw_eyes(d, cx, face_y, 50 * S, 14 * S, 21 * S, eye, mode=eye_mode, s=S)

    # Plump orange beak
    d.rounded_rectangle([cx - 34 * S, face_y + 14 * S, cx + 34 * S, face_y + 46 * S], radius=16 * S, fill=beak)

    img = add_outline(img, outline, 5 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


# =========================================================================
# 3. JELLY — Bouncy Aqua-Mint Crystal Slime
# =========================================================================
def draw_jelly(pose="working", frame=0):
    W, H = 520, 560
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    mint = (114, 236, 216, 255)
    deep = (64, 198, 182, 255)
    shine = (224, 255, 250, 235)
    blush = (255, 152, 178, 220)
    eye = (28, 62, 68, 255)
    outline = (42, 138, 134, 255)

    cx = cw // 2
    foot_y = int(ch * 0.84)

    sx, sy, hop, tilt = 1.0, 1.0, 0, 0.0
    eye_mode = "normal"

    if pose == "working":
        seq = [(0.92, 1.12, -22, -4), (1.06, 0.92, 0, 0), (0.92, 1.12, -22, 4), (1.06, 0.92, 0, 0)]
        sx, sy, hop, tilt = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        sx, sy, hop, tilt = (0.94, 1.10, -18, -4) if frame % 2 == 0 else (0.92, 1.14, -30, 4)
    elif pose == "celebrate":
        eye_mode = "celebrate"
        seq = [(0.88, 1.16, -40, -7), (1.08, 0.90, 0, 0), (0.88, 1.16, -40, 7), (1.05, 0.94, -4, 0)]
        sx, sy, hop, tilt = seq[frame % 4]
    else:
        eye_mode = "resting"
        sx = 1.18 if frame % 2 == 0 else 1.22
        sy = 0.72 if frame % 2 == 0 else 0.68

    bw = int(146 * S * sx)
    bh = int(186 * S * sy)
    by = foot_y - bh + hop * S

    # Gumdrop dome silhouette: rounded top, flatter soft bottom
    d.ellipse([cx - bw, by, cx + bw, by + int(bh * 1.35)], fill=mint)
    # Trim bottom neatly into a soft flat base
    d.rectangle([0, foot_y + hop * S, cw, ch], fill=(0, 0, 0, 0))
    d.rounded_rectangle([cx - bw, by + int(bh * 0.55), cx + bw, foot_y + hop * S], radius=28 * S, fill=mint)

    # Bottom depth band
    d.rounded_rectangle([cx - bw + 6 * S, foot_y - int(bh * 0.24) + hop * S, cx + bw - 6 * S, foot_y + hop * S], radius=22 * S, fill=deep)

    # Glossy top-left droplet highlight
    d.ellipse([cx - int(bw * 0.62), by + int(bh * 0.14), cx - int(bw * 0.24), by + int(bh * 0.34)], fill=shine)
    d.ellipse([cx - int(bw * 0.20), by + int(bh * 0.12), cx - int(bw * 0.08), by + int(bh * 0.22)], fill=shine)

    # Face
    face_y = by + int(bh * 0.52)
    d.ellipse([cx - 98 * S, face_y + 10 * S, cx - 54 * S, face_y + 34 * S], fill=blush)
    d.ellipse([cx + 54 * S, face_y + 10 * S, cx + 98 * S, face_y + 34 * S], fill=blush)
    draw_eyes(d, cx, face_y, 48 * S, 14 * S, 21 * S, eye, mode=eye_mode, s=S)

    img = add_outline(img, outline, 5 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


# =========================================================================
# 4. BOT — Cute Pastel Mini-Robot with Glowing Visor & Antenna
# =========================================================================
def draw_bot(pose="working", frame=0):
    W, H = 520, 560
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    body = (182, 206, 232, 255)
    shade = (142, 172, 208, 255)
    visor = (32, 40, 56, 255)
    led_cyan = (102, 234, 255, 255)
    led_alert = (255, 114, 128, 255)
    led_gold = (255, 208, 78, 255)
    foot_col = (88, 108, 136, 255)
    outline = (78, 96, 124, 255)

    cx = cw // 2
    foot_y = int(ch * 0.84)

    sx, sy, hop, tilt = 1.0, 1.0, 0, 0.0
    arm_l, arm_r = 0, 0
    foot_l, foot_r = 0, 0
    eye_mode = "normal"
    eye_col = led_cyan
    orb_col = led_gold

    if pose == "working":
        seq = [(-5, -10, 14, -14, -10, 10), (0, 0, 0, 0, 0, 0), (5, -10, -14, 14, 10, -10), (0, 0, 0, 0, 0, 0)]
        tilt, hop, foot_l, foot_r, arm_l, arm_r = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        eye_col = led_alert
        orb_col = led_alert
        hop = -14 if frame % 2 == 0 else -24
        arm_r = -68 if frame % 2 == 0 else -84
        tilt = -3 if frame % 2 == 0 else 3
    elif pose == "celebrate":
        eye_mode = "celebrate"
        eye_col = (114, 244, 182, 255)
        seq = [(-8, -32), (0, -6), (8, -32), (0, 0)]
        tilt, hop = seq[frame % 4]
        arm_l, arm_r = -70, -70
    else:
        eye_mode = "resting"
        eye_col = (128, 166, 204, 255)
        sy = 0.86 if frame % 2 == 0 else 0.83
        sx = 1.05

    bw = int(132 * S * sx)
    bh = int(192 * S * sy)
    by = foot_y - bh - 16 * S + hop * S

    # Antenna
    ant_top = by - 46 * S
    d.line([(cx, by + 6 * S), (cx, ant_top + 16 * S)], fill=foot_col, width=10 * S)
    d.ellipse([cx - 20 * S, ant_top - 12 * S, cx + 20 * S, ant_top + 28 * S], fill=orb_col)

    # Feet
    if pose != "resting":
        d.rounded_rectangle([cx - 90 * S + foot_l * S, foot_y - 28 * S + hop * S, cx - 22 * S + foot_l * S, foot_y + 8 * S + hop * S], radius=14 * S, fill=foot_col)
        d.rounded_rectangle([cx + 22 * S + foot_r * S, foot_y - 28 * S + hop * S, cx + 90 * S + foot_r * S, foot_y + 8 * S + hop * S], radius=14 * S, fill=foot_col)

    # Arms
    al_y = by + int(bh * 0.48) + arm_l * S
    ar_y = by + int(bh * 0.48) + arm_r * S
    d.rounded_rectangle([cx - bw - 26 * S, al_y, cx - bw + 26 * S, al_y + 62 * S], radius=22 * S, fill=shade)
    d.rounded_rectangle([cx + bw - 26 * S, ar_y, cx + bw + 26 * S, ar_y + 62 * S], radius=22 * S, fill=shade)

    # Main rounded body
    d.rounded_rectangle([cx - bw, by, cx + bw, by + bh], radius=54 * S, fill=body)
    d.rounded_rectangle([cx - bw + 8 * S, by + int(bh * 0.72), cx + bw - 8 * S, by + bh - 4 * S], radius=32 * S, fill=shade)

    # Dark screen visor
    vw = int(bw * 0.76)
    vh = int(bh * 0.50)
    vy = by + int(bh * 0.18)
    d.rounded_rectangle([cx - vw, vy, cx + vw, vy + vh], radius=28 * S, fill=visor)

    # Glowing eyes inside visor
    draw_eyes(d, cx, vy + vh // 2, 46 * S, 15 * S, 22 * S, eye_col, mode=eye_mode, s=S)

    img = add_outline(img, outline, 5 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


GENERATORS = {
    "mochi": draw_mochi,
    "duck": draw_duck,
    "jelly": draw_jelly,
    "bot": draw_bot,
}


if __name__ == "__main__":
    os.makedirs(OUT_SHEETS, exist_ok=True)
    os.makedirs(OUT_FRAMES, exist_ok=True)

    for name, fn in GENERATORS.items():
        # Main 4-pose sheet: working, blocked, celebrate, resting
        make_strip(
            [fn("working", 0), fn("blocked", 0), fn("celebrate", 0), fn("resting", 0)],
            os.path.join(OUT_SHEETS, f"{name}.png"),
        )
        # Multi-frame animation strips
        make_strip([fn("working", i) for i in range(4)], os.path.join(OUT_FRAMES, f"{name}-working.png"))
        make_strip([fn("blocked", i) for i in range(2)], os.path.join(OUT_FRAMES, f"{name}-blocked.png"))
        make_strip([fn("celebrate", i) for i in range(4)], os.path.join(OUT_FRAMES, f"{name}-celebrate.png"))
        make_strip([fn("resting", i) for i in range(2)], os.path.join(OUT_FRAMES, f"{name}-resting.png"))

    print("Generated 4 original characters (mochi, duck, jelly, bot) + 16 animation strips!")
