"""Retire ONLY the three APIs reviewed on 2026-12-02. Dry run by default.

Run on the VPS after restoring administrative access. No prune, data deletion,
configuration changes, or production restarts. Docker inspect secrets stay in
memory; receipts contain only container identities and operational measurements.
"""
import argparse
import json
import re
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

TARGETS = (
    "masarifi-immediate-storage-runtime-upgrade-2026-10-16-api",
    "masarifi-permanent-dev-api-20261021",
    "masarifi-staging-api-1",
)
PROBES = (
    ("http://127.0.0.1:3080/health/ready", "200"),
    ("http://127.0.0.1:3097/health/ready", "200"),
    ("http://127.0.0.1:3098/", "307"),
    ("https://api.masarifiratibi.com/health/ready", "200"),
    ("https://admin.masarifiratibi.com/", "307"),
)


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=60)
    if result.returncode:
        # Never forward inspect/configuration output into diagnostics.
        raise RuntimeError(f"{args[0]} failed with exit {result.returncode}")
    return result.stdout


def inventory():
    ids = run("docker", "ps", "-q").split()
    if not ids:
        raise RuntimeError("No running containers; cannot establish baseline")
    return {c["Name"][1:]: c for c in json.loads(run("docker", "inspect", *ids))}


def identities(containers):
    return {n: [c["Id"], c["Image"], c["State"]["StartedAt"]]
            for n, c in containers.items() if n not in TARGETS}


def verify_health():
    results = []
    for url, expected in PROBES:
        code = run("curl", "--silent", "--show-error", "--max-time", "10",
                   "--output", "/dev/null", "--write-out", "%{http_code}", url)
        if code != expected:
            raise RuntimeError(f"Health mismatch at {url}: {code}")
        results.append({"url": url, "status": code})
    return results


def dependencies(name, containers, nginx):
    c = containers[name]
    networks = list(c["NetworkSettings"]["Networks"].values())
    ips = {v["IPAddress"] for v in networks if v.get("IPAddress")}
    hosts = {name, *ips, *[a for v in networks for a in (v.get("Aliases") or [])]}
    ports = {p["HostPort"] for ps in c["NetworkSettings"]["Ports"].values()
             if ps for p in ps}
    # A different IP with the same port (e.g. 10.252.211.2:3000) is not a match.
    endpoints = [re.escape(h) + r"(?=[:/\s;])" for h in {name, *ips}]
    endpoints += [r"(?:127\.0\.0\.1|localhost):" + re.escape(p) + r"(?=[/\s;])"
                  for p in ports]
    found = ["nginx"] if any(re.search(p, nginx) for p in endpoints) else []
    for other, config in containers.items():
        if other == name:
            continue
        for item in config["Config"].get("Env") or []:
            key, _, value = item.partition("=")
            try:
                host = urlsplit(value).hostname if "://" in value else (
                    value if key.endswith("_HOST") else None)
            except ValueError:
                raise RuntimeError(f"Unparseable configuration: {other}/{key}")
            if host in hosts:
                found.append(other + "/" + key)
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--receipt", required=True, type=Path)
    args = parser.parse_args()
    # Exclusive receipt creation prevents replacing previous audit evidence.
    with args.receipt.open("x", encoding="utf-8") as output:
        receipt = {"time": datetime.now(timezone.utc).isoformat(),
                   "mode": "apply" if args.apply else "dry-run", "stopped": []}
        attempted = []
        try:
            before = inventory()
            receipt["healthBefore"] = verify_health()
            receipt["memoryBefore"] = run("free", "-m")
            receipt["preservedIdentities"] = identities(before)
            nginx = run("nginx", "-T")
            for name in TARGETS:
                if name not in before:
                    raise RuntimeError(f"Target is not running; reconcile manually: {name}")
                command = " ".join(before[name]["Config"].get("Cmd") or [])
                if "main.js" not in command:
                    raise RuntimeError(f"Unexpected API command: {name}")
                refs = dependencies(name, before, nginx)
                if refs:
                    raise RuntimeError(f"Dependencies detected: {name}: {refs}")
            receipt["targets"] = list(TARGETS)
            if args.apply:
                for name in TARGETS:
                    attempted.append(name)
                    run("docker", "stop", "--time", "30", name)
                    time.sleep(2)
                    receipt["healthAfter"] = verify_health()
                    after = inventory()
                    if name in after:
                        raise RuntimeError(f"Target is still running: {name}")
                    if identities(after) != identities(before):
                        raise RuntimeError("Non-target container identity changed")
                    receipt["stopped"].append(name)
            receipt["memoryAfter"] = run("free", "-m")
            receipt["state"] = "completed" if args.apply else "preflight-passed"
        except Exception as error:
            receipt["state"] = "failed"
            receipt["error"] = str(error)
            receipt["rollback"] = {}
            for name in reversed(attempted):
                try:
                    run("docker", "start", name)
                    receipt["rollback"][name] = "start-command-succeeded"
                except Exception:
                    receipt["rollback"][name] = "start-command-failed"
            raise
        finally:
            json.dump(receipt, output, ensure_ascii=False, indent=2)
    print(receipt["state"])


if __name__ == "__main__":
    main()
