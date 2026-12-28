# Contributing

Small, focused pull requests with tests are welcome. See the [community guide](docs/community.md). Keep private recordings, sessions, credentials, model files and commercial catalogues out of Git. Report expected and observed results, OS, browser and audio format. Use the bundled demo when possible.

## Tests

From the repository root, install the Python package in a virtual environment. For JavaScript tests use Node 22 or newer and FFmpeg on PATH. Browser tests use a separate temporary server and Playwright Chromium.

```sh
python -m pip install -e .
python -m unittest discover -s tests -v
node --test tests/*.test.cjs
python -m pip install "playwright>=1.50,<2"
python -m playwright install chromium
python tests/browser/studio_smoke.py
python tests/browser/harmony_smoke.py
```

Server tests use stub outputs for optional model jobs. When testing actual inference, record the model version, device, input length, run time and known issues. Do not commit weights or recordings. Check both a cold start and a second run with cached weights.

Before submitting UI changes, test a small screen, keyboard navigation, denial of microphone permission and a save/open round trip. For timing changes, distinguish a pulse display change from a change in playback duration.
