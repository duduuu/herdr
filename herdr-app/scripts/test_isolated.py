"""Check session separation without launching Herdr or accessing a real core."""

import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch


run = runpy.run_path(str(Path(__file__).with_name("run-isolated.py")))["run"]


class IsolatedRunTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.workspace = Path(tmp.name)
        suffix = ".exe" if os.name == "nt" else ""
        self.app = self.workspace / "herdr-app/target/debug" / ("herdr-app" + suffix)
        self.core = self.workspace / "herdr-core/target/debug" / ("herdr-core" + suffix)
        for binary in (self.app, self.core):
            binary.parent.mkdir(parents=True)
            binary.write_bytes(b"local build")

    def test_no_fallback_to_installed_core(self):
        self.core.unlink()
        with patch("subprocess.run") as spawn, self.assertRaises(SystemExit):
            run(self.workspace)
        spawn.assert_not_called()

    def test_smoke_test_observes_output_before_quitting(self):
        process = Mock(pid=123, returncode=0)
        process.poll.return_value = None
        process.wait.return_value = 0
        seen = []
        marker = None

        def spawn(argv, *, env, cwd, **kwargs):
            nonlocal marker
            is_app = argv[0] == self.app
            args = argv[1:]
            seen.append(args)
            if args == ["--version"]:
                return subprocess.CompletedProcess(argv, 0, b"herdr-app 0.1.21" if is_app else b"hc 0.1.23")
            if args[:2] == ["do", "space.new"]:
                opts = json.loads(args[2])
                self.assertEqual(opts["folder"], str(cwd))
                marker = opts["argv"][-1].split("'")[1]
                data = {"terminal": "t1"}
            elif args == ["server", "status", "--json"]:
                data = {"pid": 567, "version": "0.1.23"}
            elif args == ["read", "t1", "--json"]:
                data = {"text": marker}
            elif args == ["status"]:
                data = {"layout": "main", "errors": []}
            else:
                data = {}
            return subprocess.CompletedProcess(argv, 0, json.dumps(data).encode())

        with patch("subprocess.run", spawn), patch("subprocess.Popen", return_value=process):
            self.assertEqual(run(self.workspace, smoke=True), 0)
        self.assertLess(seen.index(["read", "t1", "--json"]), seen.index(["do", "app.quit"]))
        self.assertEqual(seen[-1], ["server", "stop"])

    def test_private_session_and_cleanup_even_on_app_error(self):
        if os.name == "nt":
            (self.core.parent / "conpty/x64").mkdir(parents=True)
            (self.core.parent / "conpty/conpty.dll").write_bytes(b"test library")
            (self.core.parent / "conpty/x64/OpenConsole.exe").write_bytes(b"test host")
        sessions = set()
        commands = []

        def spawn(argv, *, env, cwd, **kwargs):
            self.assertNotIn("HC_SOCKET", env)
            self.assertNotIn("HC_TERMINAL_ID", env)
            self.assertNotIn("HERDR_RELEASES_URL", env)
            self.assertTrue(env["HC_SESSION"].startswith("test-"))
            self.assertEqual(Path(env["HERDR_APP_HOME"]).parent, cwd)
            self.assertEqual(Path(env["XDG_STATE_HOME"]).parent, cwd)
            self.assertEqual(Path(env["XDG_CONFIG_HOME"]).parent, cwd)
            tools = Path(env["HERDR_CORE_DIRS"])
            self.assertEqual(tools.parent, cwd)
            self.assertEqual(env["PATH"].split(os.pathsep)[0], str(tools))
            if os.name == "nt":
                self.assertEqual((tools / "conpty/conpty.dll").read_bytes(), b"test library")
                self.assertEqual((tools / "conpty/x64/OpenConsole.exe").read_bytes(), b"test host")
            if argv == [self.app]:
                self.assertNotIn(env["HC_SESSION"], sessions)
                sessions.add(env["HC_SESSION"])
                return subprocess.CompletedProcess(argv, 2)
            self.assertIn(env["HC_SESSION"], sessions)
            self.assertEqual(argv[0].parent, tools)
            self.assertEqual(argv[0].read_bytes(), self.core.read_bytes())
            commands.append(argv[1:])
            return subprocess.CompletedProcess(argv, 0, b'{"terminals":[{"address":"t1"}]}')

        with patch.dict(os.environ, HC_SOCKET="work", HC_SESSION="work", HC_TERMINAL_ID="t3",
                        HERDR_RELEASES_URL="work", HERDR_APP_HOME="work"), patch("subprocess.run", spawn):
            for _ in range(2):
                self.assertEqual(run(self.workspace), 2)
                self.assertEqual(os.environ["HC_SESSION"], "work")
        self.assertEqual(commands, [["ls", "--json"], ["kill", "t1"], ["server", "stop"]] * 2)
