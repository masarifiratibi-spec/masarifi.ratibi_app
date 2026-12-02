"""Local safety regressions. Does not connect to Docker or the VPS."""
import importlib.util
import unittest
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "retire", Path(__file__).with_name("retire-reviewed-apis.py"))
retire = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retire)


def container(ip, port, env=()):
    return {"Config": {"Env": list(env)}, "NetworkSettings": {
        "Networks": {"test": {"IPAddress": ip, "Aliases": ["api"]}},
        "Ports": {"3000/tcp": [{"HostPort": str(port)}]}}}


class DependencySafety(unittest.TestCase):
    def setUp(self):
        self.name = retire.TARGETS[2]
        self.containers = {self.name: container("172.16.1.11", 3000)}

    def test_same_port_on_another_ip_is_not_dependency(self):
        self.assertEqual(retire.dependencies(self.name, self.containers,
                         "proxy_pass http://10.252.211.2:3000;"), [])

    def test_local_port_and_internal_ip_block_stop(self):
        for target in ("127.0.0.1:3000", "localhost:3000", "172.16.1.11:3000"):
            with self.subTest(target=target):
                self.assertEqual(retire.dependencies(self.name, self.containers,
                                 "proxy_pass http://" + target + ";"), ["nginx"])

    def test_process_role_is_not_hostname_but_url_alias_is(self):
        self.containers["consumer"] = container("172.16.1.12", 3001,
            ["MASARIFI_PROCESS_KIND=api"])
        self.assertEqual(retire.dependencies(self.name, self.containers, ""), [])
        self.containers["consumer"]["Config"]["Env"] += ["API_URL=http://api:3000"]
        self.assertEqual(retire.dependencies(self.name, self.containers, ""),
                         ["consumer/API_URL"])

    def test_host_variable_blocks_stop(self):
        self.containers["consumer"] = container("172.16.1.12", 3001,
                                                ["API_HOST=" + self.name])
        self.assertEqual(retire.dependencies(self.name, self.containers, ""),
                         ["consumer/API_HOST"])

    def test_production_is_never_an_allowed_target(self):
        self.assertEqual(len(retire.TARGETS), 3)
        self.assertTrue(all("production" not in n for n in retire.TARGETS))


class ExecutionSafety(unittest.TestCase):
    def inventory(self):
        result = {}
        for index, name in enumerate((*retire.TARGETS, "production-api")):
            value = container(f"172.18.0.{index + 2}", 3000 + index)
            value.update(Id=name, Image="sha256:fixed", State={"StartedAt": "unchanged"})
            value["Config"]["Cmd"] = ["dist/src/main.js"]
            result[name] = value
        return result

    def test_dry_run_never_stops_containers(self):
        with tempfile.TemporaryDirectory() as directory:
            receipt = Path(directory) / "dry.json"
            with patch("sys.argv", ["retire", "--receipt", str(receipt)]), \
                 patch.object(retire, "inventory", return_value=self.inventory()), \
                 patch.object(retire, "verify_health", return_value=[]), \
                 patch.object(retire, "run", return_value="") as runner:
                retire.main()
            self.assertFalse(any(c.args[:2] == ("docker", "stop") for c in runner.call_args_list))
            self.assertEqual(json.loads(receipt.read_text())["state"], "preflight-passed")

    def test_failure_after_second_stop_restarts_only_attempted_targets(self):
        before = self.inventory()
        after_first = {n: c for n, c in before.items() if n != retire.TARGETS[0]}
        with tempfile.TemporaryDirectory() as directory:
            receipt = Path(directory) / "failed.json"
            with patch("sys.argv", ["retire", "--apply", "--receipt", str(receipt)]), \
                 patch.object(retire, "inventory", side_effect=[before, after_first]), \
                 patch.object(retire, "verify_health", side_effect=[[], [], RuntimeError("probe failed")]), \
                 patch.object(retire.time, "sleep"), \
                 patch.object(retire, "run", return_value="") as runner:
                with self.assertRaisesRegex(RuntimeError, "probe failed"):
                    retire.main()
            mutations = [c.args for c in runner.call_args_list if c.args[0] == "docker"]
            self.assertEqual(mutations, [
                ("docker", "stop", "--time", "30", retire.TARGETS[0]),
                ("docker", "stop", "--time", "30", retire.TARGETS[1]),
                ("docker", "start", retire.TARGETS[1]),
                ("docker", "start", retire.TARGETS[0]),
            ])
            self.assertEqual(json.loads(receipt.read_text())["state"], "failed")


if __name__ == "__main__":
    unittest.main()
