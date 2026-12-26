# EIZY Studio

## Abrir el estudio

Desde la raíz del repositorio, con Python 3.10 o posterior, usa `python start_studio.py --open`. En Windows también puedes ejecutar `iniciar-estudio.cmd`. La terminal muestra la dirección local. Para cambiar de puerto usa `python start_studio.py --open --port 8800`. Guarda la sesión antes de cerrar la pestaña. Ctrl+C detiene el servidor.

Para trabajar sin servidor abre `studio/index.html` en un navegador reciente. Si pulsas **Probar demo**, selecciona manualmente `studio/demo.mp3`. En este modo el procesamiento se ejecuta en el hilo de la interfaz y puede bloquearla en tomas largas. Las opciones de IA local requieren el servidor. Para el micrófono usa localhost o HTTPS.

## Flujo de producción

1. **Importar audio** acepta varios MP3 o WAV mono o estéreo. La primera pista se analiza automáticamente. La demo de latin jazz dura unos 16,5 segundos.
2. **Transporte** permite ir al inicio, reproducir, pausar y repetir la sesión. Pulsa la onda para saltar a una posición. Espacio controla la reproducción cuando el foco está fuera de los controles.
3. **Grabar** solicita el micrófono al pulsar el círculo rojo y añade una pista al terminar. Usa audífonos para evitar que se cuele la mezcla. Cada toma comienza en el cursor. Ajusta **Inicio de pista** si el dispositivo introduce latencia. El navegador y el controlador pueden afectar la sincronización.
4. **Mezclar** permite cambiar volumen y panorama por pista. M silencia y S activa solo. Si varias pistas están en solo se escuchan juntas. El volumen general también se aplica al archivo exportado.
5. **Guardar** descarga una sesión local con la extensión `.eizy`. **Abrir** restaura las pistas originales en PCM de 16 bits y sus parámetros. No hay guardado automático. El análisis y la transcripción se recalculan a pedido. Conserva tus originales de alta resolución.
6. **Exportar WAV** renderiza las pistas audibles en estéreo a 44,1 kHz y 16 bits. Si el pico supera el máximo, reduce la ganancia global. **Descargar pista WAV** conserva solo el audio procesado de la pista, sin desplazamiento, panorama ni volumen del mezclador.

### Recuperar una sesión

Si aparece «Sesión EIZY dañada o incompatible», la sesión que tenías abierta sigue en memoria. Guárdala con otro nombre antes de volver a intentar la importación. Comprueba que la descarga terminó y busca otra copia del archivo si persiste el error.

El formato `EIZY01` incluye metadatos y un WAV PCM de 16 bits por pista. Al abrirlo, Studio comprueba los tamaños y las cabeceras de todas las pistas antes de sustituir la mezcla. Estas comprobaciones detectan archivos truncados y cabeceras incoherentes. No detectan todos los cambios posibles en las muestras. Volver a guardar a la misma frecuencia de muestreo conserva los valores PCM de 16 bits ya guardados. La primera conversión desde un original de mayor resolución sí reduce la precisión.

## Tempo, tonalidad y transcripción

- La detección de pulso usa flujo espectral y autocorrelación sobre los primeros 90 segundos. Puede confundir la mitad o el doble del tempo. El BPM de sesión y los botones **½** y **×2** cambian la referencia de exportación sin modificar el audio. El botón **Usar BPM detectados** permite adoptar otra lectura de manera explícita.
- Puedes escribir de **30 a 400 BPM** y usar decimales. Si partes de 165 BPM, **½** muestra 82,5 y **×2** recupera 165. Los botones se desactivan cuando el resultado quedaría fuera del rango. El archivo `.eizy` conserva el pulso. MIDI lo expresa en microsegundos por negra y MusicXML indica el BPM de la sesión.
- Los marcadores de acordes y notas muestran la posición dentro de la sesión. Si cambias **Inicio de pista** de 0 a 2 segundos, el marcador de una nota situada a los 3 segundos de la toma pasa a 5 segundos. Pulsa el marcador para comprobar la posición. Las exportaciones de MIDI y MusicXML siguen tomando como origen el inicio de la pista.
- **Velocidad** cambia una pista. Para llevar una toma a un tempo real distinto divide BPM de destino entre BPM de origen. Si varias pistas deben seguir juntas, procesa todas con la misma proporción. La alineación fina de transitorios puede variar.
- Los ajustes siempre parten del original. La transposición usa semitonos. El cambio de referencia aplica el cociente entre destino y origen. Una toma de 440 Hz llevada a 444 Hz se eleva unos 15,7 cents. El origen se indica manualmente. El algoritmo WSOLA y la interpolación pueden introducir artefactos, sobre todo con intervalos grandes.
- El análisis tonal compara perfiles cromáticos. Los acordes se estiman en ventanas de dos pulsos desde el inicio, con etiquetas mayores o menores. El guion marca una ventana sin evidencia suficiente. Acordes extendidos, inversiones, síncopas y modulaciones pueden confundirse.
- **Transcripción** en modo navegador funciona mejor con una voz o un instrumento solo. Estima una nota por instante y descarta segmentos menores de unos 80 ms. No intenta reconstruir material ausente. La vista muestra hasta 160 eventos y la exportación incluye todas las notas detectadas. Trabaja sobre la pista desde su propio inicio.
- Abre el MIDI en FL Studio para revisar alturas y duraciones. El MIDI usa 480 PPQ y conserva el tiempo de cada evento. MusicXML crea un borrador en 4/4 cuantizado a semicorcheas, con silencios y ligaduras entre compases. Separa las notas superpuestas en voces. Revisa en MuseScore la métrica, las octavas, las alteraciones, los acordes y la digitación.
- **Acompañamiento** carga la base de práctica o importa un archivo. Si añades la demo a una sesión entre 60 y 240 BPM puedes ajustar su velocidad. Studio conserva la proporción exacta al cambiar la afinación o transponer. Por ejemplo, llevar la base de 120 a 82,5 BPM usa 0,6875×. Al mover manualmente el control de velocidad se aplican pasos de 0,01×. Para pedir una nueva base, copia la solicitud, úsala en ChatGPT con Sound e importa el WAV resultante. El estudio no transmite grabaciones a Sound.

## Modelos opcionales

El estudio básico no necesita paquetes externos. Con `--ai` el servidor detecta módulos instalados. La detección confirma la presencia del paquete. La primera ejecución comprueba de hecho si los pesos y el hardware permiten inferencia. Usa entornos independientes para evitar conflictos entre TensorFlow, PyTorch y CUDA. Los ejemplos siguientes usan Python 3.11. Sustituye el ejecutable por el de tu instalación.

### Basic Pitch

[Instalación y plataformas compatibles](https://github.com/spotify/basic-pitch). Extrae notas simultáneas de una toma. Prueba primero un instrumento aislado.

```sh
python3.11 -m venv .venv-basic
.venv-basic/bin/python -m pip install basic-pitch
python start_studio.py --ai --basic-python .venv-basic/bin/python --open
```

En Windows, con el lanzador de Python, el mismo flujo es el siguiente.

```powershell
py -3.11 -m venv .venv-basic
.venv-basic\Scripts\python.exe -m pip install basic-pitch
py -3 start_studio.py --ai --basic-python .venv-basic\Scripts\python.exe --open
```

### Demucs

[Documentación de Demucs](https://github.com/facebookresearch/demucs). Instala FFmpeg y elige un par compatible de PyTorch y torchaudio para tu sistema. Demucs 4 puede necesitar versiones anteriores a 2.9. El programa invoca el módulo de separación con el modelo de cuatro o seis fuentes.

```sh
python3.11 -m venv .venv-demucs
.venv-demucs/bin/python -m pip install "torch<2.9" "torchaudio<2.9" demucs
python start_studio.py --ai --demucs-python .venv-demucs/bin/python --open
```

- **Cuatro pistas** separa voz, bajo, batería y otros instrumentos.
- **Seis pistas** añade piano y guitarra. El aislamiento de piano es especialmente aproximado. Las salidas pueden contener restos de otras pistas y picos recortados.
- Si la operación termina correctamente, se silencia la mezcla original. Escucha cada resultado con S antes de exportar.

### SAM Audio

La conexión experimental utiliza [SAM Audio](https://github.com/facebookresearch/sam-audio) y el modelo [facebook/sam-audio-small](https://huggingface.co/facebook/sam-audio-small). Requiere un entorno con CUDA, el acceso a los pesos concedido por el proveedor y una instalación compatible de PyTorch, torchaudio y sus dependencias. Sigue las instrucciones de instalación y autenticación del proyecto en un entorno aparte. Mantén las credenciales fuera del código, de los informes y del navegador del estudio.

```sh
python start_studio.py --ai --sam-python /ruta/al/entorno/bin/python --open
```

Puedes combinar las tres opciones de intérprete en un solo comando. En Windows usa la ruta a `Scripts\python.exe` del entorno correspondiente. Selecciona **Acordeón**, **Saxofón** u **Otro sonido**. Para esta última opción escribe una descripción corta en inglés. Se importan el sonido solicitado y el resto. El aislamiento puede fallar en mezclas densas. Selecciona la pista aislada antes de transcribirla.

### Límites y privacidad

El servidor escucha en la dirección local 127.0.0.1. Solo sirve los recursos enumerados del estudio. El navegador procesa las pistas en memoria. Únicamente el uso explícito de la IA local envía la pista seleccionada al servidor del mismo equipo. Cada trabajo usa un directorio temporal independiente que se limpia al terminar. Los proveedores pueden descargar modelos y mantenerlos en caché. No publiques este servidor local en internet.

Se admiten hasta 12 pistas, 64 MiB por archivo importado, 10 minutos por toma y 20 minutos acumulados, según la memoria del dispositivo. En equipos con poca RAM empieza por clips breves. Las sesiones guardadas admiten hasta 256 MiB. Los modelos aceptan hasta tres minutos y un trabajo simultáneo, con un tiempo máximo de 20 minutos. SAM Audio puede necesitar fragmentos mucho más cortos.

## Integrar en EIZY Records

Copia únicamente los archivos de `studio/` a una ruta estática independiente, por ejemplo `/studio/`. Conserva los nombres, los tipos MIME y la ruta relativa de `dsp.js` para los Web Workers. Mantén la sección existente de servicios de estudio y añade un enlace independiente en el menú o en Academia.

```html
<a href="/studio/">EIZY Studio</a>
```

Usa HTTPS para el micrófono y permite los workers locales en la política del sitio. En un despliegue estático las funciones de navegador y la demo quedan disponibles. Los modelos de IA se usan en la versión local. El sitio no incluye acceso remoto a tu computadora, a tus modelos ni a los archivos de los alumnos.
