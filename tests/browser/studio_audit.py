"""Read-only diagnostics for Studio. Reports never contain DOM text or audio."""
import json
import os
from pathlib import Path

WIDTHS = (320, 390, 741, 768, 1024, 1440)
PANELS = ("analysis", "notes", "stems", "backing")
# Use stable identifiers and fixed recommendations instead of raw page content.
RULES = {
    "layout": "Revisa .transport y .panel en studio.css. Hay controles fuera del área disponible.",
    "panel": "Comprueba data-tab, aria-controls y el panel visible en index.html y studio.js.",
    "labels": "Asigna un nombre accesible a cada botón y control de formulario visible.",
    "ids": "Revisa los identificadores duplicados y los destinos de label en index.html.",
    "load": "Comprueba los recursos locales, los errores de JavaScript y la carga de la demo.",
    "outside": "Revisa el origen de los recursos. La prueba solo permite el servidor local.",
    "keyboard": "Comprueba que la guía se abre con Enter, se cierra con Escape y devuelve el foco.",
}

# Check clipped containers as well as the page. The note and chord strips
# scroll intentionally, so their own scrollWidth is not a failure.
MEASURE = """panel => {
  const ids = [...document.querySelectorAll('[id]')].map(el => el.id)
  const tab = document.querySelector('nav [aria-pressed=true]')
  const open = document.querySelectorAll('.tab:not([hidden])')
  const boxes = [document.documentElement, ...document.querySelectorAll(
    '.transport,.inspector,.lab,.session,header,.tab:not([hidden])')]
  return {
    layout: Math.max(0, ...boxes.map(el => el.scrollWidth - el.clientWidth)),
    panel: Number(open.length !== 1 || open[0].id !== panel ||
      tab?.dataset.tab !== panel || tab?.getAttribute('aria-controls') !== panel ||
      document.querySelectorAll('nav [aria-pressed=true]').length !== 1),
    ids: ids.length - new Set(ids).size +
      [...document.querySelectorAll('label[for]')].filter(el => !el.control).length
  }
}"""


def findings(snapshot, width, panel):
    """Report counts or pixels. Allow a pixel for fractional CSS dimensions."""
    return [{"rule": key, "width": width, "panel": panel, "value": value}
            for key, value in snapshot.items() if value > (1 if key == "layout" else 0)]


def report(problems, views):
    """Provide machine-readable output and one action per failed rule in CI."""
    failed = sorted({p["rule"] for p in problems})
    summary = ["## EIZY Studio · Diagnóstico web", "",
               f"Vistas evaluadas: {views}. Reglas con fallos: {len(failed)}.", ""]
    for key in failed:
        examples = [p for p in problems if p["rule"] == key]
        worst = max(examples, key=lambda p: p["value"])
        unit = " px" if key == "layout" else ""
        summary.append(f"- **{key}** · {RULES[key]} "
                       f"({worst['panel']}, {worst['width']} px, valor {worst['value']}{unit}).")
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with Path(target).open("a", encoding="utf-8") as output:
            output.write("\n".join(summary) + "\n")
    print(json.dumps({"ok": not failed, "views": views, "findings": problems,
                      "actions": {k: RULES[k] for k in failed}}, ensure_ascii=False))
    if failed:
        raise AssertionError("\n".join(summary))


def audit(browser, url):
    from playwright.sync_api import Error as BrowserError

    page = browser.new_page(service_workers="block")
    page.set_default_timeout(5000)
    problems = []
    views = 0
    width, panel = WIDTHS[0], "inicio"

    def flag(rule):
        problems.extend(findings({rule: 1}, width, panel))

    def local_only(route):
        if route.request.url.startswith(url):
            route.continue_()
        else:
            flag("outside")
            route.abort()

    page.route("**/*", local_only)
    page.on("pageerror", lambda error: flag("load"))
    page.on("response", lambda r: flag("load") if r.status >= 400 else None)
    page.on("requestfailed", lambda r: flag("load") if r.url.startswith(url) else None)
    try:
        page.set_viewport_size({"width": width, "height": 844})
        page.goto(url)
        try:
            page.locator("#help").press("Enter")
            page.locator("#guide[open]").wait_for()
            page.keyboard.press("Escape")
            page.locator("#help:focus").wait_for()
        except BrowserError:
            flag("keyboard")
        page.locator("#demo").click()
        page.locator("#busy").wait_for(state="hidden", timeout=15000)
        if page.locator("#count").text_content() != "1" or page.locator("#notice").is_visible():
            flag("load")

        for width in WIDTHS:
            page.set_viewport_size({"width": width, "height": 844})
            for panel in PANELS:
                button = page.locator(f'nav [data-tab="{panel}"]')
                if button.count() != 1 or not button.is_visible() or not button.is_enabled():
                    flag("panel")
                    continue
                button.click()
                snapshot = page.evaluate(MEASURE, panel)
                snapshot["labels"] = sum(page.get_by_role(role, name="", exact=True).count()
                                         for role in ("button", "slider", "textbox", "spinbutton",
                                                      "combobox", "radio"))
                problems.extend(findings(snapshot, width, panel))
                views += 1
    except BrowserError:
        flag("load")
    finally:
        page.close()
    report(problems, views)
