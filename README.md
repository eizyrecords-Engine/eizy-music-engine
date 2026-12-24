# EIZY Music Engine

Early-stage MIT-licensed Python toolkit for music timing and harmony, developed for musicians, educators and independent producers.

## Current features

- Convert MIDI tick positions between PPQ resolutions.
- Calculate half-time and double-time pulse rates without changing audio playback.
- Generate a two-bar 3-2 son clave timing grid.
- Generate MIDI pitches for seventh chords (m7, maj7, 7, m7b5).

## Installation

Requires Python 3.10 or newer.

```sh
python -m pip install -e .
python examples/demo.py
python -m unittest discover -s tests -v
```

## Example

```python
from eizy_music_engine import equivalent_pulse, chord_notes
print(equivalent_pulse(82))  # 164
print(chord_notes(60, 'm7'))  # [60, 63, 67, 70]
```

## Status

Version 0.1.0 development prototype. No audio time stretching, MIDI file rendering, AI generation or stem separation yet. See [roadmap](docs/roadmap.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Contributions and reproducible bug reports are welcome. Use only original or appropriately licensed musical examples.

## License

[MIT](LICENSE).
