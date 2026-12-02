#!/usr/bin/env python3
"""
Persistent Piper ONNX TTS worker for Mac Deck Studio.
Keeps the active neural voice model loaded in memory so spoken replies synthesize
quickly with natural human pauses between sentences instead of rushing back-to-back.

Protocol (newline-delimited JSON on stdin/stdout):
  Request:  {"id": "...", "model": "/path/to/voice.onnx", "text": "Hello.", "lengthScale": 0.94}
  Response: {"id": "...", "ok": true, "wavBase64": "..."}
            {"id": "...", "ok": false, "error": "..."}
"""
import base64
import io
import json
import os
import re
import sys
import wave

from piper import PiperVoice

try:
    from piper.config import SynthesisConfig
except ImportError:
    SynthesisConfig = None

SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
SENTENCE_PAUSE_SEC = 0.28


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def split_sentences(text):
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return []
    parts = [p.strip() for p in SENTENCE_SPLIT_RE.split(clean) if p.strip()]
    return parts if parts else [clean]


def synth_chunk_pcm(voice, sentence, length_scale):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        if hasattr(voice, "synthesize_wav"):
            if SynthesisConfig is not None:
                cfg = SynthesisConfig(
                    length_scale=length_scale,
                    noise_scale=0.667,
                    noise_w_scale=0.8
                )
                voice.synthesize_wav(sentence, wf, syn_config=cfg)
            else:
                voice.synthesize_wav(sentence, wf)
        else:
            voice.synthesize(sentence, wf, length_scale=length_scale)
    buf.seek(0)
    with wave.open(buf, "rb") as rf:
        params = (rf.getnchannels(), rf.getsampwidth(), rf.getframerate())
        frames = rf.readframes(rf.getnframes())
    return params, frames


def synthesize_wav_bytes(voice, text, length_scale):
    sentences = split_sentences(text)
    if not sentences:
        return b""

    out_params = None
    pcm_parts = []
    for idx, sent in enumerate(sentences):
        params, frames = synth_chunk_pcm(voice, sent, length_scale)
        if out_params is None:
            out_params = params
        pcm_parts.append(frames)
        if idx < len(sentences) - 1 and out_params is not None:
            channels, sampwidth, framerate = out_params
            silence_frames = int(framerate * SENTENCE_PAUSE_SEC)
            pcm_parts.append(b"\x00" * (silence_frames * channels * sampwidth))

    out_buf = io.BytesIO()
    channels, sampwidth, framerate = out_params
    with wave.open(out_buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(framerate)
        wf.writeframes(b"".join(pcm_parts))
    return out_buf.getvalue()


def main():
    loaded_model_path = None
    voice = None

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
            length_scale = float(req.get("lengthScale") or 0.94)
        except Exception:
            length_scale = 0.94
        length_scale = max(0.60, min(1.45, length_scale))

        if not model_path or not os.path.isfile(model_path):
            emit({"id": req_id, "ok": False, "error": "Voice model not found"})
            continue

        try:
            if voice is None or loaded_model_path != model_path:
                voice = PiperVoice.load(model_path)
                loaded_model_path = model_path
            if not text:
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
