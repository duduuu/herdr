using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace HerdrPets
{
    public enum PetCharacter
    {
        Auto = 0,
        AllRandom = 1,
        // Dedicated agent characters
        Claude = 2,
        Codex = 3,
        Pi = 4,
        Agy = 5,
        // 5 original generic characters
        Mochi = 6,
        Duck = 7,
        Jelly = 8,
        Bot = 9,
        Puppy = 10
    }

    public enum MotionMode
    {
        TaskbarWalk = 0,
        FreeRoam = 1,
        Calm = 2
    }

    public enum LabelMode
    {
        OnHover = 0,
        Always = 1,
        Never = 2
    }

    public class PetSettings
    {
        // Pet reference height in px: 36 (Small), 48 (Medium), 60 (Large), 72 (XL)
        public int PetSizePx { get; set; }
        public string Character { get; set; }
        public string Motion { get; set; }
        public string Monitor { get; set; }
        public string Labels { get; set; }
        public bool ChaseCursorWhenBlocked { get; set; }
        public bool ShowIdleAgents { get; set; }
        public bool ShowAllTerminals { get; set; }
        public bool ClickToFocus { get; set; }
        public bool DemoMode { get; set; }
        [System.Web.Script.Serialization.ScriptIgnore]
        public bool RuntimeDemo { get; set; }

        [System.Web.Script.Serialization.ScriptIgnore]
        public bool IsDemoActive
        {
            get { return DemoMode || RuntimeDemo; }
        }
        public bool Enabled { get; set; }
        public bool StartWithWindows { get; set; }
        public Dictionary<string, string> PerAgentCharacter { get; set; }

        public PetSettings()
        {
            PetSizePx = 56;
            Character = "Auto";
            Motion = "TaskbarWalk";
            Monitor = "Primary";
            Labels = "OnHover";
            ChaseCursorWhenBlocked = true;
            ShowIdleAgents = true;
            ShowAllTerminals = false;
            ClickToFocus = true;
            DemoMode = false;
            Enabled = true;
            StartWithWindows = false;
            PerAgentCharacter = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        public PetCharacter GetCharacterEnum()
        {
            PetCharacter val;
            if (Enum.TryParse<PetCharacter>(Character ?? "Auto", true, out val))
                return val;
            return PetCharacter.Auto;
        }

        public MotionMode GetMotionEnum()
        {
            MotionMode val;
            if (Enum.TryParse<MotionMode>(Motion ?? "TaskbarWalk", true, out val))
                return val;
            return MotionMode.TaskbarWalk;
        }

        public LabelMode GetLabelEnum()
        {
            LabelMode val;
            if (Enum.TryParse<LabelMode>(Labels ?? "OnHover", true, out val))
                return val;
            return LabelMode.OnHover;
        }

        public static string SettingsDir
        {
            get
            {
                string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                string herdrAppDir = Path.Combine(userProfile, ".config", "herdr-app");
                if (Directory.Exists(herdrAppDir))
                {
                    return Path.Combine(herdrAppDir, "mods", "herdr-pets");
                }
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "herdr-pets");
            }
        }

        public static string LegacySettingsPath
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "herdr-pets",
                    "settings.json");
            }
        }

        public static string SettingsPath
        {
            get { return Path.Combine(SettingsDir, "settings.json"); }
        }

        public static DateTime LastSelfSaveUtc = DateTime.MinValue;

        public static PetSettings Load()
        {
            string[] candidates = new string[] { SettingsPath, LegacySettingsPath };
            for (int i = 0; i < candidates.Length; i++)
            {
                try
                {
                    if (File.Exists(candidates[i]))
                    {
                        string json = File.ReadAllText(candidates[i]);
                        JavaScriptSerializer ser = new JavaScriptSerializer();
                        PetSettings loaded = ser.Deserialize<PetSettings>(json);
                        if (loaded != null)
                        {
                            if (loaded.PetSizePx < 28 || loaded.PetSizePx > 96) loaded.PetSizePx = 56;
                            if (loaded.PerAgentCharacter == null)
                                loaded.PerAgentCharacter = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                            return loaded;
                        }
                    }
                }
                catch
                {
                }
            }
            return new PetSettings();
        }

        public void CopyFrom(PetSettings other)
        {
            if (other == null) return;
            PetSizePx = other.PetSizePx;
            Character = other.Character;
            Motion = other.Motion;
            Monitor = other.Monitor;
            Labels = other.Labels;
            ChaseCursorWhenBlocked = other.ChaseCursorWhenBlocked;
            ShowIdleAgents = other.ShowIdleAgents;
            ShowAllTerminals = other.ShowAllTerminals;
            ClickToFocus = other.ClickToFocus;
            DemoMode = other.DemoMode;
            Enabled = other.Enabled;
            StartWithWindows = other.StartWithWindows;
            PerAgentCharacter = other.PerAgentCharacter != null
                ? new Dictionary<string, string>(other.PerAgentCharacter, StringComparer.OrdinalIgnoreCase)
                : new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        public void Save()
        {
            try
            {
                Directory.CreateDirectory(SettingsDir);
                JavaScriptSerializer ser = new JavaScriptSerializer();
                string json = ser.Serialize(this);
                LastSelfSaveUtc = DateTime.UtcNow;
                string tmp = SettingsPath + ".tmp";
                File.WriteAllText(tmp, json);
                if (File.Exists(SettingsPath))
                    File.Replace(tmp, SettingsPath, null);
                else
                    File.Move(tmp, SettingsPath);
            }
            catch
            {
                try
                {
                    JavaScriptSerializer ser = new JavaScriptSerializer();
                    LastSelfSaveUtc = DateTime.UtcNow;
                    File.WriteAllText(SettingsPath, ser.Serialize(this));
                }
                catch { }
            }
        }

        public static void ApplyStartupRegistry(bool enable, string exePath)
        {
            const string runKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
            const string appName = "HerdrPets";
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(runKey, true))
                {
                    if (key == null) return;
                    if (enable)
                    {
                        key.SetValue(appName, "\"" + exePath + "\"");
                    }
                    else
                    {
                        if (key.GetValue(appName) != null)
                            key.DeleteValue(appName, false);
                    }
                }
            }
            catch
            {
            }
        }
    }
}
