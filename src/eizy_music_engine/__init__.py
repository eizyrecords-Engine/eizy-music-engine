"""Music timing and harmony utilities."""
from fractions import Fraction

def rescale_ticks(ticks, source_ppq, target_ppq):
    if ticks < 0 or min(source_ppq, target_ppq) <= 0:
        raise ValueError("Invalid ticks or resolution")
    return round(Fraction(ticks * target_ppq, source_ppq))

def equivalent_pulse(bpm, factor=2):
    if bpm <= 0 or factor not in (0.5, 1, 2):
        raise ValueError("Invalid tempo or factor")
    return bpm * factor

def clave_32(ppq=480):
    if ppq <= 0:
        raise ValueError("Invalid resolution")
    return [round(ppq * x) for x in (0, Fraction(3,2), 3, 5, 6)]

def chord_notes(root, quality="m7"):
    intervals = {"m7": (0,3,7,10), "maj7": (0,4,7,11), "7": (0,4,7,10), "m7b5": (0,3,6,10)}
    if quality not in intervals or not isinstance(root,int) or not 0 <= root <= 116:
        raise ValueError("Invalid root or quality")
    return [root+i for i in intervals[quality]]
