using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace HerdrPets
{
    public enum PetPose
    {
        Working = 0,
        Blocked = 1,
        Celebrate = 2,
        Resting = 3
    }

    public class SpriteFrame
    {
        public Bitmap Image;
        public float Width;
        public float Height;
        public float AnchorX; // 0..1 horizontal centroid of opaque pixels
    }

    public static class SpriteBank
    {
        public static readonly PetCharacter[] ConcreteCharacters = new PetCharacter[]
        {
            PetCharacter.Claude,
            PetCharacter.Codex,
            PetCharacter.Pi,
            PetCharacter.Agy,
            PetCharacter.Mochi,
            PetCharacter.Duck,
            PetCharacter.Jelly,
            PetCharacter.Bot,
            PetCharacter.Puppy
        };

        public static readonly PetCharacter[] GenericCharacters = new PetCharacter[]
        {
            PetCharacter.Mochi,
            PetCharacter.Duck,
            PetCharacter.Jelly,
            PetCharacter.Bot,
            PetCharacter.Puppy
        };

        private static readonly PetPose[] AllPoses = new PetPose[]
        {
            PetPose.Working,
            PetPose.Blocked,
            PetPose.Celebrate,
            PetPose.Resting
        };

        private static readonly Dictionary<string, SpriteFrame[]> ScaledCache = new Dictionary<string, SpriteFrame[]>();
        private static readonly Dictionary<PetCharacter, Dictionary<PetPose, List<RawCrop>>> RawCache =
            new Dictionary<PetCharacter, Dictionary<PetPose, List<RawCrop>>>();

        private class RawCrop
        {
            public Bitmap Image;
            public float BaseW;
            public float BaseH;
            public float AnchorX;
        }

        public static string GetDisplayTitle(PetCharacter c)
        {
            switch (c)
            {
                case PetCharacter.Auto: return "Auto (Claude/Codex/Pi/Antigravity)";
                case PetCharacter.AllRandom: return "Random Generic (Per Session)";
                case PetCharacter.Claude: return "Claude";
                case PetCharacter.Codex: return "Codex";
                case PetCharacter.Pi: return "Pi";
                case PetCharacter.Agy: return "Antigravity";
                case PetCharacter.Mochi: return "Mochi";
                case PetCharacter.Duck: return "Duck";
                case PetCharacter.Jelly: return "Jelly";
                case PetCharacter.Bot: return "Bot";
                case PetCharacter.Puppy: return "Puppy";
                default: return c.ToString();
            }
        }

        public static string GetAssetKey(PetCharacter c)
        {
            return c.ToString().ToLowerInvariant();
        }

        public static string NormalizeAgentKind(string app, string foreground, string title)
        {
            string[] candidates = new string[] { app, foreground, title };
            for (int i = 0; i < candidates.Length; i++)
            {
                string raw = (candidates[i] ?? "").Trim().ToLowerInvariant();
                if (raw.Length == 0) continue;

                if (raw == "claude-code" || raw == "claude" || raw.Contains("claude"))
                    return "claude";
                if (raw == "codex" || raw.Contains("codex"))
                    return "codex";
                if (raw == "antigravity" || raw == "agy" || raw.Contains("antigravity"))
                    return "agy";
                if (raw == "pi" || raw == "pi-agent" || raw.StartsWith("pi ") || raw.Contains("π"))
                    return "pi";

                if (i == 0) return raw;
            }
            return "";
        }

        public static bool IsDedicatedCharacter(PetCharacter c)
        {
            return c == PetCharacter.Claude || c == PetCharacter.Codex || c == PetCharacter.Pi || c == PetCharacter.Agy;
        }

        public static bool IsAllowedForAgentKind(PetCharacter candidate, string normalizedKind)
        {
            if (!IsDedicatedCharacter(candidate))
                return true;
            if (candidate == PetCharacter.Claude) return normalizedKind == "claude";
            if (candidate == PetCharacter.Codex) return normalizedKind == "codex";
            if (candidate == PetCharacter.Pi) return normalizedKind == "pi";
            if (candidate == PetCharacter.Agy) return normalizedKind == "agy";
            return false;
        }

        public static PetCharacter PickForAgent(string address, string app, string foreground, string title, PetSettings settings)
        {
            string kind = NormalizeAgentKind(app, foreground, title);

            // 1. Per-session override (only allowed if generic OR matches this agent's own exclusive character)
            if (settings != null && settings.PerAgentCharacter != null && !string.IsNullOrEmpty(address))
            {
                string custom;
                if (settings.PerAgentCharacter.TryGetValue(address, out custom))
                {
                    PetCharacter parsed;
                    if (Enum.TryParse<PetCharacter>(custom, true, out parsed) &&
                        parsed != PetCharacter.Auto && parsed != PetCharacter.AllRandom &&
                        IsAllowedForAgentKind(parsed, kind))
                    {
                        return parsed;
                    }
                }
            }

            PetCharacter global = settings != null ? settings.GetCharacterEnum() : PetCharacter.Auto;

            // 2. Global fixed character override (only applied if allowed for this agent kind)
            if (global != PetCharacter.Auto && global != PetCharacter.AllRandom)
            {
                if (IsAllowedForAgentKind(global, kind))
                    return global;
            }

            // 3. "Random Generic (Per Session)" mode — picks from the 12 generic characters so exclusive icons never collide
            if (global == PetCharacter.AllRandom)
            {
                return PickByFnv1a(GenericCharacters, address ?? "");
            }

            // 4. Default Auto mode: dedicated characters for claude, codex, pi, agy; generic 12 for others
            if (kind == "claude") return PetCharacter.Claude;
            if (kind == "codex") return PetCharacter.Codex;
            if (kind == "pi") return PetCharacter.Pi;
            if (kind == "agy") return PetCharacter.Agy;

            string hashKey = !string.IsNullOrEmpty(kind) ? kind : (address ?? "agent");
            return PickByFnv1a(GenericCharacters, hashKey);
        }

        private static PetCharacter PickByFnv1a(PetCharacter[] pool, string key)
        {
            uint hash = 2166136261u;
            byte[] bytes = Encoding.UTF8.GetBytes(key ?? "");
            for (int i = 0; i < bytes.Length; i++)
            {
                hash ^= bytes[i];
                hash = unchecked(hash * 16777619u);
            }
            return pool[(int)(hash % (uint)pool.Length)];
        }

        public static string AssetsRoot
        {
            get
            {
                string exeDir = AppDomain.CurrentDomain.BaseDirectory;
                string direct = Path.Combine(exeDir, "assets");
                if (Directory.Exists(direct)) return direct;

                string parent = Path.GetFullPath(Path.Combine(exeDir, "..", "assets"));
                if (Directory.Exists(parent)) return parent;

                return direct;
            }
        }

        private static float GetVisualScaleBoost(PetCharacter character)
        {
            // Full-bodied upright bipedal characters look visually slimmer at equal height;
            // give Puppy a slight boost so its head & visual presence match rounder pets.
            if (character == PetCharacter.Puppy) return 1.28f;
            return 1.0f;
        }

        public static SpriteFrame[] GetFrames(PetCharacter character, PetPose pose, bool flipX, int targetSizePx)
        {
            if (character == PetCharacter.Auto || character == PetCharacter.AllRandom)
                character = PetCharacter.Claude;
            if (targetSizePx < 24) targetSizePx = 24;

            string cacheKey = character.ToString() + "|" + pose.ToString() + "|" + (flipX ? "L" : "R") + "|" + targetSizePx;
            SpriteFrame[] cached;
            if (ScaledCache.TryGetValue(cacheKey, out cached))
                return cached;

            Dictionary<PetPose, List<RawCrop>> rawMap = LoadRawCharacter(character);
            List<RawCrop> rawList;
            if (!rawMap.TryGetValue(pose, out rawList) || rawList.Count == 0)
            {
                // Fallback placeholder if assets folder is missing
                SpriteFrame fallback = CreateFallbackFrame(targetSizePx);
                ScaledCache[cacheKey] = new SpriteFrame[] { fallback };
                return ScaledCache[cacheKey];
            }

            float ratio = (targetSizePx / 48.0f) * GetVisualScaleBoost(character);
            SpriteFrame[] result = new SpriteFrame[rawList.Count];
            for (int i = 0; i < rawList.Count; i++)
            {
                RawCrop rc = rawList[i];
                int w = Math.Max(4, (int)Math.Round(rc.BaseW * ratio));
                int h = Math.Max(4, (int)Math.Round(rc.BaseH * ratio));
                Bitmap scaled = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
                using (Graphics g = Graphics.FromImage(scaled))
                {
                    g.CompositingMode = CompositingMode.SourceCopy;
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.Clear(Color.Transparent);

                    if (flipX)
                    {
                        g.TranslateTransform(w, 0);
                        g.ScaleTransform(-1f, 1f);
                    }
                    g.DrawImage(rc.Image, new Rectangle(0, 0, w, h));
                }

                result[i] = new SpriteFrame
                {
                    Image = scaled,
                    Width = w,
                    Height = h,
                    AnchorX = flipX ? (1.0f - rc.AnchorX) : rc.AnchorX
                };
            }

            ScaledCache[cacheKey] = result;
            return result;
        }

        public static Bitmap GetPreviewBitmap(PetCharacter character, int boxSize)
        {
            if (character == PetCharacter.Auto || character == PetCharacter.AllRandom)
                character = PetCharacter.Claude;
            SpriteFrame[] frames = GetFrames(character, PetPose.Working, false, (int)(boxSize * 0.82f));
            Bitmap bmp = new Bitmap(boxSize, boxSize, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.CompositingQuality = CompositingQuality.HighQuality;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.Clear(Color.Transparent);
                if (frames.Length > 0)
                {
                    SpriteFrame f = frames[0];
                    float maxDim = boxSize - 4f;
                    float fit = Math.Min(1.0f, Math.Min(maxDim / f.Width, maxDim / f.Height));
                    float dw = f.Width * fit;
                    float dh = f.Height * fit;
                    float x = (boxSize - dw) / 2f;
                    float y = (boxSize - dh) / 2f;
                    g.DrawImage(f.Image, new RectangleF(x, y, dw, dh));
                }
            }
            return bmp;
        }

        public static Icon CreateTrayIcon()
        {
            try
            {
                string trayPng = Path.Combine(AssetsRoot, "menubar-icon.png");
                Bitmap bmp;
                if (File.Exists(trayPng))
                {
                    using (Bitmap src = new Bitmap(trayPng))
                    {
                        bmp = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
                        using (Graphics g = Graphics.FromImage(bmp))
                        {
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.Clear(Color.Transparent);
                            g.DrawImage(src, new Rectangle(2, 2, 28, 28));
                        }
                    }
                }
                else
                {
                    bmp = GetPreviewBitmap(PetCharacter.Claude, 32);
                }

                IntPtr hIcon = bmp.GetHicon();
                Icon tmp = Icon.FromHandle(hIcon);
                Icon copy = (Icon)tmp.Clone();
                NativeMethods.DestroyIcon(hIcon);
                bmp.Dispose();
                return copy;
            }
            catch
            {
                return SystemIcons.Application;
            }
        }

        private static Dictionary<PetPose, List<RawCrop>> LoadRawCharacter(PetCharacter character)
        {
            Dictionary<PetPose, List<RawCrop>> cached;
            if (RawCache.TryGetValue(character, out cached))
                return cached;

            Dictionary<PetPose, List<RawCrop>> result = new Dictionary<PetPose, List<RawCrop>>();
            string key = GetAssetKey(character);
            string sheetPath = Path.Combine(AssetsRoot, "sheets", key + ".png");

            List<SlicedCell> sheet = SliceStrip(sheetPath, AllPoses.Length);
            if (sheet.Count == AllPoses.Length)
            {
                int maxH = 1;
                int maxW = 1;
                for (int i = 0; i < sheet.Count; i++)
                {
                    if (sheet[i].Image.Height > maxH) maxH = sheet[i].Image.Height;
                    if (sheet[i].Image.Width > maxW) maxW = sheet[i].Image.Width;
                }

                // Same reference scaling as macOS herdr-pets: baseSize=48, max width=60
                float sheetScale = Math.Min(48.0f / maxH, 60.0f / maxW);

                for (int i = 0; i < AllPoses.Length; i++)
                {
                    PetPose pose = AllPoses[i];
                    SlicedCell still = sheet[i];
                    string poseName = pose.ToString().ToLowerInvariant();
                    int animCount = (pose == PetPose.Blocked || pose == PetPose.Resting) ? 2 : 4;
                    string framePath = Path.Combine(AssetsRoot, "frames", key + "-" + poseName + ".png");

                    List<SlicedCell> animCells = SliceStrip(framePath, animCount);
                    List<RawCrop> crops = new List<RawCrop>();

                    if (animCells.Count > 0)
                    {
                        int animMaxH = 1;
                        for (int j = 0; j < animCells.Count; j++)
                        {
                            if (animCells[j].Image.Height > animMaxH) animMaxH = animCells[j].Image.Height;
                        }
                        float stripScale = (still.Image.Height * sheetScale) / animMaxH;
                        for (int j = 0; j < animCells.Count; j++)
                        {
                            crops.Add(new RawCrop
                            {
                                Image = animCells[j].Image,
                                BaseW = animCells[j].Image.Width * stripScale,
                                BaseH = animCells[j].Image.Height * stripScale,
                                AnchorX = animCells[j].CentroidX
                            });
                        }
                        still.Image.Dispose();
                    }
                    else
                    {
                        crops.Add(new RawCrop
                        {
                            Image = still.Image,
                            BaseW = still.Image.Width * sheetScale,
                            BaseH = still.Image.Height * sheetScale,
                            AnchorX = still.CentroidX
                        });
                    }
                    result[pose] = crops;
                }
            }

            RawCache[character] = result;
            return result;
        }

        private class SlicedCell
        {
            public Bitmap Image;
            public float CentroidX;
        }

        private static List<SlicedCell> SliceStrip(string filePath, int count)
        {
            List<SlicedCell> output = new List<SlicedCell>();
            if (!File.Exists(filePath) || count <= 0)
                return output;

            using (Bitmap loaded = new Bitmap(filePath))
            using (Bitmap src = EnsureArgb32(loaded))
            {
                int w = src.Width;
                int h = src.Height;
                byte[] bgra = CopyPixels(src);
                int[] colCounts = new int[w];

                for (int y = 0; y < h; y++)
                {
                    int rowOff = y * w * 4;
                    for (int x = 0; x < w; x++)
                    {
                        if (bgra[rowOff + x * 4 + 3] > 32)
                            colCounts[x]++;
                    }
                }

                int[] cuts = new int[count + 1];
                cuts[0] = 0;
                cuts[count] = w;
                int reach = Math.Max(1, w / (4 * count));

                for (int i = 1; i < count; i++)
                {
                    int expected = w * i / count;
                    int lo = Math.Max(0, expected - reach);
                    int hi = Math.Min(w - 1, expected + reach);
                    int best = expected;
                    for (int x = lo; x <= hi; x++)
                    {
                        if (colCounts[x] < colCounts[best] ||
                            (colCounts[x] == colCounts[best] && Math.Abs(x - expected) < Math.Abs(best - expected)))
                        {
                            best = x;
                        }
                    }
                    cuts[i] = best;
                }

                int minColPixels = Math.Max(3, h / 120);
                for (int i = 0; i < count; i++)
                {
                    int cellLeft = cuts[i];
                    int cellRight = cuts[i + 1];
                    int cellW = cellRight - cellLeft;
                    if (cellW <= 0) continue;

                    int minRowPixels = Math.Max(3, cellW / 120);
                    int left = -1, right = -1, top = -1, bottom = -1;

                    for (int x = cellLeft; x < cellRight; x++)
                    {
                        if (colCounts[x] > minColPixels)
                        {
                            if (left < 0) left = x;
                            right = x;
                        }
                    }

                    for (int y = 0; y < h; y++)
                    {
                        int rowOff = y * w * 4;
                        int cnt = 0;
                        for (int x = cellLeft; x < cellRight; x++)
                        {
                            if (bgra[rowOff + x * 4 + 3] > 32) cnt++;
                        }
                        if (cnt > minRowPixels)
                        {
                            if (top < 0) top = y;
                            bottom = y;
                        }
                    }

                    if (left < 0 || top < 0) continue;

                    int x0 = Math.Max(cellLeft, left - 3);
                    int x1 = Math.Min(cellRight, right + 4);
                    int y0 = Math.Max(0, top - 3);
                    int y1 = Math.Min(h, bottom + 4);
                    int cw = x1 - x0;
                    int ch = y1 - y0;
                    if (cw <= 0 || ch <= 0) continue;

                    // Compute horizontal centroid of opaque pixels inside bounds
                    long sumX = 0;
                    long pixCount = 0;
                    for (int y = y0; y < y1; y++)
                    {
                        int rowOff = y * w * 4;
                        for (int x = x0; x < x1; x++)
                        {
                            if (bgra[rowOff + x * 4 + 3] > 32)
                            {
                                sumX += (x - x0);
                                pixCount++;
                            }
                        }
                    }
                    float centroid = pixCount > 0 ? ((float)sumX / pixCount) / cw : 0.5f;

                    Bitmap cropped = new Bitmap(cw, ch, PixelFormat.Format32bppArgb);
                    using (Graphics g = Graphics.FromImage(cropped))
                    {
                        g.CompositingMode = CompositingMode.SourceCopy;
                        g.DrawImage(src, new Rectangle(0, 0, cw, ch), new Rectangle(x0, y0, cw, ch), GraphicsUnit.Pixel);
                    }

                    output.Add(new SlicedCell { Image = cropped, CentroidX = centroid });
                }
            }

            return output;
        }

        private static Bitmap EnsureArgb32(Bitmap src)
        {
            Bitmap copy = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(copy))
            {
                g.CompositingMode = CompositingMode.SourceCopy;
                g.DrawImage(src, new Rectangle(0, 0, src.Width, src.Height));
            }
            return copy;
        }

        private static byte[] CopyPixels(Bitmap bmp)
        {
            Rectangle rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
            BitmapData data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            try
            {
                int total = bmp.Width * bmp.Height * 4;
                byte[] buf = new byte[total];
                if (data.Stride == bmp.Width * 4)
                {
                    Marshal.Copy(data.Scan0, buf, 0, total);
                }
                else
                {
                    int rowBytes = bmp.Width * 4;
                    for (int y = 0; y < bmp.Height; y++)
                    {
                        IntPtr rowPtr = new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride);
                        Marshal.Copy(rowPtr, buf, y * rowBytes, rowBytes);
                    }
                }
                return buf;
            }
            finally
            {
                bmp.UnlockBits(data);
            }
        }

        private static SpriteFrame CreateFallbackFrame(int sizePx)
        {
            Bitmap bmp = new Bitmap(sizePx, sizePx, PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(bmp))
            using (SolidBrush br = new SolidBrush(Color.FromArgb(255, 224, 134, 96)))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                g.FillEllipse(br, 4, 4, sizePx - 8, sizePx - 8);
            }
            return new SpriteFrame { Image = bmp, Width = sizePx, Height = sizePx, AnchorX = 0.5f };
        }
    }
}
