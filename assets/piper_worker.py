#!/usr/bin/env python3
"""
Persistent Piper ONNX TTS worker for Mac Deck Studio.
Keeps the active neural voice model loaded in memory so spoken replies synthesize
in ~100-150 ms instead of cold-starting Python + ONNX (~1.5-2.0 s) on every reply.

Protocol (newline-delimited JSON on stdin/stdout):
  Request:  {"id": "...", "model": "/path/to/voice.onnx", "text": "Hello.", "lengthScale": 0.82}
  Response: {"id": "...", "ok": true, "wavBase64": "..."}
            {"id": "...", "ok": false, "error": "..."}
"""
import base64
import io
import json
import os
import sys
import wave

from piper import PiperVoice

try:
    from piper.config import SynthesisConfig
except ImportError:
    SynthesisConfig = None


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def synthesize_wav_bytes(voice, text, length_scale):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        if hasattr(voice, "synthesize_wav"):
            if SynthesisConfig is not None:
                cfg = SynthesisConfig(length_scale=length_scale)
                voice.synthesize_wav(text, wf, syn_config=cfg)
            else:
                voice.synthesize_wav(text, wf)
        else:
            voice.synthesize(text, wf, length_scale=length_scale)
    return buf.getvalue()


def main():
    loaded_model_path = None
    voice = None

    # Optional prewarm model passed as argv[1]
    if len(sys.argv) >= 2 and os.path.isfile(sys.argv[1]):
        try:
            voice = PiperVoice.load(sys.argv[1])
            loaded_model_path = sys.argv[1]
        except Exception:
            voice = None
            loaded_model_path = None

    emit({"type": "ready", "model": loaded_model_path})

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue

        if req.get("cmd") == "QUIT":
            break

        req_id = str(req.get("id") or "")
        model_path = str(req.get("model") or "")
        text = str(req.get("text") or "").strip()
        try:
            length_scale = float(req.get("lengthScale") or 0.82)
        except Exception:
            length_scale = 0.82
        length_scale = max(0.55, min(1.4, length_scale))

        if not model_path or not os.path.isfile(model_path):
            emit({"id": req_id, "ok": False, "error": "Voice model not found"})
            continue

        try:
            if voice is None or loaded_model_path != model_path:
                voice = PiperVoice.load(model_path)
                loaded_model_path = model_path
            if not text:
                # Prewarm-only request
                emit({"id": req_id, "ok": True, "wavBase64": ""})
                continue
            wav_bytes = synthesize_wav_bytes(voice, text, length_scale)
            emit({
                "id": req_id,
                "ok": True,
                "wavBase64": base64.b64encode(wav_bytes).decode("ascii")
            })
        except Exception as exc:
            emit({"id": req_id, "ok": False, "error": str(exc)})


if __name__ == "__main__":
    main()
