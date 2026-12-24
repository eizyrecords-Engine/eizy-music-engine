"""Optional isolated model runners. Working directory is a per-request temp folder."""

import json
import math
import sys
from pathlib import Path


def basic_pitch():
    from basic_pitch.inference import predict

    _, midi, _ = predict("input.wav")
    notes = []
    for instrument in midi.instruments:
        if instrument.is_drum:
            continue
        for n in instrument.notes:
            start, end = float(n.start), float(n.end)
            if math.isfinite(start) and math.isfinite(end) and 0 <= start < end:
                notes.append({"start": start, "end": end, "midi": int(n.pitch),
                              "velocity": int(n.velocity)})
    notes.sort(key=lambda note: note["start"])
    Path("notes.json").write_text(json.dumps(notes, allow_nan=False), encoding="utf-8")


def sam_audio(description):
    import torch
    import torchaudio
    from sam_audio import SAMAudio, SAMAudioProcessor

    if not torch.cuda.is_available():
        raise RuntimeError("Esta integración de SAM Audio requiere CUDA.")
    preset = "facebook/sam-audio-small"
    model = SAMAudio.from_pretrained(preset).eval().cuda()
    processor = SAMAudioProcessor.from_pretrained(preset)
    batch = processor(audios=["input.wav"], descriptions=[description.lower()]).to("cuda")
    with torch.inference_mode():
        result = model.separate(batch, predict_spans=False, reranking_candidates=1)
    for name in ("target", "residual"):
        value = getattr(result, name)
        if not torch.is_tensor(value) or value.ndim == 3:
            value = value[0]
        if value.ndim == 1:
            value = value.unsqueeze(0)
        torchaudio.save(f"{name}.wav", value.detach().cpu(), processor.audio_sampling_rate)


if __name__ == "__main__":
    if sys.argv[1] == "basic":
        basic_pitch()
    else:
        sam_audio(sys.argv[2])
