#!/bin/sh
# Builds public/ruckus.apk without Gradle. Needs JDK 17+, aapt, zipalign, apksigner, r8.jar android.jar (Android 15 classes) and res.jar (any older android.jar, as aapt cannot read new ones) in $TOOLS,
# and the private signing key in $KEY with its password in $KEY_PASS. The key must never go into this repository.
set -e
cd "$(dirname "$0")"; T=${TOOLS:-/opt/apk}; O=$(mktemp -d); trap 'rm -rf "$O"' EXIT
mkdir "$O/gen" "$O/cls"
aapt package -f -m -J "$O/gen" -M AndroidManifest.xml -S res -I "$T/res.jar" -F "$O/a.apk" -0 arsc
javac -nowarn --release 11 -cp "$T/android.jar" -d "$O/cls" $(find src "$O/gen" -name '*.java')
java -cp "$T/r8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$T/android.jar" --output "$O" $(find "$O/cls" -name '*.class')
(cd "$O" && aapt add a.apk classes.dex)
zipalign -p -f 4 "$O/a.apk" "$O/b.apk"
apksigner sign --ks "$KEY" --ks-pass env:KEY_PASS --out ../public/ruckus.apk "$O/b.apk"
rm -f ../public/ruckus.apk.idsig
apksigner verify --verbose ../public/ruckus.apk | grep -E '^Verif'
