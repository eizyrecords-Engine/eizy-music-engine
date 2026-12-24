import unittest
from eizy_music_engine import rescale_ticks, equivalent_pulse, clave_32, chord_notes
class EngineTests(unittest.TestCase):
    def test_resolution(self):
        self.assertEqual(rescale_ticks(480,480,960),960)
    def test_pulse(self):
        self.assertEqual(equivalent_pulse(82),164)
    def test_clave(self):
        self.assertEqual(clave_32(),[0,720,1440,2400,2880])
    def test_chord(self):
        self.assertEqual(chord_notes(60,"m7"),[60,63,67,70])
    def test_invalid(self):
        with self.assertRaises(ValueError):
            equivalent_pulse(0)
