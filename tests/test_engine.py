import unittest
from decimal import Decimal
from fractions import Fraction

from eizy_music_engine import chord_notes, clave_32, equivalent_pulse, rescale_ticks


class EngineTests(unittest.TestCase):
    def test_resolution(self):
        self.assertEqual(rescale_ticks(480, 480, 960), 960)

    def test_resolution_rounds_absolute_positions_once(self):
        self.assertEqual(rescale_ticks(0, 960, 480), 0)
        self.assertEqual(rescale_ticks(1, 960, 480), 0)
        self.assertEqual(rescale_ticks(3, 960, 480), 2)
        ticks = 2**54 + 1
        self.assertEqual(rescale_ticks(ticks, 3, 6), 2 * ticks)

    def test_invalid_ticks_and_resolutions(self):
        for value in (-1, False, True, 1.5, "480", None):
            with self.subTest(value=value), self.assertRaises(ValueError):
                rescale_ticks(value, 480, 960)
        for ppq in (0, -1, True, 1.5, None):
            for fn, args in ((rescale_ticks, (1, ppq, 960)),
                             (rescale_ticks, (1, 480, ppq)), (clave_32, (ppq,))):
                with self.subTest(fn=fn, args=args), self.assertRaises(ValueError):
                    fn(*args)

    def test_pulse(self):
        self.assertEqual(equivalent_pulse(82), 164)
        self.assertEqual(equivalent_pulse(165, 0.5), 82.5)
        self.assertEqual(equivalent_pulse(Fraction(165, 2)), 165)
        self.assertEqual(equivalent_pulse(Decimal("165.5"), 0.5), Decimal("82.75"))

    def test_invalid_pulse(self):
        for bpm in (0, -1, True, None, "120", float("nan"), float("inf"), 1e308):
            with self.subTest(bpm=bpm), self.assertRaises(ValueError):
                equivalent_pulse(bpm)
        for factor in (True, 0, 3, "2"):
            with self.subTest(factor=factor), self.assertRaises(ValueError):
                equivalent_pulse(120, factor)

    def test_clave(self):
        self.assertEqual(clave_32(), [0, 720, 1440, 2400, 2880])
        for ppq in (1, 3, 97, 960):
            with self.subTest(ppq=ppq):
                self.assertEqual(clave_32(ppq), [rescale_ticks(t, 480, ppq) for t in clave_32()])

    def test_chord(self):
        self.assertEqual(chord_notes(60, "m7"), [60, 63, 67, 70])

    def test_highest_root_depends_on_seventh(self):
        for quality, root in (("m7", 117), ("7", 117), ("m7b5", 117), ("maj7", 116)):
            with self.subTest(quality=quality):
                self.assertEqual(chord_notes(root, quality)[-1], 127)
                with self.assertRaises(ValueError):
                    chord_notes(root + 1, quality)

    def test_invalid_chord(self):
        for root, quality in ((True, "7"), (-1, "m7"), (60, "unknown"), (60, [])):
            with self.subTest(root=root, quality=quality), self.assertRaises(ValueError):
                chord_notes(root, quality)
