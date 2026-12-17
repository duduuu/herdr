import math
import os
import re
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_SHEETS = os.path.join(ROOT, "assets", "sheets")
OUT_FRAMES = os.path.join(ROOT, "assets", "frames")

# Exact cloud outline path from herdr-app/defaults/icons/codex.svg (viewBox 0 0 24 24)
CLOUD_PATH = (
    "M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275"
    ".01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275"
    "l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595"
    "a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17"
    ".289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388"
    ".123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838"
    "-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024"
    "c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466"
    "a4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617"
    "a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298"
    ".124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651"
    "a3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6"
    "c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33"
    ".215-.089.43-.164.646-.227a.098.098 0 00.065-.066"
    "a4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388z"
)


def tokenize_svg(d):
    tokens = re.findall(r"[A-Za-z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?", d)
    return tokens


def arc_to_points(x1, y1, rx, ry, phi_deg, large_arc, sweep, x2, y2, steps=24):
    if rx == 0 or ry == 0 or (abs(x1 - x2) < 1e-9 and abs(y1 - y2) < 1e-9):
        return [(x2, y2)]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(phi_deg)
    cos_p, sin_p = math.cos(phi), math.sin(phi)
    dx2 = (x1 - x2) / 2.0
    dy2 = (y1 - y2) / 2.0
    x1p = cos_p * dx2 + sin_p * dy2
    y1p = -sin_p * dx2 + cos_p * dy2

    lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if lam > 1.0:
        s = math.sqrt(lam)
        rx *= s
        ry *= s

    num = max(0.0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p)
    den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
    coef = math.sqrt(num / den) if den > 1e-12 else 0.0
    if large_arc == sweep:
        coef = -coef
    cxp = coef * (rx * y1p / ry)
    cyp = coef * (-ry * x1p / rx)

    cx = cos_p * cxp - sin_p * cyp + (x1 + x2) / 2.0
    cy = sin_p * cxp + cos_p * cyp + (y1 + y2) / 2.0

    def angle(ux, uy, vx, vy):
        dot = ux * vx + uy * vy
        mag = math.hypot(ux, uy) * math.hypot(vx, vy)
        val = max(-1.0, min(1.0, dot / mag if mag > 1e-12 else 1.0))
        ang = math.acos(val)
        return -ang if (ux * vy - uy * vx) < 0 else ang

    ux, uy = (x1p - cxp) / rx, (y1p - cyp) / ry
    vx, vy = (-x1p - cxp) / rx, (-y1p - cyp) / ry
    theta1 = angle(1.0, 0.0, ux, uy)
    dtheta = angle(ux, uy, vx, vy)
    if not sweep and dtheta > 0:
        dtheta -= 2 * math.pi
    elif sweep and dtheta < 0:
        dtheta += 2 * math.pi

    pts = []
    for i in range(1, steps + 1):
        t = theta1 + dtheta * (i / steps)
        ct, st = math.cos(t), math.sin(t)
        px = cos_p * (rx * ct) - sin_p * (ry * st) + cx
        py = sin_p * (rx * ct) + cos_p * (ry * st) + cy
        pts.append((px, py))
    return pts


def cubic_to_points(x0, y0, x1, y1, x2, y2, x3, y3, steps=20):
    pts = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1.0 - t
        px = mt**3 * x0 + 3 * mt**2 * t * x1 + 3 * mt * t**2 * x2 + t**3 * x3
        py = mt**3 * y0 + 3 * mt**2 * t * y1 + 3 * mt * t**2 * y2 + t**3 * y3
        pts.append((px, py))
    return pts


def parse_svg_polygon(d):
    pts = []
    pos = 0
    n = len(d)
    cmd = None
    cx, cy = 0.0, 0.0
    sx, sy = 0.0, 0.0
    num_re = re.compile(r"[\s,]*([-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?)")
    flag_re = re.compile(r"[\s,]*([01])")

    def skip_ws():
        nonlocal pos
        while pos < n and d[pos] in " \t\r\n,":
            pos += 1

    def read_num():
        nonlocal pos
        m = num_re.match(d, pos)
        if not m:
            raise ValueError(f"Expected number at {pos}: {d[pos:pos+20]}")
        pos = m.end()
        return float(m.group(1))

    def read_flag():
        nonlocal pos
        m = flag_re.match(d, pos)
        if not m:
            raise ValueError(f"Expected flag at {pos}: {d[pos:pos+20]}")
        pos = m.end()
        return int(m.group(1))

    while pos < n:
        skip_ws()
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
        elif cmd in ("L", "l"):
            x, y = read_num(), read_num()
            if cmd == "l":
                x += cx; y += cy
            cx, cy = x, y
            pts.append((cx, cy))
        elif cmd in ("C", "c"):
            x1, y1 = read_num(), read_num()
            x2, y2 = read_num(), read_num()
            x3, y3 = read_num(), read_num()
            if cmd == "c":
                x1 += cx; y1 += cy
                x2 += cx; y2 += cy
                x3 += cx; y3 += cy
            pts.extend(cubic_to_points(cx, cy, x1, y1, x2, y2, x3, y3))
            cx, cy = x3, y3
        elif cmd in ("A", "a"):
            rx, ry = read_num(), read_num()
            rot = read_num()
            large_arc = read_flag()
            sweep = read_flag()
            x, y = read_num(), read_num()
            if cmd == "a":
                x += cx; y += cy
            pts.extend(arc_to_points(cx, cy, rx, ry, rot, large_arc, sweep, x, y))
            cx, cy = x, y
        elif cmd in ("Z", "z"):
            cx, cy = sx, sy
            pts.append((cx, cy))
            cmd = None
        else:
            raise ValueError(f"Unsupported SVG command: {cmd}")
    return pts


CLOUD_POLY_24 = parse_svg_polygon(CLOUD_PATH)


def make_vertical_gradient(w, h, y_top, y_bot):
    # Official codex.svg gradient: #B1A7FF (0%) -> #7A9DFF (50%) -> #3941FF (100%)
    c0 = (177, 167, 255)
    c1 = (122, 157, 255)
    c2 = (57, 65, 255)
    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = grad.load()
    span = max(1.0, y_bot - y_top)
    for y in range(h):
        t = max(0.0, min(1.0, (y - y_top) / span))
        if t <= 0.5:
            u = t * 2.0
            r = int(c0[0] + (c1[0] - c0[0]) * u)
            g = int(c0[1] + (c1[1] - c0[1]) * u)
            b = int(c0[2] + (c1[2] - c0[2]) * u)
        else:
            u = (t - 0.5) * 2.0
            r = int(c1[0] + (c2[0] - c1[0]) * u)
            g = int(c1[1] + (c2[1] - c1[1]) * u)
            b = int(c1[2] + (c2[2] - c1[2]) * u)
        for x in range(w):
            px[x, y] = (r, g, b, 255)
    return grad


def draw_codex_pose(angle_deg=0.0, y_shift=0, scale_x=1.0, scale_y=1.0, cursor_on=True, mode="working"):
    W, H = 540, 620
    S = 2
    cw, ch = W * S, H * S

    # Map 24x24 cloud -> centered ~380px tall cloud at 1x (760px at 2x)
    u = 20.5 * S
    cx = cw / 2.0
    cy = ch * 0.56 + y_shift * S

    def map_pt(gx, gy):
        return (cx + (gx - 12.0) * u * scale_x, cy + (gy - 12.0) * u * scale_y)

    poly = [map_pt(x, y) for (x, y) in CLOUD_POLY_24]
    ys = [p[1] for p in poly]
    y_min, y_max = min(ys), max(ys)

    # 1. Build crisp alpha mask of the cloud silhouette
    mask = Image.new("L", (cw, ch), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(poly, fill=255)

    # 2. Soft clean outer rim (like agy.png's #91A6C0 outline so it pops on dark & light backgrounds)
    rim_mask = mask.filter(ImageFilter.MaxFilter(15))
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    rim_layer = Image.new("RGBA", (cw, ch), (156, 168, 224, 255))
    canvas.paste(rim_layer, (0, 0), rim_mask)

    # 3. Fill with the exact official Codex periwinkle->indigo vertical gradient
    grad = make_vertical_gradient(cw, ch, y_min, y_max)
    canvas.paste(grad, (0, 0), mask)

    # 4. Draw the iconic white ">_" terminal prompt from codex.svg inside the cloud!
    d = ImageDraw.Draw(canvas)
    white = (255, 255, 255, 255)
    soft_white = (224, 232, 255, 255)
    stroke = int(round(1.38 * u))

    if mode == "resting":
        # Gentle dimmed sleeping prompt: "- -" or soft ">_"
        col = soft_white
        # Draw subtle calm ">_"
        p1 = map_pt(8.0, 9.7)
        p2 = map_pt(9.6, 12.1)
        p3 = map_pt(8.0, 14.4)
        d.line([p1, p2, p3], fill=col, width=stroke, joint="curve")
        for pt in (p1, p2, p3):
            r = stroke / 2.0
            d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=col)
        if cursor_on:
            u1 = map_pt(12.4, 14.5)
            u2 = map_pt(16.1, 14.5)
            d.line([u1, u2], fill=col, width=stroke)
            for pt in (u1, u2):
                r = stroke / 2.0
                d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=col)
    elif mode == "celebrate":
        # Joyful bright ">_" with a tiny pixel sparkle!
        p1 = map_pt(7.9, 9.3)
        p2 = map_pt(9.8, 12.0)
        p3 = map_pt(7.9, 14.6)
        d.line([p1, p2, p3], fill=white, width=stroke, joint="curve")
        for pt in (p1, p2, p3):
            r = stroke / 2.0
            d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=white)
        u1 = map_pt(12.3, 14.5)
        u2 = map_pt(16.2, 14.5)
        d.line([u1, u2], fill=white, width=stroke)
        for pt in (u1, u2):
            r = stroke / 2.0
            d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=white)
        # Cute 4-point star sparkle inside upper-right of cloud
        if cursor_on:
            sx, sy = map_pt(14.8, 9.6)
            sr = 1.25 * u
            si = 0.35 * u
            star = [
                (sx, sy - sr), (sx + si, sy - si),
                (sx + sr, sy), (sx + si, sy + si),
                (sx, sy + sr), (sx - si, sy + si),
                (sx - sr, sy), (sx - si, sy - si),
            ]
            d.polygon(star, fill=white)
    else:
        # Crisp official ">_" prompt (exact coordinates from codex.svg)
        p1 = map_pt(7.9, 9.5)
        p2 = map_pt(9.7, 12.1)
        p3 = map_pt(7.9, 14.6)
        d.line([p1, p2, p3], fill=white, width=stroke, joint="curve")
        for pt in (p1, p2, p3):
            r = stroke / 2.0
            d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=white)

        if cursor_on:
            u1 = map_pt(12.4, 14.5)
            u2 = map_pt(16.2, 14.5)
            d.line([u1, u2], fill=white, width=stroke)
            for pt in (u1, u2):
                r = stroke / 2.0
                d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=white)

    if abs(angle_deg) > 0.01:
        canvas = canvas.rotate(angle_deg, resample=Image.Resampling.BICUBIC, center=(cx, y_max))

    return canvas.resize((W, H), Image.Resampling.LANCZOS)


def make_strip(frames, out_path):
    cw, ch = frames[0].size
    strip = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.paste(f, (i * cw, 0), f)
    strip.save(out_path)


if __name__ == "__main__":
    os.makedirs(OUT_SHEETS, exist_ok=True)
    os.makedirs(OUT_FRAMES, exist_ok=True)

    # 4-pose sheet: working, blocked, celebrate, resting
    make_strip(
        [
            draw_codex_pose(angle_deg=-5.0, y_shift=0, cursor_on=True, mode="working"),
            draw_codex_pose(angle_deg=3.0, y_shift=-8, scale_x=0.98, scale_y=1.03, cursor_on=True, mode="blocked"),
            draw_codex_pose(angle_deg=-9.0, y_shift=-18, scale_x=0.96, scale_y=1.05, cursor_on=True, mode="celebrate"),
            draw_codex_pose(angle_deg=0.0, y_shift=10, scale_x=1.04, scale_y=0.91, cursor_on=True, mode="resting"),
        ],
        os.path.join(OUT_SHEETS, "codex.png"),
    )

    # 4-frame working strip (gentle cloud bob + blinking terminal cursor '_')
    make_strip(
        [
            draw_codex_pose(angle_deg=-6.0, y_shift=-5, cursor_on=True, mode="working"),
            draw_codex_pose(angle_deg=0.0, y_shift=0, cursor_on=True, mode="working"),
            draw_codex_pose(angle_deg=6.0, y_shift=-5, cursor_on=False, mode="working"),
            draw_codex_pose(angle_deg=0.0, y_shift=0, cursor_on=False, mode="working"),
        ],
        os.path.join(OUT_FRAMES, "codex-working.png"),
    )

    # 2-frame blocked strip (attentive bounce)
    make_strip(
        [
            draw_codex_pose(angle_deg=-4.5, y_shift=-8, scale_x=0.98, scale_y=1.03, cursor_on=True, mode="blocked"),
            draw_codex_pose(angle_deg=4.5, y_shift=-12, scale_x=0.97, scale_y=1.04, cursor_on=True, mode="blocked"),
        ],
        os.path.join(OUT_FRAMES, "codex-blocked.png"),
    )

    # 4-frame celebrate strip (happy jump & sparkle!)
    make_strip(
        [
            draw_codex_pose(angle_deg=-9.0, y_shift=-18, scale_x=0.96, scale_y=1.05, cursor_on=True, mode="celebrate"),
            draw_codex_pose(angle_deg=0.0, y_shift=-4, scale_x=1.03, scale_y=0.96, cursor_on=False, mode="celebrate"),
            draw_codex_pose(angle_deg=9.0, y_shift=-18, scale_x=0.96, scale_y=1.05, cursor_on=True, mode="celebrate"),
            draw_codex_pose(angle_deg=0.0, y_shift=0, scale_x=1.02, scale_y=0.97, cursor_on=False, mode="celebrate"),
        ],
        os.path.join(OUT_FRAMES, "codex-celebrate.png"),
    )

    # 2-frame resting strip (soft breathing cloud)
    make_strip(
        [
            draw_codex_pose(angle_deg=0.0, y_shift=10, scale_x=1.04, scale_y=0.91, cursor_on=True, mode="resting"),
            draw_codex_pose(angle_deg=0.0, y_shift=12, scale_x=1.06, scale_y=0.88, cursor_on=False, mode="resting"),
        ],
        os.path.join(OUT_FRAMES, "codex-resting.png"),
    )

    print("Generated Codex Cloud sheet + 4 animation strips!")
