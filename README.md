# EIZY Studio · EIZY Music Engine

[![Tests](https://github.com/eizyrecords-Engine/eizy-music-engine/actions/workflows/tests.yml/badge.svg)](https://github.com/eizyrecords-Engine/eizy-music-engine/actions/workflows/tests.yml)
[Guía en español](docs/studio.md) · [Integración web](docs/studio.md#integrar-en-eizy-records) · [Diagnóstico automático](docs/diagnostico.md) · [Python API](#python-toolkit) · [MIT](LICENSE)

Un estudio multipista para abrir grabaciones propias, practicar con una base, revisar la armonía y llevar el resultado a tu DAW. La interfaz y el procesamiento básico funcionan en el navegador. El proyecto también incluye una biblioteca de Python y conexiones opcionales a modelos locales.

![Dos pistas en EIZY Studio con la toma seleccionada a 444 Hz y el análisis de acordes](docs/studio.png)

## Probar en un minuto

1. [Descarga el ZIP](https://github.com/eizyrecords-Engine/eizy-music-engine/archive/refs/heads/main.zip) y extrae la carpeta completa.
2. Con Python 3.10 o posterior, abre **iniciar-estudio.cmd** en Windows. En macOS o Linux, ejecuta `python3 start_studio.py --open` desde la carpeta.
3. Pulsa **Probar demo** y después **Reproducir**. Usa **Transcripción** con una toma solista, o añade pistas y pulsa **Exportar WAV**.

Si no tienes Python, el lanzador de Windows abre la edición estática. También puedes abrir [studio/index.html](studio/index.html) desde la carpeta extraída y elegir [demo.mp3](studio/demo.mp3) manualmente. Para grabación y procesamiento en segundo plano, usa el servidor local.

### Un ejemplo de ensayo

Si el analizador marca 82 BPM y cuentas la pieza a 164, pulsa **×2**. El piano, el bajo y la batería mantienen su posición. Para ensayar más despacio, selecciona una pista, ajusta **Velocidad** y pulsa **Aplicar cambios**. La afinación se controla por separado.

| Herramienta | Alcance actual |
| --- | --- |
| Pistas | Importación MP3/WAV, tomas sucesivas de micrófono, volumen, panorama, silencio, solo, inicio y repetición |
| Análisis | Estimación de pulso, tonalidad mayor o menor y tríadas con marcas de tiempo |
| Práctica | Velocidad de 0,5× a 2×, transposición de ±12 semitonos y referencias de 432, 440 y 444 Hz |
| Exportación | WAV de pista o mezcla, sesión local .eizy, transcripción monofónica a MIDI y MusicXML |
| IA opcional | Basic Pitch para polifonía, Demucs para separar pistas y SAM Audio para un sonido concreto |
| Acompañamiento | Base de práctica, importación y solicitud para copiar en ChatGPT con Sound. La generación se hace fuera del estudio |

Las estimaciones requieren revisión musical. Los modelos, sus pesos y sus entornos de ejecución se instalan por separado. La integración de IA es experimental. Las pruebas del servidor usan sustitutos de los modelos.

## Python toolkit

The Python library supports PPQ conversion, pulse comparisons, a son clave grid and seventh-chord pitches. The web app can run independently of the package. Run these commands from a source checkout.

```sh
python -m pip install -e .
python examples/demo.py
python -m unittest discover -s tests -v
```

```python
from eizy_music_engine import equivalent_pulse, rescale_ticks

assert equivalent_pulse(82) == 164
assert rescale_ticks(480, 480, 960) == 960
```

- `equivalent_pulse(bpm, factor=2)` accepts a positive, finite tempo. Use `0.5`, `1` or `2` to change how you count it. For instance, half of 165 BPM is 82.5 BPM.
- `rescale_ticks(ticks, source_ppq, target_ppq)` takes a nonnegative integer position and positive integer resolutions in pulses per quarter note. Scale absolute positions before computing deltas to avoid cumulative rounding errors. Halfway values round to the even tick.
- `clave_32(ppq=480)` returns five absolute positions across two bars. At very low resolutions, positions can coincide.
- `chord_notes(root, quality="m7")` accepts integer MIDI roots from 0 through 116 for `maj7` or 117 for `7`, `m7` and `m7b5`. The full chord must fit in 0–127.

Invalid inputs raise `ValueError`. Booleans are rejected even though Python treats them as integers.

See [contributing](CONTRIBUTING.md) for JavaScript, browser and server tests, [roadmap](docs/roadmap.md) for open work and [community](docs/community.md) to get involved.

## Créditos

EIZY Records · 144 Studio. Código y documentación bajo [MIT](LICENSE). La única toma de ejemplo, `studio/demo.mp3`, se creó con Sound para esta demostración. Los modelos externos conservan sus propias licencias. Este repositorio se distribuye sin grabaciones privadas, claves ni un catálogo comercial.
