"""End-to-end EIZY Harmony smoke test using only an elementary scale study."""
import io
import os
import re
import tempfile
import wave
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from studio_smoke import local_app


def printed_exercise():
    """Two identical elementary scales, with a searchable chord layer."""
    ops = ["1 w", "0 g"]
    for j in range(5):
        ops.append(f"40 {380+j*10} m 560 {380+j*10} l S")
    for x in (40, 304, 560):
        ops.append(f"{x} 380 m {x} 420 l S")
    for x, label in [(100, "Cmaj7"), (333, "G7")]:
        ops.append(f"BT /F 17 Tf {x} 447 Td ({label}) Tj ET")
    for i in range(8):
        x, y = 107+59*i, 370+5*i
        stem = x+(5.5 if i < 6 else -5.5)
        if not i:
            ops.append(f"{x-11} {y} m {x+11} {y} l S")
        ops.append(f"1.35 w {stem} {y} m {stem} {y+(34 if i < 6 else -34)} l S")
        ops.append(f"q .93 .375 -.375 .93 {x} {y} cm 6 0 m 6 6 -6 6 -6 0 c -6 -6 6 -6 6 0 c f Q")
    stream = "\n".join(ops)
    body = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F 5 0 R >> >> /Contents 6 0 R >>"
    objects = ["<< /Type /Catalog /Pages 2 0 R >>",
               "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>", body, body,
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream"]
    out, table = "%PDF-1.4\n", "xref\n0 7\n0000000000 65535 f \n"
    for i, raw in enumerate(objects, 1):
        table += f"{len(out):010d} 00000 n \n"
        out += f"{i} 0 obj\n{raw}\nendobj\n"
    return (out + table + f"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{len(out)}\n%%EOF").encode("ascii")


def scan_pdf(browser, url):
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url+"#harmony")
    find = page.locator
    # One click opens the file picker. Both pages must reach the original
    # score without a page-selection prompt or a mandatory note editor.
    with page.expect_file_chooser() as picker:
        find("#h-scan").click()
    picker.value.set_files({"name": "Lectura.pdf", "mimeType": "application/pdf", "buffer": printed_exercise()})
    expect(find("#h-origin")).to_contain_text("4 acordes", timeout=25000)
    expect(find("#h-photo")).to_be_hidden()
    expect(find("#h-review")).to_be_hidden()
    expect(find("#h-notes>div")).to_have_count(0)
    expect(find("#h-incomplete")).to_be_hidden()
    expect(find("#h-a")).to_have_attribute("aria-pressed", "true")
    expect(find("#h-groove")).to_have_value("none")
    expect(find("#h-message")).to_contain_text("16 ataques")
    expect(find("#h-cells button")).to_have_text(["Cmaj7", "G7"] * 2)

    # Local banks must also be available right after scanning, before
    # enabling a generated accompaniment or switching to the arrangement.
    wave_bytes, archive = io.BytesIO(), io.BytesIO()
    with wave.open(wave_bytes, "wb") as wav:
        wav.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
        wav.writeframes(bytes(8820))
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("Prueba.sfz", "<region> key=60 sample=wav/C4.wav")
        z.writestr("wav/C4.wav", wave_bytes.getvalue())
    find("#h-profile").click()
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="Cargar ZIP · Saxo alto").click()
    picker.value.set_files({"name": "Prueba.zip", "mimeType": "application/zip", "buffer": archive.getvalue()})
    expect(find("#h-bank-list")).to_contain_text("Prueba · 1 WAV")
    page.get_by_role("button", name="Probar · Saxo alto").click()
    page.get_by_role("button", name="Quitar · Saxo alto").click()
    expect(find("#h-bank-message")).to_contain_text("restaurado")
    find("#h-personal button[aria-label='Cerrar']").click()
    expect(find("#h-a")).to_have_attribute("aria-pressed", "true")

    def backing(voices, bass):
        expect(find("#h-a")).to_have_attribute("aria-pressed", "true")
        for button, name, enabled in (("#h-addVoices", "Voicings", voices), ("#h-addBass", "Bajo", bass)):
            expect(find(button)).to_have_attribute("aria-pressed", str(enabled).lower())
            strip = find(f"#h-channels [aria-label='Silenciar {name}']")
            if enabled:
                expect(strip).to_be_visible()
            else:
                expect(strip).to_be_hidden()

    backing(False, False)
    find("#h-addVoices").click()
    backing(True, False)
    find("#h-addBass").click()
    backing(True, True)
    find("#h-addVoices").click()
    backing(False, True)
    find("#h-a").click()
    backing(False, False)

    # The optional editor is created only on explicit request.
    find("#h-base-score").click()
    expect(find("#h-reference-tabs button")).to_have_count(2)
    find("#h-revise").click()
    expect(find("#h-review")).to_be_visible()
    expect(find("#h-notes>div")).to_have_count(16)
    find("#h-chart-tab").click()
    names = find("#h-chart-items>div input:first-child").evaluate_all("xs=>xs.map(x=>x.value)")
    assert names == ["Cmaj7", "G7"] * 2, names
    find("#h-apply").click()
    expect(find("#h-review")).to_be_hidden()
    find("#h-b").click()
    expect(find("#h-b")).to_have_attribute("aria-pressed", "true")
    expect(find("#h-additions")).to_be_hidden()
    find("#h-a").click()
    find("#h-addBass").click()
    backing(False, True)
    expect(find("#saveState")).to_have_text("Guardado aquí")
    find("#libraryTab").click()
    expect(find("#h-shelf-items article")).to_have_count(1)
    page.reload()
    find("#libraryTab").click()
    find("#h-shelf-items article button").first.click()
    expect(find("#h-origin")).to_contain_text("4 acordes")
    backing(False, True)
    expect(find("#h-base-score")).to_be_hidden()
    expect(find("#h-correct")).to_be_visible()
    assert not errors, errors
    page.close()
    print("Automatic two-page PDF, optional backing and editing, A/B and private save/restore passed.")


def smoke(browser, url, dest):
    page = browser.new_page(viewport={"width": 1440, "height": 940})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.goto(url)
    find = page.locator

    def save(button, name):
        with page.expect_download() as event:
            find(button).click()
        target = dest / name
        event.value.save_as(target)
        return target

    find("#harmonyTab").click()
    expect(find("#mixWorkspace")).to_be_hidden()
    expect(find("#h-staff svg")).to_have_count(4)
    expect(find("#h-styles button")).to_have_count(7)
    page.screenshot(path="studio-harmony.png", full_page=True)
    find("#h-guide").click()
    expect(find("#h-deck strong")).to_have_count(4)
    expect(find("#h-rhythm-info")).to_contain_text("Cuenta")
    find("#h-practice").click()
    expect(find("#h-play")).to_have_attribute("aria-label", "Pausar")
    expect(find("#h-play")).to_have_attribute("aria-label", "Reproducir", timeout=9000)
    expect(find("#h-position")).to_have_text("001.01")
    find("#h-a").click()
    original = save("#h-out", "study.musicxml")
    xml = ET.parse(original)
    assert len(xml.findall("part")) == 3
    assert len(xml.findall("part[1]/measure/harmony")) == 4
    for part in xml.findall("part"):
        for bar in part.findall("measure"):
            assert sum(int(n.findtext("duration")) for n in bar.findall("note")
                       if n.find("chord") is None) == 1920
    versions = set()
    for i in range(7):
        find(f"#h-style-{i}").click()
        expect(find("#h-b")).to_have_attribute("aria-pressed", "true")
        result = ET.parse(save("#h-out", f"take{i}.musicxml"))
        assert ET.tostring(result.find("part[1]/measure/note")) == ET.tostring(xml.find("part[1]/measure/note"))
        versions.add(ET.tostring(result.find("part[2]")) + ET.tostring(result.find("part[3]")))
    assert len(versions) == 7
    # Round trip via a compressed partwise score. Choose another part and return.
    mxl = dest / "study.mxl"
    with zipfile.ZipFile(mxl, "w", zipfile.ZIP_DEFLATED) as f:
        f.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>')
        f.write(original, "score.xml")
    find("#h-file").set_input_files(mxl)
    expect(find("#h-part option")).to_have_count(3)
    find("#h-part").select_option("2")
    bass_notes = xml.findall("part[3]/measure/note[pitch]")
    assert len(bass_notes) > 4  # Walking bass now moves inside the bar.
    expect(find("#h-message")).to_contain_text(f"{len(bass_notes)} ataques")
    find("#h-part").select_option("0")
    expect(find("#h-message")).to_contain_text("17 ataques")
    find("#h-a").click()
    find("#h-cells button").nth(1).click()
    expect(find("#h-position")).to_have_text("002.01")
    find("#h-edit").click()
    find("#h-name").fill("Emaj7")
    find("#h-form .primary").click()
    expect(find("#h-symbol")).to_have_text("Emaj7")
    find("#h-b").click()
    expect(find("#h-current")).to_have_text("A · Emaj7")
    find("#h-instrument").select_option("sax")
    find("#h-groove").select_option("timba")
    find("#h-clave").select_option("rumba23")
    find("#h-swing").select_option("67")
    find("#h-bpm").fill("200")
    find("#h-oct").click()
    find("#h-play").click()
    expect(find("#h-position")).not_to_have_text("002.01")
    find("#h-a").click()
    expect(find("#h-play")).to_have_attribute("aria-label", "Pausar")
    expect(find("#h-position")).not_to_have_text("001.01")
    find("#h-play").click()
    find("#h-b").click()
    find("#h-home").click()
    find("[aria-label='Silenciar Melodía']").click()
    for width in (1024, 780, 320, 390):
        page.set_viewport_size({"width": width, "height": 844})
        expect(find("#h-mobile-style")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    find("#h-mobile-style").select_option("4")
    page.screenshot(path="studio-harmony-mobile.png", full_page=True)
    find("#h-send").click()
    expect(find("#count")).to_have_text("4")
    expect(find("#bpm")).to_have_value("200")
    expect(find(".mute").first).to_have_attribute("aria-pressed", "true")
    expect(find(".name").first).to_contain_text("Saxo alto")
    expect(find("#source")).to_have_value("432")
    path = save("#save", "mix.eizy")
    find("#project").set_input_files(path)
    expect(find("#busy")).to_be_hidden()
    expect(find("#count")).to_have_text("4")
    with wave.open(str(save("#export", "mix.wav"))) as wav:
        assert abs(wav.getnframes() / wav.getframerate() - 4.8) < .01
        assert any(wav.readframes(44100))
    expect(find("#notice")).to_be_hidden()
    find(".name").nth(2).click()
    find("[data-tab=notes]").click()
    find("#transcribe").click()
    expect(find("#toHarmony")).to_be_enabled()
    midi = save("#midi", "take.mid")
    find("#toHarmony").click()
    expect(find("#h-message")).to_contain_text("estimado")
    find("#h-file").set_input_files(midi)
    expect(find("#h-title")).to_have_text("take")
    find("#h-groove").select_option("none")
    find("#h-send").click()
    expect(find("#count")).to_have_text("7")
    expect(find("#notice")).to_be_hidden()
    find("#harmonyTab").click()
    find("#h-file").set_input_files({"name": "bad.xml", "mimeType": "application/xml", "buffer": b"<invalid/>"})
    expect(find("#notice")).to_have_text(re.compile(".+"))
    expect(find("#h-title")).to_have_text("take")
    assert not errors, errors
    page.close()
    print("Seven arrangements, notation, MXL/MIDI, A/B, mobile, playback and multitrack save/restore passed.")


if __name__ == "__main__":
    with local_app() as url, tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("STUDIO_CHROME"))
        try:
            smoke(browser, url, Path(tmp))
            scan_pdf(browser, url)
        finally:
            browser.close()
