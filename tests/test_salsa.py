"""Local-only salsa pack activation, with or without the optional recordings."""
import os
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path

import start_studio as studio


class SalsaTests(unittest.TestCase):
    def setUp(self):
        self.server = studio.ThreadingHTTPServer(("127.0.0.1", 0), studio.Handler)
        thread = threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def get(self, path):
        conn = HTTPConnection(*self.server.server_address, timeout=5)
        conn.request("GET", path)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res.status, data

    def test_default_and_incomplete_packs_use_practice_percussion(self):
        for folder in (None, studio.ROOT / "tests"):
            self.server.salsa = studio.salsa_pack(folder)
            self.assertEqual(self.server.salsa, {})
            status, page = self.get("/")
            self.assertEqual(status, 200)
            self.assertNotIn(b'eizy-salsa-loops', page)
            self.assertIn(b'<select id="h-clave">', page)
            self.assertIn(b'value="son23"', page)
            self.assertIn(b'value="son32"', page)
            self.assertEqual(self.get("/salsa-1.mp3")[0], 404)
        self.assertFalse(studio.valid_loop(b"Xing", 145986))
        self.assertFalse(studio.valid_loop(bytes(1024), 145986))

    def test_public_build_does_not_include_recordings(self):
        assets = (studio.ROOT / "web" / "assets.txt").read_text().splitlines()
        salsa = {name for name in assets if name.startswith("salsa")}
        self.assertEqual(salsa, {"salsa.js", "salsa.css", "salsa-mixer.js", "salsa-time.js", "salsa-bank.js"})
        self.assertEqual(salsa, {name for name in studio.ASSETS if name.startswith("salsa")})
        for name in salsa:
            self.assertEqual(self.get("/" + name)[0], 200)

    @unittest.skipUnless(os.getenv("EIZY_SALSA_DIR"), "optional local salsa pack")
    def test_complete_pack_is_served_only_from_the_allowlist(self):
        self.server.salsa = studio.salsa_pack(Path(os.environ["EIZY_SALSA_DIR"]))
        self.assertEqual(len(self.server.salsa), 73)
        self.assertIn(b'<meta name="eizy-salsa-loops" content="local">', self.get("/")[1])
        self.assertEqual(self.get("/salsa-1.mp3"), (200, self.server.salsa["salsa-1.mp3"]))
        self.assertEqual(self.get("/salsa-2.mp3")[0], 404)
        self.assertEqual(self.get("/salsa-1.wav")[0], 404)
        self.assertEqual(self.get("/../salsa-1.mp3")[0], 404)
        self.assertFalse(studio.valid_loop(self.server.salsa["salsa-1.mp3"][:-1], 218227))
