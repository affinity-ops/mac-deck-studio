#!/usr/bin/env python3
"""
Real-time 16 kHz PCM streaming speech recognizer using Vosk (100% offline, zero macOS TCC crashes).
Reads 5-byte framed messages on stdin:
  type 1: raw 16kHz 16-bit LE mono PCM audio
  type 2: ASCII control command (PAUSE / RESUME / ROTATE / QUIT)
Emits newline-delimited JSON on stdout matching mac-deck-voice protocol.
"""
import array
import json
import os
import struct
import sys

os.environ.setdefault("VOSK_LOG_LEVEL", "-1")

from vosk import KaldiRecognizer, Model, SetLogLevel

SetLogLevel(-1)


def boost_pcm16(raw_bytes, gain=4.0):
    samples = array.array("h")
    samples.frombytes(raw_bytes[: len(raw_bytes) - (len(raw_bytes) % 2)])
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


def main():
    if len(sys.argv) < 2 or not os.path.isdir(sys.argv[1]):
        emit({"type": "error", "code": "no_model", "message": "Vosk speech model directory not found."})
        sys.exit(1)

    model = Model(sys.argv[1])
    rec = KaldiRecognizer(model, 16000)
    paused = False
    last_partial = ""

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
                emit({"type": "status", "state": "paused"})
            elif cmd == "RESUME":
                paused = False
                rec.Reset()
                last_partial = ""
                emit({"type": "status", "state": "listening", "mode": "pcm", "locale": "en", "onDevice": True})
            elif cmd == "ROTATE":
                rec.Reset()
                last_partial = ""
            elif cmd == "QUIT":
                break
        elif msg_type == 1 and not paused:
            boosted = boost_pcm16(payload, 1.5)
            if rec.AcceptWaveform(boosted):
                res = json.loads(rec.Result())
                txt = (res.get("text") or "").strip()
                last_partial = ""
                if txt:
                    emit({"type": "final", "text": txt})
            else:
                part = json.loads(rec.PartialResult())
                ptxt = (part.get("partial") or "").strip()
                if ptxt and ptxt != last_partial:
                    last_partial = ptxt
                    emit({"type": "partial", "text": ptxt})


if __name__ == "__main__":
    main()
