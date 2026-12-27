"""
Offline means offline: runs an end-to-end test and fails if the app, its engine or any helper program
tries to reach an address outside this computer. Linux only: strace sees every connection attempt,
whatever library made it, even one that gets nowhere.

    ELECTRON=<path to electron> xvfb-run python e2e/offline.py [quick.cjs | tools.cjs]
"""
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ADDRESS = re.compile(r'inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"')
LOCAL = re.compile(r"^(127\.|0\.0\.0\.0$|::1?$|::ffff:127\.)")


def outside(log: str) -> list[str]:
    found = []
    for line in log.splitlines():
        address = ADDRESS.search(line)
        if not address or LOCAL.match(address[1] or address[2]):
            continue
        # connect() on UDP sends nothing: Chromium asks the system this way whether it has IPv6 at all.
        if "connect(" in line and re.search(r"<UDP(v6)?:", line):
            continue
        found.append(line)
    return found


def main() -> None:
    assert outside('9 connect(3<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("1.1.1.1")}, 16) = 0')
    assert outside('9 sendto(3<UDP:[1]>, "x", 1, 0, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("8.8.8.8")}, 16) = 1')
    assert not outside('9 connect(3<TCP:[1]>, {sa_family=AF_INET, sin_port=htons(80), sin_addr=inet_addr("127.0.0.1")}, 16) = 0')

    test = Path(__file__).with_name(sys.argv[1] if len(sys.argv) > 1 else "quick.cjs")
    with tempfile.NamedTemporaryFile("r", suffix=".strace", errors="replace") as log:
        done = subprocess.run(["strace", "-f", "-yy", "-qq", "-e", "trace=connect,sendto,sendmsg,sendmmsg", "-o", log.name,
                               "node", str(test)], env={**os.environ, "BROWSER": "true"})
        text = log.read()
    assert "127.0.0.1" in text, "strace saw nothing, not even the app talking to its own engine"
    calls = outside(text)
    print(f"{len(text.splitlines())} calls looked at, {len(calls)} to the outside")
    print("\n".join(calls[:20]))
    sys.exit(done.returncode or bool(calls))


if __name__ == "__main__":
    main()
