"""Offline integration tests. Real HTTP transport, no model downloads."""
import io
import json
import threading
import unittest
import wave
from http.client import HTTPConnection
from unittest.mock import patch

import start_studio as studio


def silence():
    data = io.BytesIO()
    with wave.open(data, "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", ""))
        f.writeframes(bytes(8820))
    return data.getvalue()


class StudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = studio.ThreadingHTTPServer(("127.0.0.1", 0), studio.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def setUp(self):
        self.server.engines = {}

    def request(self, path, body=None, **headers):
        conn = HTTPConnection(*self.server.server_address, timeout=5)
        if body is not None:
            headers.setdefault("Content-Type", "audio/wav")
            headers.setdefault("Origin", "http://127.0.0.1:" + str(self.server.server_port))
            headers.setdefault("X-Eizy", "studio")
        conn.request("POST" if body is not None else "GET", path, body, headers)
        response = conn.getresponse()
        data = response.read()
        conn.close()
        # The last byte can arrive before the server has finished cleaning
        # its temporary files. Synchronize with the end of the request.
        if body is not None:
            self.assertTrue(studio.JOB.acquire(timeout=3), "The worker didn't release its lock")
            studio.JOB.release()
        self.assertEqual(int(response.getheader("Content-Length")), len(data))
        return response.status, data

    def test_home_and_every_asset(self):
        self.assertIn(b"EIZY Studio", self.request("/")[1])
        for asset in studio.ASSETS:
            with self.subTest(asset):
                status, body = self.request("/" + asset)
                self.assertEqual(status, 200)
                self.assertTrue(body)

    def test_models_are_opt_in(self):
        status, data = self.request("/api/capabilities")
        self.assertEqual(status, 200)
        self.assertFalse(any(json.loads(data).values()))
        self.assertEqual(self.request("/api/process?model=basic", silence())[0], 503)

    def test_invalid_recording(self):
        self.server.engines = {"basic": "unused"}
        self.assertEqual(self.request("/api/process?model=basic", bytes(72))[0], 400)

    def test_basic_pitch_transport_and_cleanup(self):
        self.server.engines = {"basic": "unused"}
        with patch.object(studio, "process", return_value=b"[]") as run:
            status, body = self.request("/api/process?model=basic", silence())
        self.assertEqual((status, body), (200, b"[]"))
        self.assertFalse(run.call_args.args[-1].exists())

    def test_stem_stream(self):
        self.server.engines = {"sam": "unused"}

        def stub(exe, model, target, folder):
            self.assertEqual((model, target), ("custom", "alto saxophone"))
            return {"Saxo": folder / "input.wav", "Resto": folder / "input.wav"}

        with patch.object(studio, "process", side_effect=stub):
            status, body = self.request("/api/process?model=custom&target=alto+saxophone", silence())
        self.assertEqual(status, 200)
        self.assertEqual(body.count(b"RIFF"), 2)
        self.assertIn(b'name="Saxo"', body)

    def test_worker_failure_does_not_lock_session(self):
        self.server.engines = {"demucs": "unused"}
        with patch.object(studio, "process", side_effect=ValueError("unavailable")):
            self.assertEqual(self.request("/api/process?model=six", silence())[0], 500)
        self.assertFalse(studio.JOB.locked())
