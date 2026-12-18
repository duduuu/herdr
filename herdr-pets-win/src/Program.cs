using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace HerdrPets
{
    public class PetsTrayApplicationContext : ApplicationContext
    {
        private readonly PetSettings _settings;
        private readonly HerdrClient _client;
        private readonly PetSimulation _sim;
        private readonly OverlayWindow _overlay;
        private readonly NotifyIcon _trayIcon;
        private SettingsForm _settingsForm;
        private FileSystemWatcher _settingsWatcher;
        private System.Windows.Forms.Timer _reloadDebounce;

        private ToolStripMenuItem _toggleVisibleItem;
        private ToolStripMenuItem _demoItem;
        private ToolStripMenuItem _statusItem;
        private ToolStripMenuItem _charMenu;
        private ToolStripMenuItem _motionMenu;
        private ToolStripMenuItem _sizeMenu;

        public PetsTrayApplicationContext(bool forceDemo)
        {
            _settings = PetSettings.Load();
            if (forceDemo)
            {
                _settings.RuntimeDemo = true;
                _settings.Enabled = true;
            }

            _client = new HerdrClient();
            _sim = new PetSimulation();

            _overlay = new OverlayWindow(
                _sim,
                _client,
                delegate { return _settings; },
                delegate { _settings.Save(); },
                OpenSettings,
                QuitApp);

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = SpriteBank.CreateTrayIcon();
            _trayIcon.Text = "Herdr Pets for Windows";
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { OpenSettings(); };
            _trayIcon.ContextMenuStrip = BuildTrayMenu();

            _client.AgentsChanged += UpdateTrayStatus;
            _client.Start();

            StartSettingsWatcher();
            UpdateTrayStatus();
        }

        private void StartSettingsWatcher()
        {
            try
            {
                Directory.CreateDirectory(PetSettings.SettingsDir);
                _reloadDebounce = new System.Windows.Forms.Timer();
                _reloadDebounce.Interval = 140;
                _reloadDebounce.Tick += delegate
                {
                    _reloadDebounce.Stop();
                    ReloadExternalSettings();
                };

                _settingsWatcher = new FileSystemWatcher(PetSettings.SettingsDir, "settings.json");
                _settingsWatcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size;
                FileSystemEventHandler onFs = delegate
                {
                    if ((DateTime.UtcNow - PetSettings.LastSelfSaveUtc).TotalMilliseconds < 350)
                        return;
                    try
                    {
                        if (!_overlay.IsDisposed && _overlay.IsHandleCreated)
                        {
                            _overlay.BeginInvoke(new Action(delegate
                            {
                                _reloadDebounce.Stop();
                                _reloadDebounce.Start();
                            }));
                        }
                    }
                    catch { }
                };
                _settingsWatcher.Changed += onFs;
                _settingsWatcher.Created += onFs;
                _settingsWatcher.Renamed += delegate(object s, RenamedEventArgs e) { onFs(s, e); };
                _settingsWatcher.EnableRaisingEvents = true;
            }
            catch { }
        }

        private void ReloadExternalSettings()
        {
            PetSettings fresh = PetSettings.Load();
            bool startupChanged = fresh.StartWithWindows != _settings.StartWithWindows;
            _settings.CopyFrom(fresh);
            if (startupChanged)
            {
                PetSettings.ApplyStartupRegistry(_settings.StartWithWindows, Application.ExecutablePath);
            }
            _toggleVisibleItem.Checked = _settings.Enabled;
            _demoItem.Checked = _settings.IsDemoActive;
            if (_charMenu != null) SyncMenuChecksByTag(_charMenu, _settings.Character);
            if (_motionMenu != null) SyncMenuChecksByTag(_motionMenu, _settings.Motion);
            if (_sizeMenu != null) SyncMenuChecksByTag(_sizeMenu, _settings.PetSizePx.ToString());
            _overlay.ApplyMonitorBounds();
            UpdateTrayStatus();
        }

        private ContextMenuStrip BuildTrayMenu()
        {
            ContextMenuStrip menu = new ContextMenuStrip();

            _statusItem = new ToolStripMenuItem("Herdr Pets (Starting...)");
            _statusItem.Enabled = false;
            menu.Items.Add(_statusItem);
            menu.Items.Add(new ToolStripSeparator());

            _toggleVisibleItem = new ToolStripMenuItem("Show Pets");
            _toggleVisibleItem.CheckOnClick = true;
            _toggleVisibleItem.Checked = _settings.Enabled;
            _toggleVisibleItem.Click += delegate
            {
                _settings.Enabled = _toggleVisibleItem.Checked;
                _settings.Save();
            };
            menu.Items.Add(_toggleVisibleItem);

            _demoItem = new ToolStripMenuItem("Demo Mode (Preview Pets)");
            _demoItem.CheckOnClick = true;
            _demoItem.Checked = _settings.IsDemoActive;
            _demoItem.Click += delegate
            {
                _settings.RuntimeDemo = false;
                _settings.DemoMode = _demoItem.Checked;
                _settings.Save();
                UpdateTrayStatus();
            };
            menu.Items.Add(_demoItem);

            menu.Items.Add(new ToolStripSeparator());

            // Quick Character submenu (Auto, Random Generic, plus the 12 generic characters)
            ToolStripMenuItem charMenu = new ToolStripMenuItem("Character");
            _charMenu = charMenu;
            PetCharacter[] quickChars = new PetCharacter[SpriteBank.GenericCharacters.Length + 2];
            quickChars[0] = PetCharacter.Auto;
            quickChars[1] = PetCharacter.AllRandom;
            for (int i = 0; i < SpriteBank.GenericCharacters.Length; i++)
                quickChars[i + 2] = SpriteBank.GenericCharacters[i];

            for (int i = 0; i < quickChars.Length; i++)
            {
                PetCharacter ch = quickChars[i];
                string val = ch.ToString();
                ToolStripMenuItem item = new ToolStripMenuItem(SpriteBank.GetDisplayTitle(ch));
                item.Tag = val;
                item.Click += delegate
                {
                    _settings.Character = val;
                    _settings.PerAgentCharacter.Clear();
                    _settings.Save();
                    SyncMenuChecksByTag(charMenu, val);
                };
                charMenu.DropDownItems.Add(item);
                if (i == 1)
                    charMenu.DropDownItems.Add(new ToolStripSeparator());
            }
            SyncMenuChecksByTag(charMenu, _settings.Character);
            menu.Items.Add(charMenu);

            // Quick Motion submenu
            ToolStripMenuItem motionMenu = new ToolStripMenuItem("Motion");
            _motionMenu = motionMenu;
            string[][] motions = new string[][]
            {
                new string[] { "Taskbar Walk", "TaskbarWalk" },
                new string[] { "Free Roam", "FreeRoam" },
                new string[] { "Calm", "Calm" }
            };
            for (int i = 0; i < motions.Length; i++)
            {
                string label = motions[i][0];
                string val = motions[i][1];
                ToolStripMenuItem item = new ToolStripMenuItem(label);
                item.Tag = val;
                item.Click += delegate
                {
                    _settings.Motion = val;
                    _settings.Save();
                    SyncMenuChecksByTag(motionMenu, val);
                };
                motionMenu.DropDownItems.Add(item);
            }
            SyncMenuChecksByTag(motionMenu, _settings.Motion);
            menu.Items.Add(motionMenu);

            // Quick Size submenu
            ToolStripMenuItem sizeMenu = new ToolStripMenuItem("Size");
            _sizeMenu = sizeMenu;
            int[] sizes = new int[] { 38, 48, 56, 68, 80 };
            string[] sizeNames = new string[] { "Small (38px)", "Compact (48px)", "Medium (56px)", "Large (68px)", "XL (80px)" };
            for (int i = 0; i < sizes.Length; i++)
            {
                int sz = sizes[i];
                ToolStripMenuItem item = new ToolStripMenuItem(sizeNames[i]);
                item.Tag = sz.ToString();
                item.Click += delegate
                {
                    _settings.PetSizePx = sz;
                    _settings.Save();
                    SyncMenuChecksByTag(sizeMenu, sz.ToString());
                };
                sizeMenu.DropDownItems.Add(item);
            }
            SyncMenuChecksByTag(sizeMenu, _settings.PetSizePx.ToString());
            menu.Items.Add(sizeMenu);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem settingsItem = new ToolStripMenuItem("Settings...");
            settingsItem.Click += delegate { OpenSettings(); };
            menu.Items.Add(settingsItem);

            ToolStripMenuItem quitItem = new ToolStripMenuItem("Quit");
            quitItem.Click += delegate { QuitApp(); };
            menu.Items.Add(quitItem);

            return menu;
        }

        private static void SyncMenuChecks(ToolStripMenuItem parent, string value)
        {
            for (int i = 0; i < parent.DropDownItems.Count; i++)
            {
                ToolStripMenuItem it = parent.DropDownItems[i] as ToolStripMenuItem;
                if (it != null)
                    it.Checked = string.Equals(it.Text, value, StringComparison.OrdinalIgnoreCase);
            }
        }

        private static void SyncMenuChecksByTag(ToolStripMenuItem parent, string value)
        {
            for (int i = 0; i < parent.DropDownItems.Count; i++)
            {
                ToolStripMenuItem it = parent.DropDownItems[i] as ToolStripMenuItem;
                if (it != null && it.Tag != null)
                    it.Checked = string.Equals(it.Tag.ToString(), value, StringComparison.OrdinalIgnoreCase);
            }
        }

        private void UpdateTrayStatus()
        {
            if (_overlay.IsDisposed) return;
            try
            {
                if (_overlay.InvokeRequired)
                {
                    _overlay.BeginInvoke(new Action(UpdateTrayStatus));
                    return;
                }
                int count = _client.GetSnapshot(_settings.ShowIdleAgents, _settings.ShowAllTerminals).Count;
                string txt = _client.IsConnected
                    ? "Herdr Pets: " + count + " live agent" + (count == 1 ? "" : "s")
                    : "Herdr Pets: Waiting for hc.exe";
                if (_settings.IsDemoActive) txt += " (+Demo)";
                _statusItem.Text = txt;
                _trayIcon.Text = txt.Length <= 63 ? txt : txt.Substring(0, 63);
            }
            catch { }
        }

        private void OpenSettings()
        {
            if (_settingsForm != null && !_settingsForm.IsDisposed)
            {
                _settingsForm.BringToFront();
                _settingsForm.Activate();
                return;
            }
            _settingsForm = new SettingsForm(_settings, _client, delegate
            {
                _toggleVisibleItem.Checked = _settings.Enabled;
                _demoItem.Checked = _settings.IsDemoActive;
                _overlay.ApplyMonitorBounds();
                UpdateTrayStatus();
            });
            _settingsForm.Show();
        }

        private void QuitApp()
        {
            if (_settingsWatcher != null) { _settingsWatcher.Dispose(); _settingsWatcher = null; }
            if (_reloadDebounce != null) { _reloadDebounce.Dispose(); _reloadDebounce = null; }
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _client.Dispose();
            _overlay.Close();
            _overlay.Dispose();
            ExitThread();
        }
    }

    internal static class Program
    {
        private const string MutexName = "Local\\HerdrPetsWindowsSingleInstance";

        [STAThread]
        private static int Main(string[] args)
        {
            bool forceDemo = false;
            bool stopExisting = false;
            bool selfTest = false;
            string exportIconsDir = null;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--demo") forceDemo = true;
                else if (a == "--stop") stopExisting = true;
                else if (a == "--self-test") selfTest = true;
                else if (a == "--export-icons" && i + 1 < args.Length) { exportIconsDir = args[++i]; }
            }

            if (!string.IsNullOrEmpty(exportIconsDir))
            {
                return ExportIcons(exportIconsDir);
            }

            if (selfTest)
            {
                return RunSelfTest();
            }

            if (stopExisting)
            {
                StopOtherInstances();
                return 0;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    // If user launched with --demo while already running, restart with demo enabled
                    if (forceDemo)
                    {
                        StopOtherInstances();
                        Thread.Sleep(250);
                    }
                    else
                    {
                        return 0;
                    }
                }

                try { NativeMethods.SetProcessDPIAware(); } catch { }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new PetsTrayApplicationContext(forceDemo));
                return 0;
            }
        }

        private static void StopOtherInstances()
        {
            int myPid = Process.GetCurrentProcess().Id;
            Process[] procs = Process.GetProcessesByName(Process.GetCurrentProcess().ProcessName);
            for (int i = 0; i < procs.Length; i++)
            {
                try
                {
                    if (procs[i].Id != myPid)
                        procs[i].Kill();
                }
                catch { }
            }
        }

        private static int ExportIcons(string outDir)
        {
            Directory.CreateDirectory(outDir);
            for (int i = 0; i < SpriteBank.ConcreteCharacters.Length; i++)
            {
                PetCharacter ch = SpriteBank.ConcreteCharacters[i];
                string key = SpriteBank.GetAssetKey(ch);
                using (Bitmap bmp = SpriteBank.GetPreviewBitmap(ch, 64))
                {
                    bmp.Save(Path.Combine(outDir, key + ".png"), ImageFormat.Png);
                }
            }
            string traySrc = Path.Combine(SpriteBank.AssetsRoot, "menubar-icon.png");
            string trayDst = Path.Combine(outDir, "tray.png");
            if (File.Exists(traySrc))
                File.Copy(traySrc, trayDst, true);
            return 0;
        }

        private static int RunSelfTest()
        {
            // 1. Validate all 16 official characters load & slice properly for all 4 poses
            PetPose[] poses = new PetPose[] { PetPose.Working, PetPose.Blocked, PetPose.Celebrate, PetPose.Resting };
            for (int c = 0; c < SpriteBank.ConcreteCharacters.Length; c++)
            {
                PetCharacter ch = SpriteBank.ConcreteCharacters[c];
                for (int p = 0; p < poses.Length; p++)
                {
                    SpriteFrame[] frames = SpriteBank.GetFrames(ch, poses[p], false, 56);
                    if (frames.Length == 0 || frames[0].Image == null)
                        throw new Exception("Missing frames for " + ch + " " + poses[p]);
                }
            }

            // Verify dedicated agent mappings: claude-code -> Claude, codex -> Codex, pi -> Pi, antigravity -> Agy
            PetSettings s = new PetSettings();
            if (SpriteBank.PickForAgent("t1", "claude-code", "", "", s) != PetCharacter.Claude)
                throw new Exception("claude mapping failed");
            if (SpriteBank.PickForAgent("t2", "codex", "", "", s) != PetCharacter.Codex)
                throw new Exception("codex mapping failed");
            if (SpriteBank.PickForAgent("t3", "pi", "", "", s) != PetCharacter.Pi)
                throw new Exception("pi mapping failed");
            if (SpriteBank.PickForAgent("t4", "antigravity", "", "", s) != PetCharacter.Agy)
                throw new Exception("antigravity mapping failed");

            // Exclusive guard: Claude cannot be overridden to Codex/Pi/Agy, only Claude or generic
            s.PerAgentCharacter["t1"] = "Codex";
            if (SpriteBank.PickForAgent("t1", "claude-code", "", "", s) != PetCharacter.Claude)
                throw new Exception("exclusive character guard failed");
            s.PerAgentCharacter["t1"] = "Mochi";
            if (SpriteBank.PickForAgent("t1", "claude-code", "", "", s) != PetCharacter.Mochi)
                throw new Exception("generic override for claude failed");

            // 2. Validate HerdrClient JSON parsing for snapshot + status transitions
            HerdrClient client = new HerdrClient();
            client.ProcessJsonLine("{\"seq\":1,\"terminals\":[{\"address\":\"t7\",\"state\":\"live\",\"reported\":true,\"status\":{\"state\":\"working\",\"app\":\"claude-code\",\"msg\":\"editing\"},\"title\":\"Claude\"}]}");
            List<AgentRecord> snap1 = client.GetSnapshot(true, false);
            if (snap1.Count != 1 || snap1[0].Status != "working")
                throw new Exception("Snapshot parse failed");

            client.ProcessJsonLine("{\"jsonrpc\":\"2.0\",\"method\":\"event\",\"params\":{\"seq\":2,\"type\":\"status\",\"terminal\":\"t7\",\"data\":{\"status\":{\"state\":\"blocked\",\"app\":\"claude-code\",\"msg\":\"Approve?\"},\"reported\":true}}}");
            List<AgentRecord> snap2 = client.GetSnapshot(true, false);
            if (snap2.Count != 1 || snap2[0].Status != "blocked")
                throw new Exception("Blocked event parse failed");

            client.ProcessJsonLine("{\"jsonrpc\":\"2.0\",\"method\":\"event\",\"params\":{\"seq\":3,\"type\":\"status\",\"terminal\":\"t7\",\"data\":{\"status\":{\"state\":\"working\",\"app\":\"claude-code\"},\"reported\":true}}}");
            client.ProcessJsonLine("{\"jsonrpc\":\"2.0\",\"method\":\"event\",\"params\":{\"seq\":4,\"type\":\"status\",\"terminal\":\"t7\",\"data\":{\"status\":{\"state\":\"idle\",\"app\":\"claude-code\"},\"reported\":true}}}");
            List<AgentRecord> snap3 = client.GetSnapshot(true, false);
            if (snap3.Count != 1 || snap3[0].Status != "done")
                throw new Exception("Done transition celebration failed");

            // 3. Validate simulation step & per-pet rendering
            PetSettings settings = new PetSettings();
            settings.DemoMode = true;
            PetSimulation sim = new PetSimulation();
            Rectangle area = new Rectangle(0, 0, 1280, 720);
            sim.SyncAgents(snap3, settings, area);
            for (int f = 0; f < 10; f++)
                sim.Step(0.033f, settings, area, new Point(640, 360));

            Size mini = PetSimulation.GetMiniCanvasSize(settings.PetSizePx);
            using (Bitmap canvas = new Bitmap(mini.Width, mini.Height, PixelFormat.Format32bppPArgb))
            using (Graphics g = Graphics.FromImage(canvas))
            {
                List<PetEntity> pets = sim.GetPets();
                // Test umbrella parachute descent & landing rendering
                if (pets.Count > 0)
                {
                    pets[0].Y = 140f;
                    pets[0].IsFalling = true;
                    pets[0].FallTime = 0f;
                    for (int f = 0; f < 10; f++)
                        sim.Step(0.033f, settings, area, new Point(640, 360));
                    if (!pets[0].IsParachuting)
                        throw new Exception("Umbrella parachute did not open during high drop");
                }

                for (int i = 0; i < pets.Count; i++)
                {
                    int ox, oy;
                    g.Clear(Color.Transparent);
                    sim.RenderSinglePet(g, pets[i], settings, mini.Width, mini.Height, out ox, out oy);
                }
            }

            return 0;
        }
    }
}
