"""Run on a clean CI runner with Playwright's Chromium. No external audio."""
import contextlib
import os
import subprocess
import sys
import tempfile
import threading
import wave
import xml.etree.ElementTree as ET
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from start_studio import Handler, ThreadingHTTPServer  # noqa: E402


@contextlib.contextmanager
def local_app():
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.engines = {}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def smoke(browser, url, dest):
    page = browser.new_page(viewport={"width": 1400, "height": 920})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)
    page.goto(url)
    select = page.locator

    def ready():
        expect(select("#busy")).to_be_hidden()
        expect(select("#notice")).to_be_hidden(timeout=1000)

    def get(selector, name):
        with page.expect_download() as event:
            select(selector).click()
        path = dest / name
        event.value.save_as(path)
        assert path.stat().st_size > 32
        return path

    page.screenshot(path="studio-empty.png", full_page=True)
    select("#demo").click()
    ready()
    expect(select("#tempo")).to_have_text("120 BPM")
    expect(select("#count")).to_have_text("1")
    select("#play").click()
    expect(select("#time")).not_to_have_text("00:00.0")
    select("#play").click()
    select("#home").click()
    select("#half").click()
    expect(select("#bpm")).to_have_value("60")
    select("#double").click()
    expect(select("#bpm")).to_have_value("120")

    original = get("#soloWav", "take.wav")
    with wave.open(str(original)) as f:
        length = f.getnframes() / f.getframerate()
        assert 16.3 < length < 16.7
    select("#files").set_input_files(original)
    ready()
    expect(select("#count")).to_have_text("2")
    select(".mute").first.click()
    select("#offset").fill("0.25")
    select("#offset").press("Tab")
    select("#speed").press("ArrowRight")
    select("#pitch").press("ArrowUp")
    select("input[value='444']").check()
    select("#apply").click()
    ready()
    select("#analyze").click()
    ready()
    page.screenshot(path="studio-mix.png", full_page=True)
    mix = get("#export", "mix.wav")
    with wave.open(str(mix)) as f:
        assert f.getnchannels() == 2
        assert abs(f.getnframes() / f.getframerate() - (length / 1.01 + .25)) < .01
        assert not any(f.readframes(8000))
        assert any(f.readframes(44000))

    select("[data-tab=notes]").click()
    select(".name").first.click()
    select("#transcribe").click()
    ready()
    expect(select("#midi")).to_be_enabled()
    assert get("#midi", "take.mid").read_bytes().startswith(b"MThd")
    assert ET.parse(get("#xml", "score.musicxml")).getroot().tag == "score-partwise"
    select("[data-tab=stems]").click()
    expect(select("#separate")).to_be_disabled()
    select("[data-tab=analysis]").click()
    project = get("#save", "project.eizy")
    select("#project").set_input_files(project)
    ready()
    expect(select("#count")).to_have_text("2")
    select(".name").nth(1).click()
    expect(select("#speedText")).to_have_text("1.01×")
    expect(select("#pitchText")).to_have_text("+1 st")
    expect(select("input[value='444']")).to_be_checked()
    page.set_viewport_size({"width": 390, "height": 844})
    expect(select("#export")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.screenshot(path="studio-mobile.png", full_page=True)
    # Chromium is launched with a virtual input backed only by the bundled demo.
    select("#record").click()
    expect(select("#status")).to_contain_text("Grabando")
    page.wait_for_function("document.getElementById('time').textContent >= '00:01.0'")
    select("#record").click()
    expect(select("#count")).to_have_text("3")
    ready()
    recorded = get("#soloWav", "mic.wav")
    with wave.open(str(recorded)) as take:
        assert take.getnframes() >= 20000
        assert any(take.readframes(take.getnframes()))
    assert not errors, errors
    page.close()
    print("Studio mixing, playback, export, project restore and mobile layout passed.")


if __name__ == "__main__":
    with local_app() as url, tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        mic = Path(tmp) / "virtual-mic.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(ROOT / "studio/demo.mp3"),
                        "-ar", "44100", "-ac", "1", str(mic)], check=True)
        chrome = p.chromium.launch(
            executable_path=os.getenv("STUDIO_CHROME"),
            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                  "--use-file-for-fake-audio-capture=" + str(mic)],
        )
        try:
            smoke(chrome, url, Path(tmp))
        finally:
            chrome.close()
