# Contributing

Small, focused pull requests with tests are welcome. See the [community guide](docs/community.md). Keep private recordings, sessions, credentials, model files and commercial catalogues out of Git. Report expected and observed results, OS, browser and audio format. Use the bundled demo when possible.

## Tests

From the repository root, install the Python package in a virtual environment. For JavaScript tests use Node 22 or newer and FFmpeg on PATH. Browser tests use a separate temporary server and Playwright Chromium.

```sh
python -m pip install -e .
python -m unittest discover -s tests -v
node --test tests/studio.test.cjs
python -m pip install "playwright>=1.50,<2"
python -m playwright install chromium
python tests/browser/studio_smoke.py
```

For a read-only check of the layout, the keyboard path and control names, run `python tests/browser/studio_smoke.py --audit-only`. It writes JSON to stdout and fails on findings. The full browser suite also runs this check. See the [diagnostic guide](docs/diagnostico.md) for the fields and how to turn a failure into a regression test.

To use an existing Chromium installation, set `STUDIO_CHROME` to its executable path before running the browser test. The test uses a virtual microphone backed by the public demo and also checks the permission-denied path. It writes ignored screenshots in the repository root and discards temporary exports.

For a timing regression, try halving 165 BPM, exporting at 82.5 BPM and doubling back to 165. Check that the exported tempo follows the pulse, the original WAV stays unchanged and moving a track updates the seek positions of its chord and note markers.

Server tests use stub outputs for optional model jobs. When testing actual inference, record the model version, device, input length, run time and known issues. Do not commit weights or recordings. Check both a cold start and a second run with cached weights.

Before submitting UI changes, test a small screen, keyboard navigation, denial of microphone permission and a save/open round trip. For timing changes, distinguish a pulse display change from a change in playback duration.
