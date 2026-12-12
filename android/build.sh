#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${TOOLS:?Set TOOLS to Android build-tools 35}" "${PLATFORM:?Set PLATFORM to android-35/android.jar}" "${KEYSTORE:?Set KEYSTORE to a private signing key file outside this repo}"
build=$(mktemp -d)
mkdir -p "$build/res/drawable-nodpi" "$build/classes"
mkdir -p "$build/assets"
node catalog.cjs > "$build/assets/characters.json"
cp ../assets/jarvis-192.png "$build/res/drawable-nodpi/yume.png"
"$TOOLS/aapt2" compile --dir "$build/res" -o "$build/res.zip"
"$TOOLS/aapt2" link -A "$build/assets" -I "$PLATFORM" --manifest AndroidManifest.xml -o "$build/app.apk" "$build/res.zip"
if [[ -n "${ECJ:-}" ]]; then
    java -jar "$ECJ" -1.8 -proc:none -bootclasspath "$PLATFORM:$TOOLS/core-lambda-stubs.jar" -d "$build/classes" ./*.java
else
    javac -source 8 -target 8 -bootclasspath "$PLATFORM:$TOOLS/core-lambda-stubs.jar" -d "$build/classes" ./*.java
fi
"$TOOLS/d8" --min-api 26 --lib "$PLATFORM" --output "$build" "$build"/classes/com/mh1435/yume/*.class
zip -qj "$build/app.apk" "$build/classes.dex"
"$TOOLS/zipalign" -f 4 "$build/app.apk" "$build/aligned.apk"
"$TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass file:"$KEYSTORE.pass" --v4-signing-enabled false --out Yume.apk "$build/aligned.apk"
"$TOOLS/apksigner" verify --verbose Yume.apk
