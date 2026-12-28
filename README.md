# EIZY Studio · EIZY Music Engine

[![Tests](https://github.com/eizyrecords-Engine/eizy-music-engine/actions/workflows/tests.yml/badge.svg)](https://github.com/eizyrecords-Engine/eizy-music-engine/actions/workflows/tests.yml)
[Guía en español](docs/studio.md) · [Integración web](docs/studio.md#integrar-en-eizy-records) · [Python API](#python-toolkit) · [MIT](LICENSE)

Un estudio multipista para abrir grabaciones propias, practicar con una base, revisar la armonía y llevar el resultado a tu DAW. La interfaz y el procesamiento básico funcionan en el navegador. El proyecto también incluye una biblioteca de Python y conexiones opcionales a modelos locales.

![Dos pistas en EIZY Studio con la toma seleccionada a 444 Hz y el análisis de acordes](docs/studio.png)

## Probar en un minuto

1. [Descarga el ZIP](https://github.com/eizyrecords-Engine/eizy-music-engine/archive/refs/heads/atril-mundo-v2.zip) y extrae la carpeta completa.
2. Con Python 3.10 o posterior, abre **iniciar-estudio.cmd** en Windows. En macOS o Linux, ejecuta `python3 start_studio.py --open` desde la carpeta.
3. Pulsa **Probar demo** y después **Reproducir**. Usa **Transcripción** con una toma solista, o añade pistas y pulsa **Exportar WAV**.

Si no tienes Python, el lanzador de Windows abre la edición estática. También puedes abrir [studio/index.html](studio/index.html) desde la carpeta extraída y elegir [demo.mp3](studio/demo.mp3) manualmente. Para grabación y procesamiento en segundo plano, usa el servidor local.

### EIZY Harmony

Abre **Harmony** junto a **Multipista** para comparar siete rearmonizaciones de un archivo MusicXML, MXL o MIDI. En **PDF o foto**, el navegador reconoce la melodía impresa y el cifrado. **A · Original** se abre automáticamente. Puedes añadir **Voicings** y **Bajo** por separado. **B · Arreglo** aplica la rearmonización. Si falta el cifrado, A conserva la melodía sola y B identifica la armonía estimada. Compara comping de jazz, acordes sostenidos, voicings sin fundamental y Drop 2 sobre un bajo caminante. Con **Estudiar acorde** puedes escuchar el enlace, seguir las voces y leer los grados de cada nota. Exporta las pistas en MusicXML o MIDI o lleva los instrumentos y la percusión acústica a sus propias pistas. Consulta los [créditos de las muestras](studio/AUDIO-CREDITS.txt). [Cómo usar EIZY Harmony](docs/studio.md#eizy-harmony).

## Probar Harmony en otra cuenta

En **Harmony → Voicing → En clave · Drop 2** el piano abre las voces de Drop 2 sobre las entradas de Jazz en clave. En Salsa, prueba las dos direcciones de la clave y el pulso a negra o corchea. Si el bajo o la melodía dejan poco espacio, se conserva una posición cerrada.

En **Mi sonido** puedes cargar un ZIP por instrumento. Conserva dentro del ZIP un solo archivo SFZ y las carpetas de WAV con las rutas que utiliza ese mapa. [Consulta los formatos admitidos y los pasos para recrear Studio](docs/traslado.md).

El código público incluye la percusión de práctica y el mezclador. Los audios privados de salsa, los bancos de tu equipo y las partituras de cada cuenta se guardan por separado.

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

Las estimaciones requieren revisión musical. Los modelos externos de audio, sus pesos y sus entornos de ejecución se instalan por separado. La integración de IA es experimental. Las pruebas del servidor usan sustitutos de los modelos.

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

See [contributing](CONTRIBUTING.md) for JavaScript, browser and server tests, [roadmap](docs/roadmap.md) for open work and [community](docs/community.md) to get involved.

## Créditos

EIZY Records · 144 Studio. Código y documentación bajo [MIT](LICENSE). La única toma de ejemplo, `studio/demo.mp3`, se creó con Sound para esta demostración. Se incluyen las licencias SIL OFL de [Bravura](studio/Bravura-LICENSE.txt), [DM Sans](studio/LICENSE-dm-sans.txt) y [Manrope](studio/LICENSE-manrope.txt). La identidad visual y el banco de percusión provienen del Aula EIZY. Los modelos externos conservan sus propias licencias. Este repositorio se distribuye sin grabaciones privadas, claves ni un catálogo comercial.
