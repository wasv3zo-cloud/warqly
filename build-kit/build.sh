#!/usr/bin/env bash
# يبني مثبّت ورقلي لويندوز وملف التحديث الصغير على لينكس (أو WSL).
#   ./build-kit/build.sh [مجلد العمل]
# يحتاج: 7z و node 22 و npm و python3 و makensis 3.x (على أوبنتو: sudo apt install p7zip-full nsis)
# بيئة ويندوز الجاهزة (Electron وPython وGhostscript وTesseract) تؤخذ من مثبّت 1.9.0 المنشور، ويتبدّل فيها كود ورقلي فقط.
# إذا تغيّرت هذه البيئة فزِد رقم "runtime" في desktop/package.json، وإلا وصل التحديث الصغير إلى نسخ لا تناسبه.
set -euo pipefail
export LC_ALL=C.UTF-8
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SRC=$ROOT
WORK=$(mkdir -p "${1:-$ROOT/build-out}" && cd "${1:-$ROOT/build-out}" && pwd)
BASE=${BASE:-$WORK/Warqly-Setup-1.9.0.exe}
for p in curl 7z node npm python3 makensis; do command -v $p >/dev/null || { echo "ينقص البرنامج: $p"; exit 1; }; done
V=$(node -p "require('$SRC/desktop/package.json').version")
R=$(node -p "require('$SRC/desktop/package.json').runtime")
[ -f "$BASE" ] || curl -fL -o "$BASE" https://github.com/wasv3zo-cloud/warqly/releases/download/v1.9.0/Warqly-Setup-1.9.0.exe
echo "8a04676e38540accbdc62de5830a70f50889e1a0d4577edc681f7ae000671179  $BASE" | sha256sum -c --quiet
APP=$WORK/app; RES=$APP/resources

echo "[1/5] فك بيئة ويندوز"
rm -rf "$APP" "$WORK/asar"; 7z x -y -o"$APP" "$BASE" >/dev/null
rm -rf "$APP/\$PLUGINSDIR" "$APP/Uninstall.exe"

echo "[2/5] بناء الواجهة"
(cd "$SRC/web" && npm ci --no-audit --no-fund >/dev/null && npm run export >/dev/null)

echo "[3/5] وضع كود الإصدار $V"
rm -rf "$RES/web" "$RES/api/app"
cp -r "$SRC/web/out" "$RES/web"
cp -r "$SRC/api/app" "$RES/api/app"; cp "$SRC/api/desktop_entry.py" "$RES/api/"
find "$RES/api" -name __pycache__ -prune -exec rm -rf {} +
cp "$SRC/desktop/THIRD_PARTY.md" "$APP/LICENSES.third-party.md"
mkdir -p "$WORK/asar/build"; cp -r "$SRC/desktop/src" "$WORK/asar/src"; cp "$SRC/desktop/build/icon.ico" "$WORK/asar/build/"
SRC=$SRC OUT=$WORK/asar/package.json node -e '
const d=require(process.env.SRC+"/desktop/package.json"),o={};
for(const k of ["name","productName","version","description","author","license","main","private","runtime"])if(k in d)o[k]=d[k];
require("fs").writeFileSync(process.env.OUT,JSON.stringify(o,null,2))'
python3 "$SRC/desktop/pack_asar.py" "$WORK/asar" "$RES/app.asar"

echo "[4/5] اسم البرنامج ورقم الإصدار"
mkdir -p "$WORK/brand"; cp "$SRC/desktop/brand_exe.mjs" "$WORK/brand/"; cp "$ROOT/build-kit/package.json" "$ROOT/build-kit/package-lock.json" "$WORK/brand/"
(cd "$WORK/brand" && npm ci --no-audit --no-fund >/dev/null && node brand_exe.mjs "$APP/Warqly.exe" "$V" && npx electron-fuses read --app "$APP/Warqly.exe")
python3 "$SRC/e2e/installer.py" "$APP"

echo "[5/5] المثبّت (نحو خمس دقائق) وملف التحديث"
build() { (cd "$SRC/desktop" && makensis -V2 -DVERSION="$V" -DRUNTIME="$R" -DSRC="$APP" "$@" warqly.nsi); }
build -DPATCH & build; wait $!
mv "$SRC/desktop/Warqly-Setup-$V.exe" "$SRC/desktop/Warqly-Update-$V-r$R.exe" "$WORK/"
(cd "$WORK" && sha256sum "Warqly-Setup-$V.exe" "Warqly-Update-$V-r$R.exe" | tee "Warqly-$V.sha256")
