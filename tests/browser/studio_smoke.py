"""Run on a clean CI runner with Playwright's Chromium. No external audio."""
import argparse
import contextlib
import os
import re
import subprocess
import sys
import tempfile
import threading
import wave
import xml.etree.ElementTree as ET
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from studio_audit import audit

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

    def set_number(selector, value):
        select(selector).fill(value)
        select(selector).press("Tab")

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

    # Moving an analyzed track updates both marker labels and seek targets.
    set_number("#offset", "20")
    select("#chords button").first.click()
    expect(select("#time")).to_have_text("00:20.0")
    expect(select("#chords small").first).to_have_text("00:20.0")
    expect(select("#chords button").first).to_have_class("active")
    set_number("#offset", "0")
    expect(select("#time")).to_have_text(select("#length").inner_text().removeprefix("/ "))
    select("#home").click()

    set_number("#bpm", "200")
    select("#double").click()
    expect(select("#bpm")).to_have_value("400")
    expect(select("#double")).to_be_disabled()
    set_number("#bpm", "30")
    expect(select("#half")).to_be_disabled()
    set_number("#bpm", "165")
    select("#half").click()
    expect(select("#bpm")).to_have_value("82.5")
    select("#double").click()
    expect(select("#bpm")).to_have_value("165")
    select("#half").click()

    original = get("#soloWav", "take.wav")
    with wave.open(str(original)) as f:
        length = f.getnframes() / f.getframerate()
        assert 16.3 < length < 16.7
    select("#files").set_input_files(original)
    ready()
    expect(select("#count")).to_have_text("2")
    for index in (0, 1):
        for control in (".mute", ".solo", ".remove", ".name", ".mix input"):
            expect(select(".track").nth(index).locator(control).first).to_have_accessible_name(
                re.compile(f"Pista {index + 1} · "))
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
    note = select("#detected button").first
    note.click()
    before = select("#time").inner_text()
    set_number("#offset", "2")
    note.click()
    after = select("#time").inner_text()
    expect(note.locator("small")).to_have_text(after)
    assert round(10 * float(after[3:])) - round(10 * float(before[3:])) == 20
    set_number("#offset", "0")
    midi = get("#midi", "take.mid").read_bytes()
    assert midi.startswith(b"MThd")
    tempo = midi.index(bytes([255, 81, 3])) + 3
    assert int.from_bytes(midi[tempo:tempo + 3], "big") == round(60_000_000 / 82.5)
    score = ET.parse(get("#xml", "score.musicxml")).getroot()
    assert score.tag == "score-partwise"
    assert score.find(".//sound").get("tempo") == "82.5"
    select("[data-tab=stems]").click()
    expect(select("#separate")).to_be_disabled()
    select("[data-tab=analysis]").click()
    project = get("#save", "project.eizy")
    broken = dest / "truncated.eizy"
    broken.write_bytes(project.read_bytes()[:-1])
    select("#project").set_input_files(broken)
    expect(select("#notice")).to_contain_text("Sesión EIZY dañada")
    expect(select("#count")).to_have_text("2")
    expect(select("#midi")).to_be_enabled()

    select("#project").set_input_files(project)
    ready()
    expect(select("#count")).to_have_text("2")
    expect(select("#bpm")).to_have_value("82.5")
    assert get("#soloWav", "restored.wav").read_bytes() == original.read_bytes()
    select(".name").nth(1).click()
    expect(select("#offset")).to_have_value("0.25")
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
    expect(select("#time")).to_have_text(re.compile(r"^00:0[1-9]\."))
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


def check_practice(browser, url):
    page = browser.new_page(viewport={"width": 390, "height": 844})
    # The fake-device flag grants prompts automatically. Simulate a host
    # that explicitly disallows microphone access for this page instead.
    def deny_microphone(route):
        response = route.fetch()
        headers = {**response.headers, "permissions-policy": "microphone=(), camera=()"}
        route.fulfill(response=response, headers=headers)

    page.route(url, deny_microphone)
    page.goto(url)
    select = page.locator
    select("#record").click()
    expect(select("#notice")).to_contain_text("permiso")
    expect(select("#record")).to_be_enabled()
    expect(select("#count")).to_have_text("0")

    # Auto-fit uses 82.5 / 120 = 0.6875, between two speed slider steps.
    select("#demo").click()
    expect(select("#tempo")).to_have_text("120 BPM")
    select("#bpm").fill("82.5")
    select("#bpm").press("Tab")
    select("[data-tab=backing]").click()
    page.once("dialog", lambda dialog: dialog.accept())
    select("#backDemo").click()
    expect(select("#count")).to_have_text("2", timeout=15000)
    expect(select("#busy")).to_be_hidden()
    duration = select("#length").text_content()
    select("input[value='432']").check()
    select("#apply").click()
    expect(select("#busy")).to_be_hidden(timeout=15000)
    expect(select("#notice")).to_be_hidden()
    expect(select("#length")).to_have_text(duration)
    expect(select("#speedText")).to_have_text("0.6875×")
    page.close()
    print("Microphone denial and tempo-matched backing at 432 Hz passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--audit-only", action="store_true", help="Check Studio UI and print JSON")
    args = parser.parse_args()
    with local_app() as url, tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        mic = Path(tmp) / "virtual-mic.wav"
        flags = []
        if not args.audit_only:
            subprocess.run(["ffmpeg", "-v", "error", "-i", str(ROOT / "studio/demo.mp3"),
                            "-ar", "44100", "-ac", "1", str(mic)], check=True)
            flags = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                     "--use-file-for-fake-audio-capture=" + str(mic)]
        chrome = p.chromium.launch(executable_path=os.getenv("STUDIO_CHROME"), args=flags)
        try:
            audit(chrome, url)
            if not args.audit_only:
                smoke(chrome, url, Path(tmp))
                check_practice(chrome, url)
        finally:
            chrome.close()
