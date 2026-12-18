using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;

namespace HerdrPets
{
    /// <summary>
    /// A tiny, ultra-lightweight per-pet Win32 layered window (~220x155 px instead of full screen).
    /// Transparent pixels (alpha == 0) automatically pass clicks through; opaque pet pixels
    /// handle hover, click-to-focus, drag-and-drop, and right-click context menu.
    /// </summary>
    public class PetWindow : Form
    {
        private readonly string _address;
        private readonly PetSimulation _sim;
        private readonly Func<PetSettings> _getSettings;
        private readonly Action _saveSettings;
        private readonly Action _openSettingsDialog;
        private readonly Action _quitApp;

        private Bitmap _surface;
        private Point _mouseDownScreen;
        private bool _didDrag;
        private PetEntity _lastPet;

        public PetWindow(
            string address,
            PetSimulation sim,
            Func<PetSettings> getSettings,
            Action saveSettings,
            Action openSettingsDialog,
            Action quitApp)
        {
            _address = address;
            _sim = sim;
            _getSettings = getSettings;
            _saveSettings = saveSettings;
            _openSettingsDialog = openSettingsDialog;
            _quitApp = quitApp;

            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;

            Size sz = PetSimulation.GetMiniCanvasSize(getSettings().PetSizePx);
            Bounds = new Rectangle(-1000, -1000, sz.Width, sz.Height);
            _surface = new Bitmap(sz.Width, sz.Height, PixelFormat.Format32bppPArgb);

            MouseDown += OnPetMouseDown;
            MouseMove += OnPetMouseMove;
            MouseUp += OnPetMouseUp;
            MouseEnter += OnPetMouseEnter;
            MouseLeave += OnPetMouseLeave;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED
                            | NativeMethods.WS_EX_TOPMOST
                            | NativeMethods.WS_EX_TOOLWINDOW
                            | NativeMethods.WS_EX_NOACTIVATE;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_MOUSEACTIVATE)
            {
                m.Result = (IntPtr)NativeMethods.MA_NOACTIVATE;
                return;
            }
            base.WndProc(ref m);
        }

        public void ShowNoActivate()
        {
            if (!IsHandleCreated) CreateHandle();
            NativeMethods.ShowWindow(Handle, NativeMethods.SW_SHOWNOACTIVATE);
            EnsureTopMost();
        }

        public void EnsureTopMost()
        {
            if (!IsHandleCreated) return;
            NativeMethods.SetWindowPos(
                Handle,
                NativeMethods.HWND_TOPMOST,
                0, 0, 0, 0,
                NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE | NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
        }

        public void RenderPet(PetEntity pet, PetSettings settings)
        {
            _lastPet = pet;
            if (!IsHandleCreated) return;

            Size needed = PetSimulation.GetMiniCanvasSize(settings.PetSizePx);
            if (_surface == null || _surface.Width != needed.Width || _surface.Height != needed.Height)
            {
                if (_surface != null) _surface.Dispose();
                _surface = new Bitmap(needed.Width, needed.Height, PixelFormat.Format32bppPArgb);
            }

            int originX, originY;
            using (Graphics g = Graphics.FromImage(_surface))
            {
                g.Clear(Color.Transparent);
                _sim.RenderSinglePet(g, pet, settings, _surface.Width, _surface.Height, out originX, out originY);
            }

            PresentBitmap(_surface, originX, originY);
        }

        private void PresentBitmap(Bitmap bitmap, int screenX, int screenY)
        {
            IntPtr screenDc = NativeMethods.GetDC(IntPtr.Zero);
            IntPtr memDc = NativeMethods.CreateCompatibleDC(screenDc);
            IntPtr hBitmap = IntPtr.Zero;
            IntPtr oldBitmap = IntPtr.Zero;

            try
            {
                hBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
                oldBitmap = NativeMethods.SelectObject(memDc, hBitmap);

                NativeMethods.SIZE size = new NativeMethods.SIZE(bitmap.Width, bitmap.Height);
                NativeMethods.POINT pointSource = new NativeMethods.POINT(0, 0);
                NativeMethods.POINT topPos = new NativeMethods.POINT(screenX, screenY);

                NativeMethods.BLENDFUNCTION blend = new NativeMethods.BLENDFUNCTION();
                blend.BlendOp = NativeMethods.AC_SRC_OVER;
                blend.BlendFlags = 0;
                blend.SourceConstantAlpha = 255;
                blend.AlphaFormat = NativeMethods.AC_SRC_ALPHA;

                NativeMethods.UpdateLayeredWindow(
                    Handle,
                    screenDc,
                    ref topPos,
                    ref size,
                    memDc,
                    ref pointSource,
                    0,
                    ref blend,
                    NativeMethods.ULW_ALPHA);
            }
            finally
            {
                NativeMethods.ReleaseDC(IntPtr.Zero, screenDc);
                if (hBitmap != IntPtr.Zero)
                {
                    NativeMethods.SelectObject(memDc, oldBitmap);
                    NativeMethods.DeleteObject(hBitmap);
                }
                NativeMethods.DeleteDC(memDc);
            }
        }

        private void OnPetMouseEnter(object sender, EventArgs e)
        {
            _sim.HoveredAddress = _address;
        }

        private void OnPetMouseLeave(object sender, EventArgs e)
        {
            if (string.Equals(_sim.HoveredAddress, _address, StringComparison.OrdinalIgnoreCase))
                _sim.HoveredAddress = null;
        }

        private void OnPetMouseDown(object sender, MouseEventArgs e)
        {
            if (_lastPet == null) return;
            Point screenPt = Cursor.Position;

            if (e.Button == MouseButtons.Left)
            {
                _mouseDownScreen = screenPt;
                _didDrag = false;
                _sim.DraggedPet = _lastPet;
                _lastPet.IsDragging = true;
                _lastPet.LastDragX = _lastPet.X;
                _lastPet.DragOffsetX = _lastPet.X - screenPt.X;
                _lastPet.DragOffsetY = _lastPet.Y - screenPt.Y;
                Capture = true;
            }
        }

        private void OnPetMouseMove(object sender, MouseEventArgs e)
        {
            if (_sim.DraggedPet != null && _sim.DraggedPet == _lastPet && e.Button == MouseButtons.Left)
            {
                Point screenPt = Cursor.Position;
                int dx = screenPt.X - _mouseDownScreen.X;
                int dy = screenPt.Y - _mouseDownScreen.Y;
                if (dx * dx + dy * dy > 25)
                    _didDrag = true;

                if (_didDrag)
                {
                    _lastPet.X = screenPt.X + _lastPet.DragOffsetX;
                    _lastPet.Y = screenPt.Y + _lastPet.DragOffsetY;
                    _lastPet.TargetX = _lastPet.X;
                    _lastPet.TargetY = _lastPet.Y;
                }
            }
        }

        private void OnPetMouseUp(object sender, MouseEventArgs e)
        {
            if (_sim.DraggedPet != null && _sim.DraggedPet == _lastPet)
            {
                Capture = false;
                PetEntity pet = _lastPet;
                pet.IsDragging = false;
                _sim.DraggedPet = null;

                if (_didDrag)
                {
                    pet.IsFalling = true;
                    pet.FallTime = 0f;
                    pet.Vy = 0f;
                }
                else if (e.Button == MouseButtons.Left)
                {
                    PetSettings settings = _getSettings();
                    if (settings.ClickToFocus && !pet.IsDemo)
                    {
                        HerdrClient.FocusAgentInHerdr(pet.Address);
                    }
                    else
                    {
                        pet.HopVelocity = 185f;
                    }
                }
            }
        }

        private void ShowPetContextMenu(PetEntity pet, Point screenPos)
        {
            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem header = new ToolStripMenuItem(pet.DisplayName + " [" + pet.Status + "]");
            header.Enabled = false;
            menu.Items.Add(header);
            menu.Items.Add(new ToolStripSeparator());

            if (!pet.IsDemo)
            {
                ToolStripMenuItem focusItem = new ToolStripMenuItem("Focus in Herdr App");
                focusItem.Click += delegate { HerdrClient.FocusAgentInHerdr(pet.Address); };
                menu.Items.Add(focusItem);
            }

            ToolStripMenuItem charMenu = new ToolStripMenuItem("Change Pet Character");
            for (int i = 0; i < SpriteBank.ConcreteCharacters.Length; i++)
            {
                PetCharacter ch = SpriteBank.ConcreteCharacters[i];
                ToolStripMenuItem item = new ToolStripMenuItem(SpriteBank.GetDisplayTitle(ch));
                item.Checked = (pet.Character == ch);
                item.Click += delegate
                {
                    PetSettings s = _getSettings();
                    s.PerAgentCharacter[pet.Address] = ch.ToString();
                    _saveSettings();
                };
                charMenu.DropDownItems.Add(item);
            }
            menu.Items.Add(charMenu);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem settingsItem = new ToolStripMenuItem("Settings...");
            settingsItem.Click += delegate { _openSettingsDialog(); };
            menu.Items.Add(settingsItem);

            ToolStripMenuItem quitItem = new ToolStripMenuItem("Quit Herdr Pets");
            quitItem.Click += delegate { _quitApp(); };
            menu.Items.Add(quitItem);

            menu.Show(screenPos);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _surface != null)
            {
                _surface.Dispose();
                _surface = null;
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>
    /// Coordinates the animation loop and manages one tiny PetWindow per active agent.
    /// </summary>
    public class OverlayWindow : Form
    {
        private readonly PetSimulation _sim;
        private readonly HerdrClient _client;
        private readonly Func<PetSettings> _getSettings;
        private readonly Action _saveSettings;
        private readonly Action _openSettingsDialog;
        private readonly Action _quitApp;

        private readonly Dictionary<string, PetWindow> _windows = new Dictionary<string, PetWindow>(StringComparer.OrdinalIgnoreCase);
        private readonly Timer _tickTimer;
        private readonly Stopwatch _clock = Stopwatch.StartNew();
        private long _lastTickMs;
        private float _topMostRefreshTimer;
        private Rectangle _workArea;

        public OverlayWindow(
            PetSimulation sim,
            HerdrClient client,
            Func<PetSettings> getSettings,
            Action saveSettings,
            Action openSettingsDialog,
            Action quitApp)
        {
            _sim = sim;
            _client = client;
            _getSettings = getSettings;
            _saveSettings = saveSettings;
            _openSettingsDialog = openSettingsDialog;
            _quitApp = quitApp;

            // Hidden 1x1 host window used strictly for UI-thread BeginInvoke marshalling
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            Opacity = 0;
            Size = new Size(1, 1);
            Location = new Point(-32000, -32000);
            CreateHandle();

            ApplyMonitorBounds();

            _lastTickMs = _clock.ElapsedMilliseconds;
            _tickTimer = new Timer();
            _tickTimer.Interval = 33; // ~30 FPS
            _tickTimer.Tick += OnTick;
            _tickTimer.Start();
        }

        public void ApplyMonitorBounds()
        {
            PetSettings settings = _getSettings();
            Rectangle bounds;
            ResolveMonitor(settings.Monitor, out bounds, out _workArea);
        }

        public static void ResolveMonitor(string monitorSetting, out Rectangle bounds, out Rectangle workArea)
        {
            Screen[] all = Screen.AllScreens;
            if (string.Equals(monitorSetting, "All", StringComparison.OrdinalIgnoreCase))
            {
                int minX = int.MaxValue, minY = int.MaxValue, maxX = int.MinValue, maxY = int.MinValue;
                int wMinX = int.MaxValue, wMinY = int.MaxValue, wMaxX = int.MinValue, wMaxY = int.MinValue;
                for (int i = 0; i < all.Length; i++)
                {
                    Rectangle b = all[i].Bounds;
                    if (b.Left < minX) minX = b.Left;
                    if (b.Top < minY) minY = b.Top;
                    if (b.Right > maxX) maxX = b.Right;
                    if (b.Bottom > maxY) maxY = b.Bottom;

                    Rectangle w = all[i].WorkingArea;
                    if (w.Left < wMinX) wMinX = w.Left;
                    if (w.Top < wMinY) wMinY = w.Top;
                    if (w.Right > wMaxX) wMaxX = w.Right;
                    if (w.Bottom > wMaxY) wMaxY = w.Bottom;
                }
                bounds = new Rectangle(minX, minY, maxX - minX, maxY - minY);
                workArea = new Rectangle(wMinX, wMinY, wMaxX - wMinX, wMaxY - wMinY);
                return;
            }

            if (monitorSetting != null && monitorSetting.StartsWith("Display ", StringComparison.OrdinalIgnoreCase))
            {
                int idx;
                if (int.TryParse(monitorSetting.Substring(8).Trim(), out idx) && idx >= 1 && idx <= all.Length)
                {
                    bounds = all[idx - 1].Bounds;
                    workArea = all[idx - 1].WorkingArea;
                    return;
                }
            }

            Screen primary = Screen.PrimaryScreen;
            bounds = primary.Bounds;
            workArea = primary.WorkingArea;
        }

        private void OnTick(object sender, EventArgs e)
        {
            long now = _clock.ElapsedMilliseconds;
            float dt = (now - _lastTickMs) / 1000f;
            _lastTickMs = now;
            if (dt > 0.1f) dt = 0.1f;

            PetSettings settings = _getSettings();
            if (!settings.Enabled)
            {
                HideAllPetWindows();
                return;
            }

            List<AgentRecord> agents = _client.GetSnapshot(settings.ShowIdleAgents, settings.ShowAllTerminals);
            _sim.SyncAgents(agents, settings, _workArea);

            NativeMethods.POINT pt;
            NativeMethods.GetCursorPos(out pt);
            Point cursorScreen = new Point(pt.x, pt.y);

            _sim.Step(dt, settings, _workArea, cursorScreen);

            _topMostRefreshTimer += dt;
            bool refreshZ = false;
            if (_topMostRefreshTimer >= 2.0f)
            {
                _topMostRefreshTimer = 0f;
                refreshZ = true;
            }

            List<PetEntity> pets = _sim.GetPets();
            HashSet<string> active = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < pets.Count; i++)
            {
                PetEntity pet = pets[i];
                active.Add(pet.Address);

                PetWindow win;
                if (!_windows.TryGetValue(pet.Address, out win) || win.IsDisposed)
                {
                    win = new PetWindow(
                        pet.Address,
                        _sim,
                        _getSettings,
                        _saveSettings,
                        _openSettingsDialog,
                        _quitApp);
                    _windows[pet.Address] = win;
                    win.ShowNoActivate();
                }

                win.RenderPet(pet, settings);
                if (refreshZ) win.EnsureTopMost();
            }

            List<string> stale = new List<string>();
            foreach (string key in _windows.Keys)
            {
                if (!active.Contains(key)) stale.Add(key);
            }
            for (int i = 0; i < stale.Count; i++)
            {
                PetWindow win = _windows[stale[i]];
                _windows.Remove(stale[i]);
                try { win.Close(); win.Dispose(); } catch { }
            }
        }

        private void HideAllPetWindows()
        {
            if (_windows.Count == 0) return;
            foreach (PetWindow win in _windows.Values)
            {
                try { win.Close(); win.Dispose(); } catch { }
            }
            _windows.Clear();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (_tickTimer != null)
                {
                    _tickTimer.Stop();
                    _tickTimer.Dispose();
                }
                HideAllPetWindows();
            }
            base.Dispose(disposing);
        }
    }
}
