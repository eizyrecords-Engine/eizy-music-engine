"""Loopback-only server for EIZY Studio. No AI or network downloads by default."""

import argparse
import json
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import wave
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
ASSETS = {
    "harmony-signs.js": "text/javascript; charset=utf-8",
    "harmony-form.js": "text/javascript; charset=utf-8",
    "harmony-chord-staff.js": "text/javascript; charset=utf-8",
    "harmony-engraved.js": "text/javascript; charset=utf-8",
    "salsa-time.js": "text/javascript; charset=utf-8",
    "salsa-bank.js": "text/javascript; charset=utf-8",
    "salsa.js": "text/javascript; charset=utf-8",
    "salsa-mixer.js": "text/javascript; charset=utf-8",
    "salsa.css": "text/css; charset=utf-8",
    "harmony-symbols.js": "text/javascript; charset=utf-8",
    "harmony-chord-ocr.js": "text/javascript; charset=utf-8",
    "harmony-ties.js": "text/javascript; charset=utf-8",
    "harmony-reading.js": "text/javascript; charset=utf-8",
    "harmony-vector.js": "text/javascript; charset=utf-8",
    "harmony-midi.js": "text/javascript; charset=utf-8",
    "harmony-pdf.js": "text/javascript; charset=utf-8",
    "pdf.min.mjs": "text/javascript; charset=utf-8",
    "pdf.worker.min.mjs": "text/javascript; charset=utf-8",
    "PDF-LICENSE.txt": "text/plain; charset=utf-8",
    "harmony-comping.js": "text/javascript; charset=utf-8",
    "harmony-instruments.js": "text/javascript; charset=utf-8",
    "AUDIO-CREDITS.txt": "text/plain; charset=utf-8",
    "harmony-library.js": "text/javascript; charset=utf-8",
    "harmony-model.js": "text/javascript; charset=utf-8",
    "harmony-scan.js": "text/javascript; charset=utf-8",
    "eizy.css": "text/css; charset=utf-8",
    "DMSans_400Regular.woff": "font/woff",
    "DMSans_700Bold.woff": "font/woff",
    "Manrope_700Bold.woff": "font/woff",
    "LICENSE-manrope.txt": "text/plain",
    "LICENSE-dm-sans.txt": "text/plain",
    "piano.webp": "image/webp",
    "marca.svg": "image/svg+xml",
    "index.html": "text/html; charset=utf-8",
    "harmony.js": "text/javascript; charset=utf-8",
    "harmony-bank-zip.js": "text/javascript; charset=utf-8",
    "harmony-bank.js": "text/javascript; charset=utf-8",
    "harmony-audio.js": "text/javascript; charset=utf-8",
    "harmony-engine.js": "text/javascript; charset=utf-8",
    "harmony-import.js": "text/javascript; charset=utf-8",
    "harmony-score.js": "text/javascript; charset=utf-8",
    "bravura.woff2": "font/woff2",
    "Bravura-LICENSE.txt": "text/plain; charset=utf-8",
    "harmony.css": "text/css; charset=utf-8",
    "studio.js": "text/javascript; charset=utf-8",
    "dsp.js": "text/javascript; charset=utf-8",
    "formats.js": "text/javascript; charset=utf-8",
    "studio.css": "text/css; charset=utf-8",
    "chevron.svg": "image/svg+xml",
    "mark.svg": "image/svg+xml",
    "demo.mp3": "audio/mpeg",
}
ENGINES = {"basic": "basic_pitch", "demucs": "demucs", "sam": "sam_audio"}
MODELS = {"basic": "basic", "demucs": "demucs", "six": "demucs",
          "accordion": "sam", "saxophone": "sam", "custom": "sam"}
JOB = threading.Lock()
MAX_BYTES = 180 * 48000 * 4 + 44


def valid_loop(raw, frames):
    """Match the gapless length used by the 44.1 kHz mono salsa clock."""
    xing = max(raw.find(b"Xing"), raw.find(b"Info"))
    start = xing - 21  # MPEG-1 Layer III header + mono side information
    if (start < 0 or xing + 144 > len(raw) or raw[start:start + 2] != b"\xff\xfb"
            or raw[start + 2] & 12 or raw[start + 3] >> 6 != 3):
        return False
    flags = int.from_bytes(raw[xing + 4:xing + 8], "big")
    blocks = int.from_bytes(raw[xing + 8:xing + 12], "big")
    size = int.from_bytes(raw[xing + 12:xing + 16], "big")
    padding = int.from_bytes(raw[xing + 141:xing + 144], "big")
    return (flags == 15 and size == len(raw) - start
            and 1152 * blocks - (padding >> 12) - (padding & 4095) == frames)


def salsa_pack(folder):
    """Expose only a complete, explicitly selected pack. Never copy it into studio/."""
    if folder is None:
        return {}
    catalog = (ROOT / "studio" / "salsa-bank.js").read_text(encoding="utf-8")
    tracks = [json.loads(line.strip().rstrip(",")) for line in catalog.splitlines()
              if line.lstrip().startswith('{"id":')]
    files = {}
    try:
        for track in tracks:
            name = f"salsa-{track['id']}.mp3"
            path = folder / name
            if path.is_symlink() or not path.is_file():
                return {}
            with path.open("rb") as source:
                raw = source.read(1024 * 1024 + 1)
            if len(raw) > 1024 * 1024 or not valid_loop(raw, track["frames"]):
                return {}
            files[name] = raw
    except OSError:
        return {}
    return files if len(files) == 73 else {}


def available(python, module):
    """Check each optional environment without importing large ML frameworks."""
    try:
        result = subprocess.run(
            [python, "-I", "-c", "import importlib.util as u, sys; "
             "sys.exit(0 if u.find_spec(sys.argv[1]) else 1)", module],
            capture_output=True, timeout=10, check=False,
        )
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def valid_input(path):
    try:
        with wave.open(str(path), "rb") as f:
            frames = f.getnframes()
            return (f.getnchannels() in (1, 2) and f.getsampwidth() == 2
                    and f.getframerate() in (44100, 48000)
                    and 0 < frames <= 180 * f.getframerate()
                    and path.stat().st_size == frames * f.getnchannels() * 2 + 44)
    except (EOFError, wave.Error):
        return False


def process(python, model, target, folder):
    """Use isolated subprocesses so optional packages can live in separate venvs."""
    source = folder / "input.wav"
    if model in ("six", "demucs"):
        preset = "htdemucs_6s" if model == "six" else "htdemucs"
        command = [python, "-I", "-m", "demucs.separate", "-n", preset, "--clip-mode",
                   "clamp", "-o", str(folder), str(source)]
        dest = folder / preset / "input"
        names = {"Voz": "vocals", "Bajo": "bass", "Bateria": "drums", "Otros": "other"}
        if model == "six":
            names.update({"Piano": "piano", "Guitarra": "guitar"})
    else:
        command = [python, "-I", str(ROOT / "studio_ai.py"), model, target]
        dest = folder
        names = {{"accordion": "Acordeon", "saxophone": "Saxo"}.get(model, "Objetivo"):
                 "target", "Resto": "residual"}
    subprocess.run(command, cwd=folder, check=True, timeout=1200)
    if model == "basic":
        return (folder / "notes.json").read_bytes()
    files = {name: dest / (stem + ".wav") for name, stem in names.items()}
    if not all(f.is_file() and 44 < f.stat().st_size <= 128 * 1024**2 for f in files.values()):
        raise ValueError("Missing or unsupported model output")
    return files


class Handler(BaseHTTPRequestHandler):
    server_version = "EIZY Studio"

    def log_message(self, fmt, *args):
        # Avoid logging descriptive isolation prompts in URLs.
        pass

    def local(self, writing=False):
        hosts = {f"{name}:{self.server.server_port}" for name in ("localhost", "127.0.0.1")}
        host = self.headers.get("Host")
        return host in hosts and (not writing or (
            self.headers.get("Origin") == f"http://{host}"
            and self.headers.get("X-Eizy") == "studio"
        ))

    def headers_for(self, status, kind, length):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "worker-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.send_header("Permissions-Policy", "microphone=(self), camera=()")
        self.end_headers()

    def send(self, value, kind="application/json", status=200):
        if isinstance(value, dict):
            value = json.dumps(value).encode()
        self.headers_for(status, kind, len(value))
        self.wfile.write(value)

    def problem(self, message, code=400):
        self.send({"error": message}, status=code)

    def do_GET(self):
        if not self.local():
            return self.problem("Host no permitido.", 403)
        path = urlsplit(self.path).path.removeprefix("/") or "index.html"
        if path == "api/capabilities":
            return self.send({name: name in self.server.engines for name in ENGINES})
        loops = getattr(self.server, "salsa", {})
        if path in loops:
            return self.send(loops[path], "audio/mpeg")
        if path not in ASSETS:
            return self.problem("Recurso no disponible.", 404)
        body = (ROOT / "studio" / path).read_bytes()
        if path == "index.html" and loops:
            body = body.replace(b"</head>", b'<meta name="eizy-salsa-loops" content="local"></head>', 1)
        self.send(body, ASSETS[path])

    def send_stems(self, stems):
        boundary = "eizy-" + secrets.token_hex(16)
        parts = []
        for i, (key, file) in enumerate(stems.items()):
            header = (f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"; '
                      f'filename="stem{i}.wav"\r\nContent-Type: audio/wav\r\n\r\n').encode()
            parts.append((header, file))
        end = f"--{boundary}--\r\n".encode()
        length = len(end) + sum(len(h) + f.stat().st_size + 2 for h, f in parts)
        self.headers_for(200, "multipart/form-data; boundary=" + boundary, length)
        for header, file in parts:
            self.wfile.write(header)
            with file.open("rb") as src:
                shutil.copyfileobj(src, self.wfile)
            self.wfile.write(b"\r\n")
        self.wfile.write(end)

    def do_POST(self):
        url = urlsplit(self.path)
        if not self.local(writing=True) or url.path != "/api/process":
            return self.problem("Solo se permite el estudio local.", 403)
        options = parse_qs(url.query)
        model = options.get("model", [""])[0]
        python = self.server.engines.get(MODELS.get(model))
        if not python:
            return self.problem("Modelo local sin activar. Consulta la guía.", 503)
        target = options.get("target", [""])[0].strip() if model == "custom" else model
        if not target or len(target) > 72 or not target.isprintable():
            return self.problem("Usa una descripción breve del sonido.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if self.headers.get_content_type() != "audio/wav" or not 44 < length <= MAX_BYTES:
            return self.problem("Se necesita un WAV de hasta 3 minutos.", 413)
        if not JOB.acquire(blocking=False):
            return self.problem("Ya se está procesando otra pista.", 409)
        try:
            with tempfile.TemporaryDirectory(prefix="eizy-") as tmp:
                folder = Path(tmp)
                source = folder / "input.wav"
                self.connection.settimeout(60)
                body = self.rfile.read(length)
                source.write_bytes(body)
                del body
                if source.stat().st_size != length or not valid_input(source):
                    return self.problem("Formato WAV incompatible.")
                result = process(python, model, target, folder)
                if isinstance(result, bytes):
                    self.send(result)
                else:
                    self.send_stems(result)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, ValueError, subprocess.SubprocessError):
            self.problem("Falló el modelo local. Revisa su instalación y la terminal.", 500)
        finally:
            JOB.release()


def serve():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--salsa-dir", type=Path, help="Carpeta local con los 73 MP3 de salsa")
    parser.add_argument("--open", action="store_true", help="Abrir en el navegador")
    parser.add_argument("--ai", action="store_true", help="Activar modelos instalados")
    for name in ENGINES:
        parser.add_argument(f"--{name}-python", default=sys.executable)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.salsa = salsa_pack(args.salsa_dir)
        if args.salsa_dir:
            print("Salsa local activa." if server.salsa else
                  "Paquete de salsa incompleto o incompatible. Se usará la percusión integrada.")
        server.engines = {}
        if args.ai:
            for key, package in ENGINES.items():
                exe = getattr(args, key + "_python")
                if available(exe, package):
                    server.engines[key] = str(Path(shutil.which(exe) or exe).absolute())
        url = f"http://127.0.0.1:{server.server_port}/"
        print("EIZY Studio", url, "· IA local:", ", ".join(server.engines) or "desactivada", flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    serve()
