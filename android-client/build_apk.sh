#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${HOME}/Library/Android/sdk"
BT="${SDK}/build-tools/35.0.0"
if [[ ! -d "${BT}" ]]; then
  BT="${SDK}/build-tools/34.0.0"
fi
PLATFORM="${SDK}/platforms/android-30/android.jar"
OUT="${DIR}/build"
rm -rf "${OUT}"
mkdir -p "${OUT}/classes" "${OUT}/dex" "${OUT}/res_compiled" "${OUT}/gen"

"${BT}/aapt2" compile --dir "${DIR}/res" -o "${OUT}/res_compiled/res.zip"

"${BT}/aapt2" link \
  -I "${PLATFORM}" \
  --manifest "${DIR}/AndroidManifest.xml" \
  -R "${OUT}/res_compiled/res.zip" \
  -o "${OUT}/base.apk" \
  --java "${OUT}/gen"

javac --release 8 -cp "${PLATFORM}" -d "${OUT}/classes" \
  "${OUT}/gen/uk/co/affinitysmartai/macdeckclient/R.java" \
  "${DIR}/src/uk/co/affinitysmartai/macdeckclient/"*.java

"${BT}/d8" --min-api 26 --lib "${PLATFORM}" --output "${OUT}/dex" \
  "${OUT}/classes/uk/co/affinitysmartai/macdeckclient/"*.class

cp "${OUT}/base.apk" "${OUT}/unsigned.apk"
(cd "${OUT}/dex" && zip -q -u "${OUT}/unsigned.apk" classes.dex)

"${BT}/zipalign" -f 4 "${OUT}/unsigned.apk" "${OUT}/aligned.apk"

KEYSTORE="${DIR}/macdeckclient-debug.keystore"
if [[ ! -f "${KEYSTORE}" ]]; then
  keytool -genkeypair -v -keystore "${KEYSTORE}" -alias macdeckclient \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass macdeckclient -keypass macdeckclient \
    -dname "CN=Mac Deck Client, OU=ASAI, O=Affinity Smart AI, C=GB"
fi

"${BT}/apksigner" sign \
  --ks "${KEYSTORE}" \
  --ks-key-alias macdeckclient \
  --ks-pass pass:macdeckclient \
  --key-pass pass:macdeckclient \
  --out "${DIR}/MacDeckClient.apk" \
  "${OUT}/aligned.apk"

ls -lh "${DIR}/MacDeckClient.apk"
