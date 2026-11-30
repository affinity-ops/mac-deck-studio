#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${HOME}/Library/Android/sdk"
BT="${SDK}/build-tools/34.0.0"
PLATFORM="${SDK}/platforms/android-30/android.jar"
OUT="${DIR}/build"
rm -rf "${OUT}"
mkdir -p "${OUT}/classes" "${OUT}/dex"

"${BT}/aapt2" link \
  -I "${PLATFORM}" \
  --manifest "${DIR}/AndroidManifest.xml" \
  -o "${OUT}/base.apk" \
  --java "${OUT}/gen"

javac --release 8 -cp "${PLATFORM}" -d "${OUT}/classes" \
  "${DIR}/src/uk/co/affinitysmartai/macdeckvoice/"*.java

"${BT}/d8" --lib "${PLATFORM}" --output "${OUT}/dex" \
  "${OUT}/classes/uk/co/affinitysmartai/macdeckvoice/"*.class

cp "${OUT}/base.apk" "${OUT}/unsigned.apk"
(cd "${OUT}/dex" && zip -q -u "${OUT}/unsigned.apk" classes.dex)

"${BT}/zipalign" -f 4 "${OUT}/unsigned.apk" "${OUT}/aligned.apk"

KEYSTORE="${DIR}/macdeckvoice-debug.keystore"
if [[ ! -f "${KEYSTORE}" ]]; then
  keytool -genkeypair -v -keystore "${KEYSTORE}" -alias macdeckvoice \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass macdeckvoice -keypass macdeckvoice \
    -dname "CN=Mac Deck Voice, OU=ASAI, O=Affinity Smart AI, C=GB"
fi

"${BT}/apksigner" sign \
  --ks "${KEYSTORE}" \
  --ks-key-alias macdeckvoice \
  --ks-pass pass:macdeckvoice \
  --key-pass pass:macdeckvoice \
  --out "${DIR}/MacDeckVoice.apk" \
  "${OUT}/aligned.apk"

ls -lh "${DIR}/MacDeckVoice.apk"
