import os
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_SHEETS = os.path.join(ROOT, "assets", "sheets")
OUT_FRAMES = os.path.join(ROOT, "assets", "frames")


def chroma_key_green(img_rgba):
    w, h = img_rgba.size
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    src = img_rgba.load()
    dst = out.load()

    # Zero green exists on the white/lavender/charcoal/pink puppy, so chroma-key + despill is 100% clean
    for y in range(h):
        for x in range(w):
            r, g, b, _ = src[x, y]
            mx = r if r > b else b
            excess = g - mx
            if excess >= 58 and g > 85:
                dst[x, y] = (0, 0, 0, 0)
            elif excess > 14 and g > 55:
                # Smooth anti-aliased edge ramp + despill green completely
                t = (excess - 14.0) / (58.0 - 14.0)
                a = int(round(255.0 * (1.0 - t)))
                ng = mx
                dst[x, y] = (r, ng, b, a)
            else:
                # Subtle despill on charcoal outline pixels that picked up JPEG green bounce
                ng = mx if (excess > 6 and mx < 120) else g
                dst[x, y] = (r, ng, b, 255)
    return out


def slice_four_poses(rgba):
    w, h = rgba.size
    px = rgba.load()
    col_counts = [0] * w
    for x in range(w):
        cnt = 0
        for y in range(h):
            if px[x, y][3] > 32:
                cnt += 1
        col_counts[x] = cnt

    cuts = [0]
    reach = w // 16
    for i in range(1, 4):
        exp = w * i // 4
        best = exp
        for x in range(max(0, exp - reach), min(w, exp + reach + 1)):
            if col_counts[x] < col_counts[best] or (col_counts[x] == col_counts[best] and abs(x - exp) < abs(best - exp)):
                best = x
        cuts.append(best)
    cuts.append(w)

    poses = []
    for i in range(4):
        x0, x1 = cuts[i], cuts[i + 1]
        cell = rgba.crop((x0, 0, x1, h))
        bbox = cell.getbbox()
        if bbox:
            # 4px padding around tight bounding box
            bx0 = max(0, bbox[0] - 4)
            by0 = max(0, bbox[1] - 4)
            bx1 = min(cell.width, bbox[2] + 4)
            by1 = min(cell.height, bbox[3] + 4)
            poses.append(cell.crop((bx0, by0, bx1, by1)))
    return poses


def place_in_cell(pose_img, scale, angle_deg=0.0, y_shift=0, sx=1.0, sy=1.0):
    W, H = 540, 620
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    nw = max(4, int(round(pose_img.width * scale * sx)))
    nh = max(4, int(round(pose_img.height * scale * sy)))
    resized = pose_img.resize((nw, nh), Image.Resampling.LANCZOS)

    foot_y = int(H * 0.84) + y_shift
    cx = W // 2
    px = cx - nw // 2
    py = foot_y - nh
    canvas.paste(resized, (px, py), resized)

    if abs(angle_deg) > 0.01:
        canvas = canvas.rotate(angle_deg, resample=Image.Resampling.BICUBIC, center=(cx, foot_y))
    return canvas


def make_strip(frames, out_path):
    cw, ch = frames[0].size
    strip = Image.new("RGBA", (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        strip.paste(f, (i * cw, 0), f)
    strip.save(out_path)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python process-puppy.py <raw-green-screen-image>")
    src_raw = sys.argv[1]
    os.makedirs(OUT_SHEETS, exist_ok=True)
    os.makedirs(OUT_FRAMES, exist_ok=True)

    raw = Image.open(src_raw).convert("RGBA")
    clean = chroma_key_green(raw)
    poses = slice_four_poses(clean)
    if len(poses) != 4:
        raise RuntimeError(f"Expected 4 poses, got {len(poses)}")

    # Unify scale so the tallest pose is ~400px inside 540x620 cell
    max_h = max(p.height for p in poses)
    max_w = max(p.width for p in poses)
    base_scale = min(400.0 / max_h, 420.0 / max_w)

    p_work, p_block, p_celeb, p_rest = poses

    # 1. Main 4-pose sheet
    make_strip(
        [
            place_in_cell(p_work, base_scale, angle_deg=-3.0, y_shift=0),
            place_in_cell(p_block, base_scale, angle_deg=0.0, y_shift=0),
            place_in_cell(p_celeb, base_scale, angle_deg=-4.0, y_shift=-12),
            place_in_cell(p_rest, base_scale, angle_deg=0.0, y_shift=4),
        ],
        os.path.join(OUT_SHEETS, "puppy.png"),
    )

    # 2. Animated strips
    make_strip(
        [
            place_in_cell(p_work, base_scale, angle_deg=-5.5, y_shift=-8, sx=0.98, sy=1.02),
            place_in_cell(p_work, base_scale, angle_deg=0.0, y_shift=0, sx=1.02, sy=0.98),
            place_in_cell(p_work, base_scale, angle_deg=5.5, y_shift=-8, sx=0.98, sy=1.02),
            place_in_cell(p_work, base_scale, angle_deg=0.0, y_shift=0, sx=1.02, sy=0.98),
        ],
        os.path.join(OUT_FRAMES, "puppy-working.png"),
    )

    make_strip(
        [
            place_in_cell(p_block, base_scale, angle_deg=-3.5, y_shift=-8, sx=0.99, sy=1.02),
            place_in_cell(p_block, base_scale, angle_deg=3.5, y_shift=-16, sx=0.98, sy=1.03),
        ],
        os.path.join(OUT_FRAMES, "puppy-blocked.png"),
    )

    make_strip(
        [
            place_in_cell(p_celeb, base_scale, angle_deg=-7.0, y_shift=-26, sx=0.96, sy=1.05),
            place_in_cell(p_celeb, base_scale, angle_deg=0.0, y_shift=-4, sx=1.03, sy=0.97),
            place_in_cell(p_celeb, base_scale, angle_deg=7.0, y_shift=-26, sx=0.96, sy=1.05),
            place_in_cell(p_celeb, base_scale, angle_deg=0.0, y_shift=0, sx=1.02, sy=0.98),
        ],
        os.path.join(OUT_FRAMES, "puppy-celebrate.png"),
    )

    make_strip(
        [
            place_in_cell(p_rest, base_scale, angle_deg=0.0, y_shift=4, sx=1.01, sy=0.99),
            place_in_cell(p_rest, base_scale, angle_deg=0.0, y_shift=6, sx=1.04, sy=0.95),
        ],
        os.path.join(OUT_FRAMES, "puppy-resting.png"),
    )

    print("Processed Puppy transparent sheet + 4 animation strips successfully!")
