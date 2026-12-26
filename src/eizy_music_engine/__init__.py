"""Music timing and harmony utilities."""

from decimal import Decimal
from fractions import Fraction
from math import isfinite
from numbers import Integral, Rational, Real


def _integer(value):
    return isinstance(value, Integral) and not isinstance(value, bool)


def rescale_ticks(ticks, source_ppq, target_ppq):
    """Scale an absolute MIDI position, rounding ties to the nearest even tick."""
    if (not all(_integer(v) for v in (ticks, source_ppq, target_ppq))
            or ticks < 0 or source_ppq <= 0 or target_ppq <= 0):
        raise ValueError("Invalid ticks or resolution")
    return round(Fraction(int(ticks) * int(target_ppq), int(source_ppq)))


def _valid_tempo(value):
    if isinstance(value, Decimal):
        return value.is_finite() and value > 0
    return (isinstance(value, Real) and not isinstance(value, bool)
            and (isinstance(value, Rational) or isfinite(value)) and value > 0)


def equivalent_pulse(bpm, factor=2):
    """Return the half, original or double pulse without rounding the BPM."""
    if not _valid_tempo(bpm) or not _valid_tempo(factor) or factor not in (0.5, 1, 2):
        raise ValueError("Invalid tempo or factor")
    result = bpm / 2 if factor == 0.5 else bpm * int(factor)
    if not _valid_tempo(result):
        raise ValueError("Tempo outside the supported range")
    return result


def clave_32(ppq=480):
    """Return absolute tick positions for a two-bar 3–2 son clave."""
    if not _integer(ppq) or ppq <= 0:
        raise ValueError("Invalid resolution")
    return [round(int(ppq) * x) for x in (0, Fraction(3, 2), 3, 5, 6)]


def chord_notes(root, quality="m7"):
    """Return a seventh chord only when all pitches fit in MIDI range 0–127."""
    intervals = {"m7": (0, 3, 7, 10), "maj7": (0, 4, 7, 11),
                 "7": (0, 4, 7, 10), "m7b5": (0, 3, 6, 10)}
    if not isinstance(quality, str) or quality not in intervals or not _integer(root):
        raise ValueError("Invalid root or quality")
    if not 0 <= root <= 127 - intervals[quality][-1]:
        raise ValueError("Chord outside MIDI range")
    return [int(root) + i for i in intervals[quality]]
