using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;

namespace HerdrPets
{
    public class ConfettiParticle
    {
        public string OwnerAddress;
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public Color Color;
        public float Life;
        public float MaxLife;
        public int Size;
    }

    public class PetEntity
    {
        public string Address;
        public string DisplayName;
        public string App;
        public string Foreground;
        public string Title;
        public string Status;      // working, blocked, error, done, idle
        public string StatusMsg;
        public PetCharacter Character;
        public bool IsDemo;

        // Position in screen coordinates (bottom-center of pet sprite)
        public float X;
        public float Y;
        public float Vx;
        public float Vy;
        public float TargetX;
        public float TargetY;
        public bool FacingLeft;

        // Animation & AI timers
        public float AnimTime;
        public float StateTimer;
        public float PauseTimer;
        public float HopOffset;
        public float HopVelocity;
        public bool IsDragging;
        public float DragOffsetX;
        public float DragOffsetY;
        public float ConfettiTimer;
    }

    public class PetSimulation
    {
        private readonly Random _rng = new Random();
        private readonly Dictionary<string, PetEntity> _pets = new Dictionary<string, PetEntity>(StringComparer.OrdinalIgnoreCase);
        private readonly List<ConfettiParticle> _particles = new List<ConfettiParticle>();
        private float _demoCycleTime;

        private static readonly Color[] ConfettiColors = new Color[]
        {
            Color.FromArgb(255, 255, 107, 129),
            Color.FromArgb(255, 255, 211, 68),
            Color.FromArgb(255, 92, 232, 168),
            Color.FromArgb(255, 86, 198, 255),
            Color.FromArgb(255, 198, 134, 255)
        };

        public string HoveredAddress { get; set; }
        public PetEntity DraggedPet { get; set; }

        public List<PetEntity> GetPets()
        {
            List<PetEntity> list = new List<PetEntity>(_pets.Values);
            list.Sort(delegate(PetEntity a, PetEntity b)
            {
                return a.Y.CompareTo(b.Y);
            });
            return list;
        }

        public void SyncAgents(List<AgentRecord> liveAgents, PetSettings settings, Rectangle workArea)
        {
            List<AgentRecord> source = new List<AgentRecord>();
            if (liveAgents != null && liveAgents.Count > 0)
            {
                source.AddRange(liveAgents);
            }

            if (settings.IsDemoActive)
            {
                source.AddRange(BuildDemoAgents());
            }

            HashSet<string> activeKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < source.Count; i++)
            {
                AgentRecord a = source[i];
                activeKeys.Add(a.Address);

                PetEntity pet;
                if (!_pets.TryGetValue(a.Address, out pet))
                {
                    pet = new PetEntity();
                    pet.Address = a.Address;
                    pet.IsDemo = a.Address.StartsWith("demo-", StringComparison.OrdinalIgnoreCase);

                    float frac = (source.Count <= 1)
                        ? 0.5f
                        : (0.26f + 0.48f * ((float)i / Math.Max(1, source.Count - 1)));
                    pet.X = workArea.Left + workArea.Width * frac;
                    pet.Y = workArea.Bottom - 2;
                    pet.TargetX = pet.X;
                    pet.TargetY = pet.Y;
                    pet.AnimTime = (float)_rng.NextDouble() * 4f;
                    pet.StateTimer = 1.5f + (float)_rng.NextDouble() * 3f;
                    _pets[a.Address] = pet;
                }

                string prevStatus = pet.Status;
                pet.DisplayName = a.DisplayName;
                pet.App = a.App;
                pet.Foreground = a.Foreground;
                pet.Title = a.Title;
                pet.Status = string.IsNullOrEmpty(a.Status) ? "idle" : a.Status.ToLowerInvariant();
                pet.StatusMsg = a.StatusMsg ?? "";
                pet.Character = SpriteBank.PickForAgent(a.Address, a.App, a.Foreground, a.Title, settings);

                if (prevStatus != "done" && pet.Status == "done")
                {
                    SpawnConfettiBurst(pet.Address, pet.X, pet.Y - settings.PetSizePx * 0.75f, 14);
                }
            }

            List<string> toRemove = new List<string>();
            foreach (string key in _pets.Keys)
            {
                if (!activeKeys.Contains(key))
                    toRemove.Add(key);
            }
            for (int i = 0; i < toRemove.Count; i++)
            {
                if (DraggedPet != null && DraggedPet.Address == toRemove[i])
                    DraggedPet = null;
                _pets.Remove(toRemove[i]);
            }
        }

        private List<AgentRecord> BuildDemoAgents()
        {
            // Showcase the 4 designated agent characters: Claude, Codex, Pi, Antigravity!
            bool cycleDone = ((int)(_demoCycleTime / 8f) % 2) == 1;
            return new List<AgentRecord>
            {
                new AgentRecord
                {
                    Address = "demo-claude",
                    Name = "Claude",
                    App = "claude-code",
                    Status = "working",
                    StatusMsg = "Writing code...",
                    Reported = true,
                    IsLive = true
                },
                new AgentRecord
                {
                    Address = "demo-codex",
                    Name = "Codex",
                    App = "codex",
                    Status = "blocked",
                    StatusMsg = "Waiting for input!",
                    Reported = true,
                    IsLive = true
                },
                new AgentRecord
                {
                    Address = "demo-pi",
                    Name = "Pi",
                    App = "pi",
                    Status = cycleDone ? "done" : "working",
                    StatusMsg = cycleDone ? "Task complete!" : "Running build...",
                    Reported = true,
                    IsLive = true
                },
                new AgentRecord
                {
                    Address = "demo-agy",
                    Name = "Antigravity",
                    App = "antigravity",
                    Status = "idle",
                    StatusMsg = "Resting",
                    Reported = true,
                    IsLive = true
                }
            };
        }

        public void Step(float dt, PetSettings settings, Rectangle workArea, Point cursorScreen)
        {
            if (dt > 0.1f) dt = 0.1f;
            _demoCycleTime += dt;

            int spriteSize = settings.PetSizePx;
            int minX = workArea.Left + spriteSize / 2 + 14;
            int maxX = Math.Max(minX + 10, workArea.Right - spriteSize / 2 - 14);
            int minY = workArea.Top + spriteSize + 44;
            int maxY = Math.Max(minY + 10, workArea.Bottom - 2);
            MotionMode motion = settings.GetMotionEnum();

            foreach (PetEntity pet in _pets.Values)
            {
                pet.AnimTime += dt;

                if (pet.IsDragging)
                {
                    pet.HopOffset = 0;
                    pet.HopVelocity = 0;
                    continue;
                }

                if (motion != MotionMode.FreeRoam && pet.Status != "blocked" && pet.Status != "error")
                {
                    if (pet.Y < maxY - 1)
                    {
                        pet.Vy += 980f * dt;
                        pet.Y += pet.Vy * dt;
                        if (pet.Y >= maxY)
                        {
                            pet.Y = maxY;
                            pet.Vy = 0;
                        }
                    }
                    else
                    {
                        pet.Y = maxY;
                        pet.Vy = 0;
                    }
                }

                if (pet.HopOffset > 0 || pet.HopVelocity > 0)
                {
                    pet.HopOffset += pet.HopVelocity * dt;
                    pet.HopVelocity -= 520f * dt;
                    if (pet.HopOffset <= 0)
                    {
                        pet.HopOffset = 0;
                        pet.HopVelocity = 0;
                    }
                }

                if (pet.Status == "blocked" || pet.Status == "error")
                {
                    UpdateBlockedPet(pet, dt, settings, minX, maxX, minY, maxY, cursorScreen, spriteSize);
                }
                else if (pet.Status == "done")
                {
                    UpdateDonePet(pet, dt, spriteSize);
                }
                else if (pet.Status == "working")
                {
                    UpdateWorkingPet(pet, dt, motion, minX, maxX, minY, maxY);
                }
                else
                {
                    UpdateIdlePet(pet, dt, motion);
                }

                if (pet.X < minX) pet.X = minX;
                if (pet.X > maxX) pet.X = maxX;
                if (pet.Y < minY) pet.Y = minY;
                if (pet.Y > maxY) pet.Y = maxY;
            }

            for (int i = _particles.Count - 1; i >= 0; i--)
            {
                ConfettiParticle pt = _particles[i];
                pt.Life += dt;
                if (pt.Life >= pt.MaxLife)
                {
                    _particles.RemoveAt(i);
                    continue;
                }
                pt.X += pt.Vx * dt;
                pt.Y += pt.Vy * dt;
                pt.Vy += 260f * dt;
                pt.Vx *= 0.985f;
            }
        }

        private void UpdateBlockedPet(
            PetEntity pet, float dt, PetSettings settings,
            int minX, int maxX, int minY, int maxY,
            Point cursorScreen, int spriteSize)
        {
            if (settings.ChaseCursorWhenBlocked)
            {
                float desiredX = cursorScreen.X + (pet.X < cursorScreen.X ? -spriteSize * 0.9f : spriteSize * 0.9f);
                float desiredY = settings.GetMotionEnum() == MotionMode.FreeRoam
                    ? cursorScreen.Y + spriteSize * 0.55f
                    : maxY;

                desiredX = Clamp(desiredX, minX, maxX);
                desiredY = Clamp(desiredY, minY, maxY);

                float dx = desiredX - pet.X;
                float dy = desiredY - pet.Y;
                float dist = (float)Math.Sqrt(dx * dx + dy * dy);

                if (dist > 14f)
                {
                    float speed = 230f;
                    pet.Vx = (dx / dist) * speed;
                    pet.Vy = (dy / dist) * speed;
                    pet.X += pet.Vx * dt;
                    pet.Y += pet.Vy * dt;
                    pet.FacingLeft = dx < 0;
                }
                else
                {
                    pet.Vx = 0;
                    pet.Vy = 0;
                    pet.FacingLeft = cursorScreen.X < pet.X;
                    if (pet.HopOffset == 0 && (int)(pet.AnimTime * 2.4f) % 2 == 0)
                    {
                        pet.HopVelocity = 155f;
                    }
                }
            }
            else
            {
                pet.Vx = 0;
                if (pet.HopOffset == 0 && (int)(pet.AnimTime * 2.2f) % 2 == 0)
                    pet.HopVelocity = 145f;
            }
        }

        private void UpdateDonePet(PetEntity pet, float dt, int spriteSize)
        {
            pet.Vx = 0;
            if (pet.HopOffset == 0)
            {
                pet.HopVelocity = 180f;
            }
            pet.ConfettiTimer -= dt;
            if (pet.ConfettiTimer <= 0)
            {
                pet.ConfettiTimer = 0.65f;
                SpawnConfettiBurst(pet.Address, pet.X, pet.Y - spriteSize * 0.7f, 6);
            }
        }

        private void UpdateWorkingPet(PetEntity pet, float dt, MotionMode motion, int minX, int maxX, int minY, int maxY)
        {
            if (motion == MotionMode.Calm)
            {
                pet.Vx = 0;
                pet.Vy = 0;
                return;
            }

            if (pet.PauseTimer > 0)
            {
                pet.PauseTimer -= dt;
                pet.Vx = 0;
                pet.Vy = 0;
                return;
            }

            float dx = pet.TargetX - pet.X;
            float dy = (motion == MotionMode.FreeRoam) ? (pet.TargetY - pet.Y) : 0f;
            float dist = (float)Math.Sqrt(dx * dx + dy * dy);

            if (dist < 10f || pet.StateTimer <= 0)
            {
                if (_rng.NextDouble() < 0.35)
                {
                    pet.PauseTimer = 0.8f + (float)_rng.NextDouble() * 1.8f;
                }
                float step = 120f + (float)_rng.NextDouble() * 320f;
                float dir = _rng.NextDouble() < 0.5 ? -1f : 1f;
                pet.TargetX = Clamp(pet.X + dir * step, minX, maxX);
                pet.TargetY = (motion == MotionMode.FreeRoam)
                    ? Clamp(minY + (float)_rng.NextDouble() * (maxY - minY), minY, maxY)
                    : maxY;
                pet.StateTimer = 3.5f + (float)_rng.NextDouble() * 4.5f;
            }
            else
            {
                float speed = 68f;
                pet.StateTimer -= dt;
                pet.Vx = (dx / dist) * speed;
                pet.Vy = (dy / dist) * speed;
                pet.X += pet.Vx * dt;
                if (motion == MotionMode.FreeRoam) pet.Y += pet.Vy * dt;
                pet.FacingLeft = dx < 0;
            }
        }

        private void UpdateIdlePet(PetEntity pet, float dt, MotionMode motion)
        {
            pet.Vx = 0;
            pet.Vy = 0;
            pet.StateTimer -= dt;
            if (pet.StateTimer <= 0 && motion != MotionMode.Calm)
            {
                pet.StateTimer = 8f + (float)_rng.NextDouble() * 10f;
                pet.FacingLeft = _rng.NextDouble() < 0.5;
            }
        }

        private void SpawnConfettiBurst(string ownerAddress, float x, float y, int count)
        {
            for (int i = 0; i < count; i++)
            {
                double angle = -Math.PI * 0.15 - _rng.NextDouble() * Math.PI * 0.7;
                float speed = 55f + (float)_rng.NextDouble() * 95f;
                _particles.Add(new ConfettiParticle
                {
                    OwnerAddress = ownerAddress,
                    X = x + (float)(_rng.NextDouble() * 16 - 8),
                    Y = y,
                    Vx = (float)Math.Cos(angle) * speed,
                    Vy = (float)Math.Sin(angle) * speed,
                    Color = ConfettiColors[_rng.Next(ConfettiColors.Length)],
                    Life = 0,
                    MaxLife = 0.75f + (float)_rng.NextDouble() * 0.5f,
                    Size = 3 + _rng.Next(3)
                });
            }
        }

        public static Size GetMiniCanvasSize(int petSizePx)
        {
            int w = Math.Max(230, petSizePx + 150);
            int h = Math.Max(165, petSizePx + 112);
            return new Size(w, h);
        }

        public void RenderSinglePet(Graphics g, PetEntity pet, PetSettings settings, int canvasW, int canvasH, out int originX, out int originY)
        {
            int footY = canvasH - 12;
            int centerX = canvasW / 2;

            originX = (int)Math.Round(pet.X) - centerX;
            originY = (int)Math.Round(pet.Y) - footY;

            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

            bool isHovered = string.Equals(HoveredAddress, pet.Address, StringComparison.OrdinalIgnoreCase);

            // Pick pose & animation frame
            PetPose pose = MapStatusToPose(pet);
            SpriteFrame[] frames = SpriteBank.GetFrames(pet.Character, pose, pet.FacingLeft, settings.PetSizePx);
            SpriteFrame frame = PickFrame(frames, pose, pet);

            // Subtle walking bob for single-frame generic sprites so all 16 characters feel alive
            float extraBob = 0f;
            if (frames.Length == 1 && (pet.Status == "working" || Math.Abs(pet.Vx) > 8f))
            {
                extraBob = (float)Math.Abs(Math.Sin(pet.AnimTime * 7.5f)) * 4f;
            }

            // 1. Soft ground shadow
            float shadowW = Math.Max(22f, frame.Width * 0.66f);
            float shadowH = Math.Max(6f, settings.PetSizePx * 0.14f);
            int shadowAlpha = Math.Max(28, (int)(88 - (pet.HopOffset + extraBob) * 1.3f));
            using (SolidBrush shadowBrush = new SolidBrush(Color.FromArgb(shadowAlpha, 12, 14, 22)))
            {
                g.FillEllipse(shadowBrush,
                    centerX - shadowW / 2f,
                    footY - shadowH / 2f,
                    shadowW,
                    shadowH);
            }

            // 2. Draw sprite anchored horizontally by centroidX so animated limbs don't jitter!
            float drawX = centerX - frame.Width * frame.AnchorX;
            float drawY = footY - frame.Height - pet.HopOffset - extraBob;
            g.DrawImageUnscaled(frame.Image, (int)Math.Round(drawX), (int)Math.Round(drawY));

            // 3. Status badge above head
            DrawStatusBadge(g, pet, centerX, drawY, frame.Width, frame.Height);

            // 4. Label / hover tooltip pill
            LabelMode labelMode = settings.GetLabelEnum();
            bool showLabel = (labelMode == LabelMode.Always) || (labelMode == LabelMode.OnHover && isHovered);
            if (showLabel)
            {
                float pillBottom = drawY - (pet.Status == "blocked" || pet.Status == "error" ? 30f : 12f);
                DrawNamePill(g, pet, centerX, pillBottom, canvasW, isHovered);
            }

            // 5. Confetti particles
            for (int i = 0; i < _particles.Count; i++)
            {
                ConfettiParticle pt = _particles[i];
                if (!string.Equals(pt.OwnerAddress, pet.Address, StringComparison.OrdinalIgnoreCase))
                    continue;
                float lx = pt.X - originX;
                float ly = pt.Y - originY;
                if (lx < 0 || ly < 0 || lx >= canvasW || ly >= canvasH) continue;
                int alpha = (int)(255 * Math.Max(0f, 1f - pt.Life / pt.MaxLife));
                using (SolidBrush br = new SolidBrush(Color.FromArgb(alpha, pt.Color.R, pt.Color.G, pt.Color.B)))
                {
                    g.FillRectangle(br, lx, ly, pt.Size, pt.Size);
                }
            }
        }

        private static PetPose MapStatusToPose(PetEntity pet)
        {
            if (pet.Status == "blocked" || pet.Status == "error")
            {
                if (Math.Abs(pet.Vx) > 20f || Math.Abs(pet.Vy) > 20f)
                    return PetPose.Working;
                return PetPose.Blocked;
            }
            if (pet.Status == "done") return PetPose.Celebrate;
            if (pet.Status == "working") return PetPose.Working;
            return PetPose.Resting;
        }

        private static SpriteFrame PickFrame(SpriteFrame[] frames, PetPose pose, PetEntity pet)
        {
            if (frames.Length <= 1) return frames[0];
            float fps;
            if (pose == PetPose.Working)
                fps = (Math.Abs(pet.Vx) > 10f || Math.Abs(pet.Vy) > 10f) ? 6.5f : 3.0f;
            else if (pose == PetPose.Celebrate)
                fps = 6.0f;
            else if (pose == PetPose.Blocked)
                fps = 3.5f;
            else
                fps = 1.6f;

            int idx = ((int)(pet.AnimTime * fps)) % frames.Length;
            return frames[idx];
        }

        private static void DrawStatusBadge(Graphics g, PetEntity pet, float centerX, float drawY, float spriteW, float spriteH)
        {
            if (pet.Status == "blocked" || pet.Status == "error")
            {
                float bounce = (float)Math.Abs(Math.Sin(pet.AnimTime * 7.5f)) * 6f;
                int bw = 22;
                int bh = 22;
                float bx = centerX - bw / 2f;
                float by = drawY - bh - 4 - bounce;

                Color bg = pet.Status == "error"
                    ? Color.FromArgb(245, 235, 68, 86)
                    : Color.FromArgb(245, 248, 168, 42);

                using (GraphicsPath path = RoundedRect(new RectangleF(bx, by, bw, bh), 7f))
                using (SolidBrush br = new SolidBrush(bg))
                using (Pen pen = new Pen(Color.FromArgb(240, 32, 24, 24), 1.8f))
                {
                    g.FillPath(br, path);
                    g.DrawPath(pen, path);
                }

                using (SolidBrush wb = new SolidBrush(Color.FromArgb(255, 28, 22, 22)))
                {
                    g.FillRectangle(wb, centerX - 1.8f, by + 4.5f, 3.6f, 8.5f);
                    g.FillRectangle(wb, centerX - 1.8f, by + 15.0f, 3.6f, 3.2f);
                }
            }
            else if (pet.Status == "done")
            {
                float pulse = (float)Math.Sin(pet.AnimTime * 8f) * 2.5f;
                float sy = drawY - 12f - pulse;
                using (SolidBrush br = new SolidBrush(Color.FromArgb(250, 96, 232, 162)))
                {
                    g.FillRectangle(br, centerX - 2, sy - 6, 4, 12);
                    g.FillRectangle(br, centerX - 6, sy - 2, 12, 4);
                }
            }
            else if (pet.Status == "working")
            {
                int activeDot = (int)(pet.AnimTime * 4f) % 3;
                float dy = drawY - 9f;
                for (int d = 0; d < 3; d++)
                {
                    float dx = centerX - 8 + d * 6;
                    float lift = (d == activeDot) ? 2.5f : 0f;
                    int alpha = (d == activeDot) ? 235 : 135;
                    using (SolidBrush br = new SolidBrush(Color.FromArgb(alpha, 108, 206, 255)))
                    {
                        g.FillEllipse(br, dx, dy - lift, 4, 4);
                    }
                }
            }
            else
            {
                float phase = (pet.AnimTime * 0.7f) % 1.0f;
                int alpha = (int)(220 * (1f - Math.Abs(phase * 2f - 1f)));
                float zx = centerX + spriteW * 0.30f + phase * 8f;
                float zy = drawY + spriteH * 0.08f - phase * 14f;
                using (Font f = new Font("Consolas", 8.5f, FontStyle.Bold))
                using (SolidBrush br = new SolidBrush(Color.FromArgb(Math.Max(20, alpha), 196, 210, 240)))
                {
                    g.DrawString("z", f, br, zx, zy);
                }
            }
        }

        private static void DrawNamePill(Graphics g, PetEntity pet, float centerX, float bottomY, int canvasW, bool detailed)
        {
            string title = pet.DisplayName;
            string sub = "";
            if (detailed)
            {
                string st = pet.Status.ToUpperInvariant();
                sub = string.IsNullOrEmpty(pet.StatusMsg) ? st : (st + " - " + pet.StatusMsg);
                if (sub.Length > 28) sub = sub.Substring(0, 27) + "...";
            }

            using (Font fTitle = new Font("Segoe UI", 8.5f, FontStyle.Bold))
            using (Font fSub = new Font("Segoe UI", 7.5f, FontStyle.Regular))
            {
                SizeF sTitle = g.MeasureString(title, fTitle);
                SizeF sSub = detailed ? g.MeasureString(sub, fSub) : SizeF.Empty;

                float padX = 8f;
                float padY = 4f;
                float dotArea = 10f;
                float w = Math.Min(canvasW - 8f, Math.Max(sTitle.Width + dotArea, sSub.Width) + padX * 2f);
                float h = sTitle.Height + (detailed ? sSub.Height : 0f) + padY * 2f;

                float left = Clamp(centerX - w / 2f, 4f, Math.Max(4f, canvasW - w - 4f));
                float top = Math.Max(2f, bottomY - h - 2f);

                using (GraphicsPath path = RoundedRect(new RectangleF(left, top, w, h), 6f))
                using (SolidBrush bg = new SolidBrush(Color.FromArgb(232, 22, 25, 34)))
                using (Pen border = new Pen(Color.FromArgb(220, 72, 80, 102), 1f))
                {
                    g.FillPath(bg, path);
                    g.DrawPath(border, path);
                }

                Color dotCol = StatusColor(pet.Status);
                using (SolidBrush dotBr = new SolidBrush(dotCol))
                {
                    g.FillEllipse(dotBr, left + padX, top + padY + 4f, 6f, 6f);
                }

                using (SolidBrush textBr = new SolidBrush(Color.FromArgb(245, 242, 245, 252)))
                {
                    g.DrawString(title, fTitle, textBr, left + padX + dotArea, top + padY);
                }

                if (detailed)
                {
                    using (SolidBrush subBr = new SolidBrush(Color.FromArgb(220, 178, 188, 210)))
                    {
                        g.DrawString(sub, fSub, subBr, left + padX, top + padY + sTitle.Height);
                    }
                }
            }
        }

        private static Color StatusColor(string status)
        {
            switch (status)
            {
                case "blocked": return Color.FromArgb(255, 248, 174, 48);
                case "error": return Color.FromArgb(255, 242, 82, 98);
                case "working": return Color.FromArgb(255, 96, 198, 255);
                case "done": return Color.FromArgb(255, 86, 226, 152);
                default: return Color.FromArgb(255, 148, 158, 178);
            }
        }

        private static GraphicsPath RoundedRect(RectangleF r, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = radius * 2f;
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static float Clamp(float v, float min, float max)
        {
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }
    }
}
