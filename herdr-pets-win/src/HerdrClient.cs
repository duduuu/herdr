using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace HerdrPets
{
    public class AgentRecord
    {
        public string Address;
        public string Name;
        public string App;
        public string Title;
        public string Status;      // "working", "blocked", "done", "idle", "error", or ""
        public string StatusMsg;
        public string Foreground;
        public int Turn;
        public int SeenTurn;
        public bool Reported;
        public bool IsLive;
        public DateTime LastChangedUtc;
        public DateTime DoneCelebrateUntilUtc;

        public string DisplayName
        {
            get
            {
                if (!string.IsNullOrEmpty(Name)) return Name;
                string kind = SpriteBank.NormalizeAgentKind(App, Foreground, Title);
                if (kind == "claude") return "Claude (" + Address + ")";
                if (kind == "codex") return "Codex (" + Address + ")";
                if (kind == "pi") return "Pi (" + Address + ")";
                if (kind == "agy") return "Antigravity (" + Address + ")";
                if (!string.IsNullOrEmpty(App)) return App + " (" + Address + ")";
                if (!string.IsNullOrEmpty(Foreground)) return Foreground + " (" + Address + ")";
                return Address;
            }
        }
    }

    public class HerdrClient : IDisposable
    {
        private readonly object _lock = new object();
        private readonly Dictionary<string, AgentRecord> _terminals = new Dictionary<string, AgentRecord>(StringComparer.OrdinalIgnoreCase);
        private Thread _thread;
        private volatile bool _running;
        private Process _hcProcess;

        public bool IsConnected { get; private set; }
        public string LastError { get; private set; }
        public event Action AgentsChanged;

        public void Start()
        {
            if (_running) return;
            _running = true;
            _thread = new Thread(RunLoop);
            _thread.IsBackground = true;
            _thread.Name = "HerdrEventsReader";
            _thread.Start();
        }

        public void Stop()
        {
            _running = false;
            KillHcProcess();
        }

        public void Dispose()
        {
            Stop();
        }

        public List<AgentRecord> GetSnapshot(bool includeIdle, bool includeAllTerminals)
        {
            lock (_lock)
            {
                List<AgentRecord> result = new List<AgentRecord>();
                foreach (AgentRecord rec in _terminals.Values)
                {
                    if (!rec.IsLive) continue;
                    bool isAgent = !string.IsNullOrEmpty(rec.Status) || DateTime.UtcNow < rec.DoneCelebrateUntilUtc;
                    if (!includeAllTerminals && !isAgent) continue;
                    string eff = EffectiveStatus(rec);
                    if (!includeIdle && eff == "idle" && !includeAllTerminals) continue;

                    AgentRecord copy = new AgentRecord
                    {
                        Address = rec.Address,
                        Name = rec.Name,
                        App = rec.App,
                        Title = rec.Title,
                        Status = eff,
                        StatusMsg = rec.StatusMsg,
                        Foreground = rec.Foreground,
                        Turn = rec.Turn,
                        SeenTurn = rec.SeenTurn,
                        Reported = rec.Reported,
                        IsLive = rec.IsLive,
                        LastChangedUtc = rec.LastChangedUtc,
                        DoneCelebrateUntilUtc = rec.DoneCelebrateUntilUtc
                    };
                    result.Add(copy);
                }
                result.Sort(delegate(AgentRecord a, AgentRecord b)
                {
                    return string.Compare(a.Address, b.Address, StringComparison.OrdinalIgnoreCase);
                });
                return result;
            }
        }

        private static string EffectiveStatus(AgentRecord rec)
        {
            string s = (rec.Status ?? "").ToLowerInvariant();
            if (s == "blocked" || s == "error" || s == "working")
                return s;
            if (s == "done")
            {
                if (rec.SeenTurn >= 0 && rec.SeenTurn >= rec.Turn)
                    return "idle";
                return "done";
            }
            if (DateTime.UtcNow < rec.DoneCelebrateUntilUtc)
                return "done";
            return "idle";
        }

        private void KillHcProcess()
        {
            Process p = _hcProcess;
            _hcProcess = null;
            if (p != null)
            {
                try { if (!p.HasExited) p.Kill(); } catch { }
                try { p.Dispose(); } catch { }
            }
        }

        public static string FindExecutable(string name, string localAppSubPath)
        {
            string local = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                localAppSubPath);
            if (File.Exists(local)) return local;

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] parts = pathEnv.Split(';');
            for (int i = 0; i < parts.Length; i++)
            {
                string dir = parts[i].Trim();
                if (dir.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(dir, name);
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }
            return name;
        }

        public static void FocusAgentInHerdr(string address)
        {
            if (string.IsNullOrEmpty(address)) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string appExe = FindExecutable("herdr-app.exe", @"Programs\herdr-app\herdr-app.exe");
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = appExe,
                        Arguments = "do agent.focus --terminal " + address,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };
                    using (Process p = Process.Start(psi))
                    {
                        if (p != null) p.WaitForExit(3000);
                    }
                }
                catch { }

                try { BringHerdrWindowToFront(); } catch { }
            });
        }

        private static void BringHerdrWindowToFront()
        {
            Process[] procs = Process.GetProcessesByName("herdr-app");
            for (int i = 0; i < procs.Length; i++)
            {
                IntPtr hWnd = procs[i].MainWindowHandle;
                if (hWnd != IntPtr.Zero)
                {
                    if (NativeMethods.IsIconic(hWnd))
                        NativeMethods.ShowWindow(hWnd, NativeMethods.SW_RESTORE);
                    NativeMethods.SetForegroundWindow(hWnd);
                    break;
                }
            }
        }

        private void RunLoop()
        {
            int backoffMs = 1500;
            while (_running)
            {
                try
                {
                    string hcExe = FindExecutable("hc.exe", @"Programs\herdr-core\hc.exe");
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = hcExe,
                        Arguments = "events --json",
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        StandardOutputEncoding = Encoding.UTF8
                    };

                    Process proc = Process.Start(psi);
                    _hcProcess = proc;
                    if (proc == null)
                    {
                        LastError = "Could not start hc.exe";
                        IsConnected = false;
                        Thread.Sleep(backoffMs);
                        continue;
                    }

                    bool firstLine = true;
                    string line;
                    while (_running && (line = proc.StandardOutput.ReadLine()) != null)
                    {
                        line = line.Trim();
                        if (line.Length == 0) continue;
                        if (firstLine)
                        {
                            firstLine = false;
                            IsConnected = true;
                            LastError = null;
                            backoffMs = 1500;
                        }
                        ProcessJsonLine(line);
                    }

                    IsConnected = false;
                    string err = "";
                    try { err = proc.StandardError.ReadToEnd(); } catch { }
                    if (!string.IsNullOrEmpty(err))
                        LastError = err.Trim();
                }
                catch (Exception ex)
                {
                    IsConnected = false;
                    LastError = ex.Message;
                }
                finally
                {
                    KillHcProcess();
                }

                if (_running)
                {
                    Thread.Sleep(backoffMs);
                    if (backoffMs < 8000) backoffMs = Math.Min(8000, backoffMs + 1500);
                }
            }
        }

        public void ProcessJsonLine(string line)
        {
            Dictionary<string, object> obj;
            try
            {
                JavaScriptSerializer ser = new JavaScriptSerializer();
                ser.MaxJsonLength = 16 * 1024 * 1024;
                obj = ser.DeserializeObject(line) as Dictionary<string, object>;
            }
            catch
            {
                return;
            }
            if (obj == null) return;

            bool changed = false;

            if (obj.ContainsKey("terminals") && !obj.ContainsKey("method"))
            {
                ApplySnapshot(obj["terminals"] as object[]);
                changed = true;
            }
            else
            {
                string method = GetStr(obj, "method");
                Dictionary<string, object> p = obj.ContainsKey("params")
                    ? obj["params"] as Dictionary<string, object>
                    : null;

                if (method == "missed" && p != null)
                {
                    ApplySnapshot(p.ContainsKey("terminals") ? p["terminals"] as object[] : null);
                    changed = true;
                }
                else if (method == "event" && p != null)
                {
                    changed = ApplyEvent(p);
                }
            }

            if (changed)
            {
                Action handler = AgentsChanged;
                if (handler != null) handler();
            }
        }

        private void ApplySnapshot(object[] terminals)
        {
            lock (_lock)
            {
                _terminals.Clear();
                if (terminals == null) return;
                for (int i = 0; i < terminals.Length; i++)
                {
                    Dictionary<string, object> t = terminals[i] as Dictionary<string, object>;
                    if (t == null) continue;
                    AgentRecord rec = ParseTerminal(t);
                    if (rec != null && !string.IsNullOrEmpty(rec.Address))
                        _terminals[rec.Address] = rec;
                }
            }
        }

        private bool ApplyEvent(Dictionary<string, object> p)
        {
            string type = GetStr(p, "type");
            string addr = GetStr(p, "terminal");
            Dictionary<string, object> data = p.ContainsKey("data")
                ? p["data"] as Dictionary<string, object>
                : null;

            if (string.IsNullOrEmpty(type) || string.IsNullOrEmpty(addr))
                return false;

            lock (_lock)
            {
                if (type == "created" || type == "restarted")
                {
                    if (data == null) return false;
                    AgentRecord rec = ParseTerminal(data);
                    if (rec != null)
                    {
                        if (string.IsNullOrEmpty(rec.Address)) rec.Address = addr;
                        _terminals[rec.Address] = rec;
                        return true;
                    }
                    return false;
                }

                if (type == "removed")
                    return _terminals.Remove(addr);

                AgentRecord existing;
                if (!_terminals.TryGetValue(addr, out existing))
                {
                    if (type == "labels" && data != null && data.ContainsKey("record"))
                    {
                        AgentRecord rec = ParseTerminal(data["record"] as Dictionary<string, object>);
                        if (rec != null)
                        {
                            _terminals[addr] = rec;
                            return true;
                        }
                    }
                    return false;
                }

                if (type == "finished")
                {
                    existing.IsLive = false;
                    existing.Status = "";
                    return true;
                }

                if (type == "turn" && data != null)
                {
                    existing.Turn = GetInt(data, "turn", existing.Turn);
                    return true;
                }

                if (type == "labels" && data != null)
                {
                    Dictionary<string, object> labels = data.ContainsKey("labels")
                        ? data["labels"] as Dictionary<string, object>
                        : null;
                    existing.SeenTurn = ParseSeenLabel(labels);
                    return true;
                }

                if (type == "status" && data != null)
                {
                    string prevStatus = (existing.Status ?? "").ToLowerInvariant();
                    if (data.ContainsKey("reported") && data["reported"] is bool)
                        existing.Reported = (bool)data["reported"];

                    Dictionary<string, object> st = data.ContainsKey("status")
                        ? data["status"] as Dictionary<string, object>
                        : null;

                    if (st != null)
                    {
                        existing.Status = GetStr(st, "state") ?? "";
                        string app = GetStr(st, "app");
                        if (!string.IsNullOrEmpty(app)) existing.App = app;
                        existing.StatusMsg = GetStr(st, "msg") ?? GetStr(st, "title") ?? "";
                        existing.Reported = true;
                    }
                    else if (data.ContainsKey("status") && data["status"] == null)
                    {
                        existing.Status = "";
                        existing.StatusMsg = "";
                    }

                    string nextStatus = (existing.Status ?? "").ToLowerInvariant();
                    if (prevStatus == "working" && (nextStatus == "done" || nextStatus == "idle"))
                    {
                        existing.DoneCelebrateUntilUtc = DateTime.UtcNow.AddSeconds(6);
                    }
                    else if (nextStatus == "working" || nextStatus == "blocked" || nextStatus == "error")
                    {
                        existing.DoneCelebrateUntilUtc = DateTime.MinValue;
                    }

                    existing.LastChangedUtc = DateTime.UtcNow;
                    return true;
                }

                if (type == "title" && data != null)
                {
                    existing.Title = GetStr(data, "title") ?? "";
                    return true;
                }

                if (type == "foreground" && data != null)
                {
                    existing.Foreground = GetStr(data, "name") ?? "";
                    return true;
                }
            }
            return false;
        }

        private static AgentRecord ParseTerminal(Dictionary<string, object> t)
        {
            if (t == null) return null;
            AgentRecord rec = new AgentRecord();
            rec.Address = GetStr(t, "address") ?? "";
            rec.Name = GetStr(t, "name") ?? "";
            rec.Title = GetStr(t, "title") ?? "";
            rec.Turn = GetInt(t, "turn", 0);
            rec.SeenTurn = ParseSeenLabel(t.ContainsKey("labels") ? t["labels"] as Dictionary<string, object> : null);
            rec.IsLive = (GetStr(t, "state") ?? "live") == "live";
            rec.Reported = t.ContainsKey("reported") && t["reported"] is bool && (bool)t["reported"];
            rec.LastChangedUtc = DateTime.UtcNow;

            Dictionary<string, object> st = t.ContainsKey("status")
                ? t["status"] as Dictionary<string, object>
                : null;
            if (st != null)
            {
                rec.Status = GetStr(st, "state") ?? "";
                rec.App = GetStr(st, "app") ?? "";
                rec.StatusMsg = GetStr(st, "msg") ?? GetStr(st, "title") ?? "";
                rec.Reported = true;
            }
            else
            {
                rec.Status = "";
                rec.App = "";
                rec.StatusMsg = "";
            }

            Dictionary<string, object> fg = t.ContainsKey("foreground")
                ? t["foreground"] as Dictionary<string, object>
                : null;
            if (fg != null)
                rec.Foreground = GetStr(fg, "name") ?? "";

            return rec;
        }

        private static int ParseSeenLabel(Dictionary<string, object> labels)
        {
            if (labels == null || !labels.ContainsKey("herdr.seen") || labels["herdr.seen"] == null)
                return -1;
            int val;
            return int.TryParse(labels["herdr.seen"].ToString(), out val) ? val : -1;
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            int v;
            return int.TryParse(d[key].ToString(), out v) ? v : fallback;
        }

        private static string GetStr(Dictionary<string, object> d, string key)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return null;
            return d[key].ToString();
        }
    }
}
