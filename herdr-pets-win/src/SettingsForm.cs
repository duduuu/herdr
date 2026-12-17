using System;
using System.Drawing;
using System.Windows.Forms;

namespace HerdrPets
{
    public class SettingsForm : Form
    {
        private readonly PetSettings _settings;
        private readonly Action _onChanged;
        private readonly HerdrClient _client;

        private ComboBox _sizeBox;
        private ComboBox _charBox;
        private ComboBox _motionBox;
        private ComboBox _monitorBox;
        private ComboBox _labelBox;
        private CheckBox _chaseCheck;
        private CheckBox _idleCheck;
        private CheckBox _allTermCheck;
        private CheckBox _clickFocusCheck;
        private CheckBox _demoCheck;
        private CheckBox _startupCheck;
        private Label _statusLabel;
        private PictureBox _previewBox;

        private static readonly int[] SizeValues = new int[] { 38, 48, 56, 68, 80 };
        private static readonly string[] SizeLabels = new string[] { "Small (38px)", "Compact (48px)", "Medium (56px)", "Large (68px)", "Extra Large (80px)" };
        private static readonly PetCharacter[] CharOrder;

        static SettingsForm()
        {
            CharOrder = new PetCharacter[SpriteBank.GenericCharacters.Length + 2];
            CharOrder[0] = PetCharacter.Auto;
            CharOrder[1] = PetCharacter.AllRandom;
            for (int i = 0; i < SpriteBank.GenericCharacters.Length; i++)
                CharOrder[i + 2] = SpriteBank.GenericCharacters[i];
        }

        private static readonly Color BgDark = Color.FromArgb(24, 26, 34);
        private static readonly Color CardDark = Color.FromArgb(34, 38, 50);
        private static readonly Color TextLight = Color.FromArgb(238, 242, 250);
        private static readonly Color TextMuted = Color.FromArgb(164, 174, 196);
        private static readonly Color Accent = Color.FromArgb(92, 186, 255);

        public SettingsForm(PetSettings settings, HerdrClient client, Action onChanged)
        {
            _settings = settings;
            _client = client;
            _onChanged = onChanged;

            Text = "Herdr Pets for Windows - Settings";
            Size = new Size(455, 570);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgDark;
            ForeColor = TextLight;
            Font = new Font("Segoe UI", 9.5f);
            Icon = SpriteBank.CreateTrayIcon();

            BuildUi();
            LoadFromSettings();
        }

        private void BuildUi()
        {
            Panel header = new Panel
            {
                Dock = DockStyle.Top,
                Height = 72,
                BackColor = CardDark,
                Padding = new Padding(16, 10, 16, 10)
            };

            _previewBox = new PictureBox
            {
                Size = new Size(52, 52),
                Location = new Point(16, 10),
                SizeMode = PictureBoxSizeMode.CenterImage,
                BackColor = Color.Transparent
            };

            Label title = new Label
            {
                Text = "Herdr Pets (Windows)",
                Font = new Font("Segoe UI", 12f, FontStyle.Bold),
                ForeColor = TextLight,
                AutoSize = true,
                Location = new Point(78, 12)
            };

            _statusLabel = new Label
            {
                Text = "Connecting to herdr-core...",
                Font = new Font("Segoe UI", 8.5f),
                ForeColor = TextMuted,
                AutoSize = true,
                Location = new Point(79, 40)
            };

            header.Controls.Add(_previewBox);
            header.Controls.Add(title);
            header.Controls.Add(_statusLabel);
            Controls.Add(header);

            Panel body = new Panel
            {
                Dock = DockStyle.Fill,
                Padding = new Padding(18, 14, 18, 14),
                AutoScroll = true
            };
            Controls.Add(body);
            body.BringToFront();

            int y = 14;
            _sizeBox = AddComboRow(body, "Pet Size", SizeLabels, ref y);

            string[] charLabels = new string[CharOrder.Length];
            for (int i = 0; i < CharOrder.Length; i++)
                charLabels[i] = SpriteBank.GetDisplayTitle(CharOrder[i]);
            _charBox = AddComboRow(body, "Character", charLabels, ref y);

            _motionBox = AddComboRow(body, "Motion Style", new string[] { "Taskbar Walk", "Free Roam", "Calm" }, ref y);

            Screen[] screens = Screen.AllScreens;
            string[] monItems = new string[screens.Length + 2];
            monItems[0] = "Primary";
            monItems[1] = "All";
            for (int i = 0; i < screens.Length; i++)
                monItems[i + 2] = "Display " + (i + 1);
            _monitorBox = AddComboRow(body, "Monitor", monItems, ref y);

            _labelBox = AddComboRow(body, "Name Labels", new string[] { "On Hover", "Always", "Never" }, ref y);

            y += 6;
            _chaseCheck = AddCheckRow(body, "Chase mouse cursor with '!' when blocked", ref y);
            _clickFocusCheck = AddCheckRow(body, "Click pet to focus agent in Herdr App", ref y);
            _idleCheck = AddCheckRow(body, "Show idle / resting agents (z)", ref y);
            _allTermCheck = AddCheckRow(body, "Also spawn pets for non-agent terminals", ref y);
            _demoCheck = AddCheckRow(body, "Demo Mode (Claude, Codex, Pi, Antigravity)", ref y);
            _startupCheck = AddCheckRow(body, "Launch automatically when Windows starts", ref y);

            Panel footer = new Panel
            {
                Dock = DockStyle.Bottom,
                Height = 52,
                BackColor = CardDark
            };

            Button closeBtn = new Button
            {
                Text = "Done",
                Width = 96,
                Height = 32,
                Location = new Point(328, 10),
                FlatStyle = FlatStyle.Flat,
                BackColor = Accent,
                ForeColor = Color.FromArgb(20, 22, 28),
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            closeBtn.FlatAppearance.BorderSize = 0;
            closeBtn.Click += delegate { Close(); };

            footer.Controls.Add(closeBtn);
            Controls.Add(footer);

            _sizeBox.SelectedIndexChanged += delegate { SaveAndNotify(); };
            _charBox.SelectedIndexChanged += delegate { SaveAndNotify(); UpdatePreview(); };
            _motionBox.SelectedIndexChanged += delegate { SaveAndNotify(); };
            _monitorBox.SelectedIndexChanged += delegate { SaveAndNotify(); };
            _labelBox.SelectedIndexChanged += delegate { SaveAndNotify(); };
            _chaseCheck.CheckedChanged += delegate { SaveAndNotify(); };
            _clickFocusCheck.CheckedChanged += delegate { SaveAndNotify(); };
            _idleCheck.CheckedChanged += delegate { SaveAndNotify(); };
            _allTermCheck.CheckedChanged += delegate { SaveAndNotify(); };
            _demoCheck.CheckedChanged += delegate
            {
                if (_loading) return;
                _settings.RuntimeDemo = false;
                _settings.DemoMode = _demoCheck.Checked;
                SaveAndNotify();
            };
            _startupCheck.CheckedChanged += delegate { SaveAndNotify(); };
        }

        private ComboBox AddComboRow(Panel parent, string labelText, string[] items, ref int y)
        {
            Label lbl = new Label
            {
                Text = labelText,
                Location = new Point(18, y + 4),
                Width = 118,
                ForeColor = TextLight
            };
            ComboBox box = new ComboBox
            {
                Location = new Point(142, y),
                Width = 276,
                DropDownStyle = ComboBoxStyle.DropDownList,
                BackColor = CardDark,
                ForeColor = TextLight,
                FlatStyle = FlatStyle.Flat
            };
            box.Items.AddRange(items);
            parent.Controls.Add(lbl);
            parent.Controls.Add(box);
            y += 38;
            return box;
        }

        private CheckBox AddCheckRow(Panel parent, string text, ref int y)
        {
            CheckBox cb = new CheckBox
            {
                Text = text,
                Location = new Point(18, y),
                Width = 400,
                AutoSize = false,
                Height = 26,
                ForeColor = TextLight
            };
            parent.Controls.Add(cb);
            y += 28;
            return cb;
        }

        private bool _loading;

        private void LoadFromSettings()
        {
            _loading = true;
            try
            {
                int bestSizeIdx = 2;
                int bestDiff = int.MaxValue;
                for (int i = 0; i < SizeValues.Length; i++)
                {
                    int diff = Math.Abs(SizeValues[i] - _settings.PetSizePx);
                    if (diff < bestDiff) { bestDiff = diff; bestSizeIdx = i; }
                }
                _sizeBox.SelectedIndex = bestSizeIdx;

                PetCharacter curChar = _settings.GetCharacterEnum();
                _charBox.SelectedIndex = 0;
                for (int i = 0; i < CharOrder.Length; i++)
                {
                    if (CharOrder[i] == curChar) { _charBox.SelectedIndex = i; break; }
                }

                switch (_settings.GetMotionEnum())
                {
                    case MotionMode.FreeRoam: _motionBox.SelectedIndex = 1; break;
                    case MotionMode.Calm: _motionBox.SelectedIndex = 2; break;
                    default: _motionBox.SelectedIndex = 0; break;
                }

                int monIdx = 0;
                for (int i = 0; i < _monitorBox.Items.Count; i++)
                {
                    if (string.Equals(_monitorBox.Items[i].ToString(), _settings.Monitor, StringComparison.OrdinalIgnoreCase))
                    {
                        monIdx = i;
                        break;
                    }
                }
                _monitorBox.SelectedIndex = monIdx;

                switch (_settings.GetLabelEnum())
                {
                    case LabelMode.Always: _labelBox.SelectedIndex = 1; break;
                    case LabelMode.Never: _labelBox.SelectedIndex = 2; break;
                    default: _labelBox.SelectedIndex = 0; break;
                }

                _chaseCheck.Checked = _settings.ChaseCursorWhenBlocked;
                _clickFocusCheck.Checked = _settings.ClickToFocus;
                _idleCheck.Checked = _settings.ShowIdleAgents;
                _allTermCheck.Checked = _settings.ShowAllTerminals;
                _demoCheck.Checked = _settings.IsDemoActive;
                _startupCheck.Checked = _settings.StartWithWindows;

                RefreshConnectionLabel();
                UpdatePreview();
            }
            finally
            {
                _loading = false;
            }
        }

        private void RefreshConnectionLabel()
        {
            if (_client.IsConnected)
            {
                int count = _client.GetSnapshot(_settings.ShowIdleAgents, _settings.ShowAllTerminals).Count;
                _statusLabel.Text = "Connected to herdr-core (" + count + " live agent" + (count == 1 ? "" : "s") + ")";
                _statusLabel.ForeColor = Color.FromArgb(110, 226, 162);
            }
            else
            {
                _statusLabel.Text = string.IsNullOrEmpty(_client.LastError)
                    ? "Waiting for herdr-core (hc.exe)..."
                    : "herdr-core offline (Demo Mode works anytime)";
                _statusLabel.ForeColor = Color.FromArgb(248, 182, 82);
            }
        }

        private void UpdatePreview()
        {
            PetCharacter c = _settings.GetCharacterEnum();
            if (c == PetCharacter.Auto || c == PetCharacter.AllRandom) c = PetCharacter.Claude;
            Image old = _previewBox.Image;
            _previewBox.Image = SpriteBank.GetPreviewBitmap(c, 48);
            if (old != null) old.Dispose();
        }

        private void SaveAndNotify()
        {
            if (_loading) return;
            _settings.PetSizePx = SizeValues[Math.Max(0, Math.Min(SizeValues.Length - 1, _sizeBox.SelectedIndex))];
            _settings.Character = CharOrder[Math.Max(0, Math.Min(CharOrder.Length - 1, _charBox.SelectedIndex))].ToString();

            switch (_motionBox.SelectedIndex)
            {
                case 1: _settings.Motion = "FreeRoam"; break;
                case 2: _settings.Motion = "Calm"; break;
                default: _settings.Motion = "TaskbarWalk"; break;
            }

            _settings.Monitor = _monitorBox.SelectedItem != null ? _monitorBox.SelectedItem.ToString() : "Primary";

            switch (_labelBox.SelectedIndex)
            {
                case 1: _settings.Labels = "Always"; break;
                case 2: _settings.Labels = "Never"; break;
                default: _settings.Labels = "OnHover"; break;
            }

            _settings.ChaseCursorWhenBlocked = _chaseCheck.Checked;
            _settings.ClickToFocus = _clickFocusCheck.Checked;
            _settings.ShowIdleAgents = _idleCheck.Checked;
            _settings.ShowAllTerminals = _allTermCheck.Checked;

            if (_settings.StartWithWindows != _startupCheck.Checked)
            {
                _settings.StartWithWindows = _startupCheck.Checked;
                PetSettings.ApplyStartupRegistry(_settings.StartWithWindows, Application.ExecutablePath);
            }

            _settings.Save();
            RefreshConnectionLabel();
            if (_onChanged != null) _onChanged();
        }
    }
}
