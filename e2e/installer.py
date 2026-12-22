"""Every file the installer ships must be named in warqly.nsi's CleanDir, or an uninstall leaves it behind;
and nothing there may sweep a whole folder the user could own.   python3 e2e/installer.py <app folder>"""
import re
import sys
from pathlib import Path

nsi = (Path(__file__).parent.parent / "desktop" / "warqly.nsi").read_text(encoding="utf-8")
body = nsi[nsi.index("!macro CLEANER"):nsi.index("!macroend", nsi.index("!macro CLEANER"))]
files = {f.replace("\\", "/") for f in re.findall(r'Delete "\$R0\\(.+?)"', body)}
trees = {f.replace("\\", "/") for f in re.findall(r'RMDir /r "\$R0\\(.+?)"', body)}
app = Path(sys.argv[1])
left = [str(f.relative_to(app)) for f in app.rglob("*") if f.is_file()
        and not any(f.relative_to(app).match(p) for p in files)
        and not any(str(f.relative_to(app).as_posix()).startswith(t + "/") for t in trees)]
assert not left, f"an uninstall would leave: {left[:10]}"
assert '/r "$INSTDIR"' not in nsi and '/r "$R0"' not in nsi, "removes a folder that may hold the user's files"
assert not [f for f in files if "*" in f and f != "locales/*.pak"], "a wildcard could match the user's files"
print("ok   installer removes all it ships, and only that")
