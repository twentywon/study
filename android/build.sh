#!/usr/bin/env bash
# 강의 서재 APK 만들기 (Gradle 없이 안드로이드 SDK 도구만 씀)
#   ANDROID_SDK=<sdk 경로> KEYSTORE=<서명 키 파일> KEYPASS=<암호> android/build.sh <출력.apk>
# 서명 키는 저장소에 넣지 않는다(공개 저장소). 같은 키로 서명해야 앱을 지우지 않고 업데이트할 수 있다.
set -euo pipefail
A="$(cd "$(dirname "$0")" && pwd)"; OUT="${1:?출력 apk 경로}"
BT="$ANDROID_SDK/build-tools/35.0.0"; AJ="$ANDROID_SDK/platforms/android-34/android.jar"
B="$(mktemp -d)"; mkdir -p "$B/gen" "$B/classes"
"$BT/aapt2" compile --dir "$A/res" -o "$B/res.zip"
"$BT/aapt2" link -I "$AJ" --manifest "$A/AndroidManifest.xml" -o "$B/app.apk" --java "$B/gen" "$B/res.zip"
javac -encoding UTF-8 -source 8 -target 8 -nowarn -Xlint:-options -classpath "$AJ" -d "$B/classes" $(find "$A/src" "$B/gen" -name '*.java')
"$BT/d8" --min-api 29 --lib "$AJ" --output "$B" $(find "$B/classes" -name '*.class')
(cd "$B" && zip -q -j app.apk classes.dex)
"$BT/zipalign" -f -p 4 "$B/app.apk" "$B/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass "pass:$KEYPASS" --ks-key-alias study --out "$OUT" "$B/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT" | head -3
rm -rf "$B"
