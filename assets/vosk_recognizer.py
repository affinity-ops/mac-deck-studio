#!/usr/bin/env python3
"""
Real-time 16 kHz PCM streaming speech recognizer using Vosk (100% offline, zero macOS TCC crashes).
Reads 5-byte framed messages on stdin:
  type 1: raw 16kHz 16-bit LE mono PCM audio
  type 2: ASCII control command (PAUSE / RESUME / ROTATE / WAKE / QUIT)
Emits newline-delimited JSON on stdout matching mac-deck-voice protocol.
"""
import array
from collections import deque
import json
import math
import os
import struct
import sys
import warnings

os.environ.setdefault("VOSK_LOG_LEVEL", "-1")

with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    try:
        import audioop
    except ImportError:
        audioop = None

from vosk import KaldiRecognizer, Model, SetLogLevel

SetLogLevel(-1)

# Echo Show 5 streams 3200-byte (100 ms) 16 kHz 16-bit mono PCM chunks.
# Keep 800 ms of pre-roll so wake words are never clipped when waking from idle,
# and hold decoding active for 3.5 s after speech ends so Vosk finalizes cleanly.
PRE_ROLL_CHUNKS = 8
HANGOVER_CHUNKS = 35
WAKE_FORCE_CHUNKS = 120
MIC_GAIN = 1.5


def measure_pcm16(raw_bytes):
    """Return (rms, peak) for 16-bit signed LE mono PCM."""
    even_len = len(raw_bytes) - (len(raw_bytes) % 2)
    if even_len <= 0:
        return 0.0, 0
    buf = raw_bytes[:even_len]
    if audioop is not None:
        return float(audioop.rms(buf, 2)), int(audioop.max(buf, 2))
    samples = array.array("h")
    samples.frombytes(buf)
    if sys.byteorder != "little":
        samples.byteswap()
    acc = 0
    peak = 0
    for s in samples:
        a = -s if s < 0 else s
        if a > peak:
            peak = a
        acc += s * s
    rms = math.sqrt(acc / len(samples)) if samples else 0.0
    return rms, peak


def boost_pcm16(raw_bytes, gain=MIC_GAIN):
    """Apply soft-clipped gain to 16-bit signed LE mono PCM (C-accelerated when audioop is available)."""
    even_len = len(raw_bytes) - (len(raw_bytes) % 2)
    if even_len <= 0:
        return b""
    buf = raw_bytes[:even_len]
    if gain == 1.0:
        return buf
    if audioop is not None:
        return audioop.mul(buf, 2, gain)
    samples = array.array("h")
    samples.frombytes(buf)
    if sys.byteorder != "little":
        samples.byteswap()
    for i in range(len(samples)):
        v = int(samples[i] * gain)
        if v > 32767:
            v = 32767
        elif v < -32768:
            v = -32768
        samples[i] = v
    if sys.byteorder != "little":
        samples.byteswap()
    return samples.tobytes()


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def read_exact(stream, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = stream.read(n - len(buf))
        if not chunk:
            return None
        buf.extend(chunk)
    return bytes(buf)


def extract_final_alternatives(raw_json):
    try:
        res = json.loads(raw_json)
    except Exception:
        return "", []
    alts = []
    seen = set()
    if isinstance(res.get("alternatives"), list):
        for item in res["alternatives"]:
            if not isinstance(item, dict):
                continue
            t = str(item.get("text") or "").strip()
            if t and t not in seen:
                seen.add(t)
                alts.append(t)
    primary = str(res.get("text") or "").strip()
    if primary and primary not in seen:
        alts.insert(0, primary)
    best = alts[0] if alts else ""
    return best, alts[:5]


def feed_vosk(rec, pcm_bytes, last_partial):
    if rec.AcceptWaveform(pcm_bytes):
        txt, alts = extract_final_alternatives(rec.Result())
        if txt:
            emit({"type": "final", "text": txt, "alternatives": alts})
        return ""
    part = json.loads(rec.PartialResult())
    ptxt = (part.get("partial") or "").strip()
    if ptxt and ptxt != last_partial:
        emit({"type": "partial", "text": ptxt})
        return ptxt
    return last_partial


def main():
    if len(sys.argv) < 2 or not os.path.isdir(sys.argv[1]):
        emit({"type": "error", "code": "no_model", "message": "Vosk speech model directory not found."})
        sys.exit(1)

    model = Model(sys.argv[1])
    rec = KaldiRecognizer(model, 16000)
    try:
        rec.SetMaxAlternatives(5)
    except Exception:
        pass
    paused = False
    last_partial = ""

    # Lightweight energy VAD state to avoid running Kaldi 24/7 on ambient room silence.
    pre_roll = deque(maxlen=PRE_ROLL_CHUNKS)
    noise_floor = 100.0
    active_chunks = 0
    force_active_chunks = 0
    was_active = False

    emit({"type": "status", "state": "listening", "mode": "pcm", "locale": "en", "onDevice": True})

    stdin = sys.stdin.buffer
    while True:
        hdr = read_exact(stdin, 5)
        if hdr is None:
            break
        msg_type = hdr[0]
        length = struct.unpack(">I", hdr[1:5])[0]
        if length == 0 or length > 524288:
            break
        payload = read_exact(stdin, length)
        if payload is None:
            break

        if msg_type == 2:
            cmd = payload.decode("utf-8", errors="ignore").strip()
            if cmd == "PAUSE":
                paused = True
                rec.Reset()
                last_partial = ""
                pre_roll.clear()
                active_chunks = 0
                force_active_chunks = 0
                was_active = False
                emit({"type": "status", "state": "paused"})
            elif cmd == "RESUME":
                paused = False
                rec.Reset()
                last_partial = ""
                pre_roll.clear()
                active_chunks = 0
                was_active = False
                emit({"type": "status", "state": "listening", "mode": "pcm", "locale": "en", "onDevice": True})
            elif cmd == "ROTATE" or cmd == "WAKE":
                rec.Reset()
                last_partial = ""
                pre_roll.clear()
                # Keep recognizer fully active for 8 s after wake / push-to-talk
                force_active_chunks = WAKE_FORCE_CHUNKS
                active_chunks = max(active_chunks, HANGOVER_CHUNKS)
                was_active = True
            elif cmd == "QUIT":
                break
        elif msg_type == 1 and not paused:
            rms, peak = measure_pcm16(payload)
            rms_thresh = max(65.0, noise_floor * 1.65)
            peak_thresh = max(280.0, noise_floor * 3.2)
            is_speech = (rms >= rms_thresh) or (peak >= peak_thresh)

            if force_active_chunks > 0:
                force_active_chunks -= 1

            if is_speech:
                active_chunks = HANGOVER_CHUNKS
            else:
                # Slowly track ambient room noise floor while quiet
                if rms > 0.0:
                    noise_floor = max(30.0, min(450.0, noise_floor * 0.96 + rms * 0.04))
                if active_chunks > 0:
                    active_chunks -= 1

            if active_chunks > 0 or force_active_chunks > 0:
                boosted = boost_pcm16(payload, MIC_GAIN)
                if not was_active:
                    # Flush pre-roll chunks so the opening syllable ("Hey...") is never clipped
                    for prev in pre_roll:
                        last_partial = feed_vosk(rec, prev, last_partial)
                    pre_roll.clear()
                    was_active = True
                last_partial = feed_vosk(rec, boosted, last_partial)
            else:
                if was_active:
                    # Speech ended and hangover elapsed: flush any remaining result and idle cleanly
                    final_txt, final_alts = extract_final_alternatives(rec.FinalResult())
                    if final_txt:
                        emit({"type": "final", "text": final_txt, "alternatives": final_alts})
                    rec.Reset()
                    last_partial = ""
                    was_active = False
                pre_roll.append(boost_pcm16(payload, MIC_GAIN))


if __name__ == "__main__":
    main()
