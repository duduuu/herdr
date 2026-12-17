import math
import os
import re
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_SHEETS = os.path.join(ROOT, "assets", "sheets")
OUT_FRAMES = os.path.join(ROOT, "assets", "frames")
OUT_TRAY = os.path.join(ROOT, "assets", "menubar-icon.png")


def make_strip(frames, out_path):
    cw, ch = frames[0].size
    strip = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.paste(f, (i * cw, 0), f)
    strip.save(out_path)


def add_outline(img, color, radius_px):
    alpha = img.split()[3]
    expanded = alpha.filter(ImageFilter.MaxFilter(radius_px * 2 + 1))
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    fill = Image.new("RGBA", img.size, color)
    out.paste(fill, (0, 0), expanded)
    return Image.alpha_composite(out, img)


# =========================================================================
# 1. CLAUDE — Built directly from herdr-app/defaults/icons/claude.svg (Apache-2.0)
#    Exact 24x24 geometry: terracotta #D97757 blocky mascot with 4 legs & side arms
# =========================================================================
def draw_claude(pose="working", frame=0):
    W, H = 540, 560
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    terra = (217, 119, 87, 255)      # #D97757 exact fill from claude.svg
    shade = (196, 98, 68, 255)       # subtle bottom shade
    eye_dark = (34, 24, 22, 255)     # crisp dark eye cutouts
    outline = (140, 68, 46, 255)

    u = 16.5 * S
    cx = cw / 2.0
    foot_y = ch * 0.82

    hop, tilt, sy = 0.0, 0.0, 1.0
    arm_l_dy, arm_r_dy = 0.0, 0.0
    leg_lifts = [0.0, 0.0, 0.0, 0.0]
    eye_mode = "normal"

    if pose == "working":
        seq = [
            (-3.0, -5.0, [1.5, 0.0, 1.5, 0.0], -0.6, 0.6),
            (0.0, 0.0, [0.0, 0.0, 0.0, 0.0], 0.0, 0.0),
            (3.0, -5.0, [0.0, 1.5, 0.0, 1.5], 0.6, -0.6),
            (0.0, 0.0, [0.0, 0.0, 0.0, 0.0], 0.0, 0.0),
        ]
        tilt, hop, leg_lifts, arm_l_dy, arm_r_dy = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        hop = -10.0 if frame % 2 == 0 else -20.0
        tilt = -2.5 if frame % 2 == 0 else 2.5
        arm_r_dy = -4.2 if frame % 2 == 0 else -5.4
        arm_l_dy = -1.0
    elif pose == "celebrate":
        eye_mode = "celebrate"
        seq = [(-6.0, -28.0), (0.0, -6.0), (6.0, -28.0), (0.0, 0.0)]
        tilt, hop = seq[frame % 4]
        arm_l_dy = -4.8
        arm_r_dy = -4.8
        leg_lifts = [0.8, 0.8, 0.8, 0.8]
    else:
        eye_mode = "resting"
        sy = 0.82 if frame % 2 == 0 else 0.78
        arm_l_dy = 1.6
        arm_r_dy = 1.6
        leg_lifts = [2.4, 2.4, 2.4, 2.4]

    # Map claude.svg 24x24 coordinates (feet at y=20)
    def rect(x0, y0, x1, y1, fill):
        px0 = cx + (x0 - 12.0) * u
        px1 = cx + (x1 - 12.0) * u
        py0 = foot_y - (20.0 - y0) * u * sy + hop * S
        py1 = foot_y - (20.0 - y1) * u * sy + hop * S
        d.rectangle([px0, py0, px1, py1], fill=fill)

    # 1. Four pixel legs (from claude.svg: 4.49..6, 7.49..9, 15..16.51, 18..19.51)
    legs = [(4.49, 6.0), (7.49, 9.0), (15.0, 16.51), (18.0, 19.51)]
    for idx, (lx0, lx1) in enumerate(legs):
        lift = leg_lifts[idx]
        if 20.0 - lift > 17.0:
            rect(lx0, 16.8, lx1, 20.0 - lift, shade)

    # 2. Side pixel arms (from claude.svg: 0..3 and 21..24, y 10.95..14.05)
    rect(0.0, 10.95 + arm_l_dy, 3.2, 14.05 + arm_l_dy, terra)
    rect(20.8, 10.95 + arm_r_dy, 24.0, 14.05 + arm_r_dy, terra)

    # 3. Main terracotta body block (from claude.svg: x 3..21, y 5..17.08)
    rect(3.0, 5.0, 21.0, 17.08, terra)
    rect(3.0, 15.2, 21.0, 17.08, shade)

    # 4. Crisp eyes (from claude.svg: x 6..7.49 and 16.51..18, y 8.10..10.95)
    if eye_mode == "resting":
        rect(5.5, 9.8, 8.2, 10.8, eye_dark)
        rect(15.8, 9.8, 18.5, 10.8, eye_dark)
    elif eye_mode == "celebrate":
        # Happy pixel ^ ^ eyes
        for ex in (6.75, 17.25):
            px = cx + (ex - 12.0) * u
            py = foot_y - (20.0 - 9.6) * u * sy + hop * S
            w = 1.45 * u
            h = 1.0 * u * sy
            d.line([(px - w, py + h * 0.4), (px, py - h * 0.6), (px + w, py + h * 0.4)], fill=eye_dark, width=int(0.85 * u))
    elif eye_mode == "blocked":
        rect(5.8, 7.6, 7.7, 11.2, eye_dark)
        rect(16.3, 7.6, 18.2, 11.2, eye_dark)
    else:
        rect(6.0, 8.1, 7.5, 10.95, eye_dark)
        rect(16.5, 8.1, 18.0, 10.95, eye_dark)

    img = add_outline(img, outline, 4 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


# =========================================================================
# 2. PI — Built directly from herdr-app/defaults/icons/pi.svg (Apache-2.0)
#    Exact 800x800 geometry: crisp white geometric Pi with clean #B8BDC4 outline
# =========================================================================
def draw_pi(pose="working", frame=0):
    W, H = 540, 620
    S = 2
    cw, ch = W * S, H * S
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    white = (255, 255, 255, 255)
    outline = (180, 186, 196, 255)

    cx = cw / 2.0
    foot_y = ch * 0.80
    scale = 0.72 * S  # maps 470px tall (165.29..634.72) -> ~338px tall at 1x

    hop, tilt, sy = 0.0, 0.0, 1.0
    if pose == "working":
        seq = [(-6.0, -8.0), (0.0, 0.0), (6.0, -8.0), (0.0, 0.0)]
        tilt, hop = seq[frame % 4]
    elif pose == "blocked":
        tilt = -4.0 if frame % 2 == 0 else 4.0
        hop = -12.0 if frame % 2 == 0 else -22.0
    elif pose == "celebrate":
        seq = [(-10.0, -30.0), (0.0, -6.0), (10.0, -30.0), (0.0, 0.0)]
        tilt, hop = seq[frame % 4]
    else:
        sy = 0.92 if frame % 2 == 0 else 0.89

    def pt(vx, vy):
        px = cx + (vx - 400.0) * scale
        py = foot_y - (634.72 - vy) * scale * sy + hop * S
        return (px, py)

    # Exact outer polygon from pi.svg
    main_poly = [
        pt(165.29, 165.29),
        pt(517.36, 165.29),
        pt(517.36, 400.0),
        pt(400.0, 400.0),
        pt(400.0, 517.36),
        pt(282.65, 517.36),
        pt(282.65, 634.72),
        pt(165.29, 634.72),
    ]
    d.polygon(main_poly, fill=white)

    # Inner cutout counter from pi.svg (282.65..400, 282.65..400)
    c0 = pt(282.65, 282.65)
    c1 = pt(400.0, 400.0)
    d.rectangle([c0[0], c0[1], c1[0], c1[1]], fill=(0, 0, 0, 0))

    # Detached right foot block from pi.svg (517.36..634.72, 400..634.72)
    r0 = pt(517.36, 400.0)
    r1 = pt(634.72, 634.72)
    d.rectangle([r0[0], r0[1], r1[0], r1[1]], fill=white)

    img = add_outline(img, outline, 5 * S)
    if abs(tilt) > 0.01:
        img = img.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return img.resize((W, H), Image.Resampling.LANCZOS)


# =========================================================================
# 3. ANTIGRAVITY (AGY) — Built directly from herdr-app/defaults/icons/antigravity.svg (Apache-2.0)
#    Exact arch Bezier silhouette + Google multicolor gradient mesh + cute capsule eyes
# =========================================================================
AGY_PATH = (
    "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508"
    "C17.73 15.74 18.904 1 12.037 1"
    " 5.17 1 6.342 15.74.815 21.1"
    "c-2.01 2.009.167 2.511 1.507 1.506"
    " 5.192-3.517 4.857-9.714 9.715-9.714"
    " 4.857 0 4.522 6.197 9.714 9.715z"
)


def parse_cubic_path(d):
    pts = []
    pos = 0
    n = len(d)
    cmd = None
    cx, cy = 0.0, 0.0
    sx, sy = 0.0, 0.0
    num_re = re.compile(r"[\s,]*([-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?)")

    def read_num():
        nonlocal pos
        m = num_re.match(d, pos)
        pos = m.end()
        return float(m.group(1))

    while pos < n:
        while pos < n and d[pos] in " \t\r\n,":
            pos += 1
        if pos >= n:
            break
        if d[pos].isalpha():
            cmd = d[pos]
            pos += 1
        if cmd in ("M", "m"):
            x, y = read_num(), read_num()
            if cmd == "m":
                x += cx; y += cy
            cx, cy = x, y
            sx, sy = x, y
            pts.append((cx, cy))
            cmd = "L" if cmd == "M" else "l"
        elif cmd in ("C", "c"):
            x1, y1 = read_num(), read_num()
            x2, y2 = read_num(), read_num()
            x3, y3 = read_num(), read_num()
            if cmd == "c":
                x1 += cx; y1 += cy
                x2 += cx; y2 += cy
                x3 += cx; y3 += cy
            for k in range(1, 29):
                t = k / 28.0
                mt = 1.0 - t
                px = mt**3 * cx + 3 * mt**2 * t * x1 + 3 * mt * t**2 * x2 + t**3 * x3
                py = mt**3 * cy + 3 * mt**2 * t * y1 + 3 * mt * t**2 * y2 + t**3 * y3
                pts.append((px, py))
            cx, cy = x3, y3
        elif cmd in ("Z", "z"):
            pts.append((sx, sy))
            cx, cy = sx, sy
            cmd = None
    return pts


AGY_POLY_24 = parse_cubic_path(AGY_PATH)


def build_agy_color_mesh(cw, ch, map_pt):
    # Exact multicolor palette from antigravity.svg: blue base + green left + yellow/amber top + red right
    mesh = Image.new("RGBA", (cw, ch), (49, 134, 255, 255))  # #3186FF
    d = ImageDraw.Draw(mesh)

    def blob(gx, gy, rx, ry, col):
        x0, y0 = map_pt(gx - rx, gy - ry)
        x1, y1 = map_pt(gx + rx, gy + ry)
        d.ellipse([x0, y0, x1, y1], fill=col)

    blob(5.0, 9.5, 6.2, 6.2, (0, 185, 92, 255))       # #00B95C green left slope
    blob(10.8, 2.2, 5.4, 4.4, (251, 188, 4, 255))     # #FBBC04 amber crown
    blob(7.5, 3.2, 4.2, 3.6, (255, 228, 50, 255))     # #FFE432 bright yellow highlight
    blob(16.2, 5.2, 5.4, 5.0, (252, 65, 61, 255))     # #FC413D coral-red right slope
    blob(12.2, 14.5, 8.5, 7.5, (49, 134, 255, 255))   # #3186FF vivid blue lower arch
    blob(17.5, 16.5, 5.5, 5.5, (116, 155, 255, 255))  # #749BFF soft sky-blue right leg

    mesh = mesh.filter(ImageFilter.GaussianBlur(radius=46))
    return mesh


def draw_agy(pose="working", frame=0):
    W, H = 540, 620
    S = 2
    cw, ch = W * S, H * S

    u = 16.8 * S
    cx = cw / 2.0
    foot_y = ch * 0.82

    hop, tilt, sx, sy = 0.0, 0.0, 1.0, 1.0
    eye_mode = "normal"

    if pose == "working":
        seq = [(-6.0, -10.0, 0.99, 1.01), (0.0, 0.0, 1.01, 0.99), (6.0, -10.0, 0.99, 1.01), (0.0, 0.0, 1.01, 0.99)]
        tilt, hop, sx, sy = seq[frame % 4]
    elif pose == "blocked":
        eye_mode = "blocked"
        tilt = -4.0 if frame % 2 == 0 else 4.0
        hop = -14.0 if frame % 2 == 0 else -24.0
    elif pose == "celebrate":
        eye_mode = "celebrate"
        seq = [(-9.0, -32.0, 0.96, 1.05), (0.0, -6.0, 1.03, 0.96), (9.0, -32.0, 0.96, 1.05), (0.0, 0.0, 1.01, 0.99)]
        tilt, hop, sx, sy = seq[frame % 4]
    else:
        eye_mode = "resting"
        sx = 1.05 if frame % 2 == 0 else 1.07
        sy = 0.90 if frame % 2 == 0 else 0.87

    def map_pt(gx, gy):
        px = cx + (gx - 12.0) * u * sx
        py = foot_y - (23.2 - gy) * u * sy + hop * S
        return (px, py)

    poly = [map_pt(x, y) for (x, y) in AGY_POLY_24]
    mask = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(mask).polygon(poly, fill=255)

    # Outer soft outline (#91A6C0)
    rim_mask = mask.filter(ImageFilter.MaxFilter(15))
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    canvas.paste(Image.new("RGBA", (cw, ch), (145, 166, 192, 255)), (0, 0), rim_mask)

    # Fill with blurred Google multicolor mesh
    mesh = build_agy_color_mesh(cw, ch, map_pt)
    canvas.paste(mesh, (0, 0), mask)

    # Cute capsule eyes with crisp white rim on upper arch (around gx=10.3, 13.7, gy=6.8)
    d = ImageDraw.Draw(canvas)
    eye_dark = (28, 34, 48, 255)
    rim_w = (255, 255, 255, 235)
    ex_l, ey_c = map_pt(10.35, 6.9)
    ex_r, _ = map_pt(13.65, 6.9)
    ew = 0.62 * u
    eh = 1.05 * u * sy

    if eye_mode == "resting":
        for ex in (ex_l, ex_r):
            d.rounded_rectangle([ex - ew * 1.4, ey_c - 4 * S, ex + ew * 1.4, ey_c + 4 * S], radius=4 * S, fill=rim_w)
            d.rounded_rectangle([ex - ew * 1.15, ey_c - 2.2 * S, ex + ew * 1.15, ey_c + 2.2 * S], radius=2 * S, fill=eye_dark)
    elif eye_mode == "celebrate":
        for ex in (ex_l, ex_r):
            pts = [(ex - ew * 1.25, ey_c + eh * 0.3), (ex, ey_c - eh * 0.45), (ex + ew * 1.25, ey_c + eh * 0.3)]
            d.line(pts, fill=rim_w, width=int(8 * S), joint="curve")
            d.line(pts, fill=eye_dark, width=int(4.5 * S), joint="curve")
    elif eye_mode == "blocked":
        for ex in (ex_l, ex_r):
            d.ellipse([ex - ew * 1.35, ey_c - eh * 1.25, ex + ew * 1.35, ey_c + eh * 1.25], fill=rim_w)
            d.ellipse([ex - ew * 1.05, ey_c - eh * 1.0, ex + ew * 1.05, ey_c + eh * 1.0], fill=eye_dark)
    else:
        for ex in (ex_l, ex_r):
            d.rounded_rectangle([ex - ew * 1.2, ey_c - eh * 1.15, ex + ew * 1.2, ey_c + eh * 1.15], radius=ew * 1.2, fill=rim_w)
            d.rounded_rectangle([ex - ew * 0.9, ey_c - eh * 0.9, ex + ew * 0.9, ey_c + eh * 0.9], radius=ew * 0.9, fill=eye_dark)

    if abs(tilt) > 0.01:
        canvas = canvas.rotate(tilt, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return canvas.resize((W, H), Image.Resampling.LANCZOS)


def generate_tray_icon():
    # Crisp 64x64 original tray icon based on our freshly drawn Claude silhouette
    src = draw_claude("working", 1)
    bbox = src.getbbox()
    cropped = src.crop(bbox)
    size = 64
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cw, ch = cropped.size
    scale = min(56.0 / cw, 56.0 / ch)
    nw, nh = int(round(cw * scale)), int(round(ch * scale))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(resized, ((size - nw) // 2, (size - nh) // 2), resized)
    canvas.save(OUT_TRAY)


GENERATORS = {
    "claude": draw_claude,
    "pi": draw_pi,
    "agy": draw_agy,
}


if __name__ == "__main__":
    os.makedirs(OUT_SHEETS, exist_ok=True)
    os.makedirs(OUT_FRAMES, exist_ok=True)

    for name, fn in GENERATORS.items():
        make_strip(
            [fn("working", 0), fn("blocked", 0), fn("celebrate", 0), fn("resting", 0)],
            os.path.join(OUT_SHEETS, f"{name}.png"),
        )
        make_strip([fn("working", i) for i in range(4)], os.path.join(OUT_FRAMES, f"{name}-working.png"))
        make_strip([fn("blocked", i) for i in range(2)], os.path.join(OUT_FRAMES, f"{name}-blocked.png"))
        make_strip([fn("celebrate", i) for i in range(4)], os.path.join(OUT_FRAMES, f"{name}-celebrate.png"))
        make_strip([fn("resting", i) for i in range(2)], os.path.join(OUT_FRAMES, f"{name}-resting.png"))

    generate_tray_icon()
    print("Generated original Claude, Pi, Antigravity sheets + 12 animation strips + tray icon from Apache-2.0 SVGs!")
