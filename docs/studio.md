# EIZY Studio

## Abrir el estudio

Desde la raíz del repositorio, con Python 3.10 o posterior, usa `python start_studio.py --open`. En Windows también puedes ejecutar `iniciar-estudio.cmd`. La terminal muestra la dirección local. Para cambiar de puerto usa `python start_studio.py --open --port 8800`. Guarda la sesión antes de cerrar la pestaña. Ctrl+C detiene el servidor.

Para trabajar sin servidor abre `studio/index.html` en un navegador reciente. Si pulsas **Probar demo**, selecciona manualmente `studio/demo.mp3`. En este modo el procesamiento se ejecuta en el hilo de la interfaz y puede bloquearla en tomas largas. Las opciones de IA local requieren el servidor. Para el micrófono usa localhost o HTTPS.

## Flujo de producción

1. **Importar audio** acepta varios MP3 o WAV mono o estéreo. La primera pista se analiza automáticamente. La demo de latin jazz dura unos 16,5 segundos.
2. **Transporte** permite ir al inicio, reproducir, pausar y repetir la sesión. Pulsa la onda para saltar a una posición. Espacio controla la reproducción cuando el foco está fuera de los controles.
3. **Grabar** solicita el micrófono al pulsar el círculo rojo y añade una pista al terminar. Usa audífonos para evitar que se cuele la mezcla. Cada toma comienza en el cursor. Ajusta **Inicio de pista** si el dispositivo introduce latencia. El navegador y el controlador pueden afectar la sincronización.
4. **Mezclar** permite cambiar volumen y panorama por pista. M silencia y S activa solo. Si varias pistas están en solo se escuchan juntas. El volumen general también se aplica al archivo exportado.
5. **Guardar** descarga una sesión local con la extensión `.eizy`. **Abrir** restaura las pistas originales en PCM de 16 bits y sus parámetros. La sesión multipista se guarda manualmente. El análisis y la transcripción se recalculan a pedido. Conserva tus originales de alta resolución.
6. **Exportar WAV** renderiza las pistas audibles en estéreo a 44,1 kHz y 16 bits. Si el pico supera el máximo, reduce la ganancia global. **Descargar pista WAV** conserva solo el audio procesado de la pista, sin desplazamiento, panorama ni volumen del mezclador.

## Tempo, tonalidad y transcripción

- La detección de pulso usa flujo espectral y autocorrelación sobre los primeros 90 segundos. Puede confundir la mitad o el doble del tempo. El BPM de sesión y los botones **½** y **×2** cambian la referencia de exportación sin modificar el audio. El botón **Usar BPM detectados** permite adoptar otra lectura de manera explícita.
- **Velocidad** cambia una pista. Para llevar una toma a un tempo real distinto divide BPM de destino entre BPM de origen. Si varias pistas deben seguir juntas, procesa todas con la misma proporción. La alineación fina de transitorios puede variar.
- Los ajustes siempre parten del original. La transposición usa semitonos. El cambio de referencia aplica el cociente entre destino y origen. Una toma de 440 Hz llevada a 444 Hz se eleva unos 15,7 cents. El origen se indica manualmente. El algoritmo WSOLA y la interpolación pueden introducir artefactos, sobre todo con intervalos grandes.
- El análisis tonal compara perfiles cromáticos. Los acordes se estiman en ventanas de dos pulsos desde el inicio, con etiquetas mayores o menores. El guion marca una ventana sin evidencia suficiente. Acordes extendidos, inversiones, síncopas y modulaciones pueden confundirse.
- **Transcripción** en modo navegador funciona mejor con una voz o un instrumento solo. Estima una nota por instante y descarta segmentos menores de unos 80 ms. No intenta reconstruir material ausente. La vista muestra hasta 160 eventos y la exportación incluye todas las notas detectadas. Trabaja sobre la pista desde su propio inicio.
- Abre el MIDI en FL Studio para revisar alturas y duraciones. El MIDI usa 480 PPQ y conserva el tiempo de cada evento. MusicXML crea un borrador en 4/4 cuantizado a semicorcheas, con silencios y ligaduras entre compases. Separa las notas superpuestas en voces. Revisa en MuseScore la métrica, las octavas, las alteraciones, los acordes y la digitación.
- **Acompañamiento** carga la base de práctica o importa un archivo. Si añades la demo a una sesión entre 60 y 240 BPM puedes ajustar su velocidad. Para pedir una nueva base, copia la solicitud, úsala en ChatGPT con Sound e importa el WAV resultante. El estudio no transmite grabaciones a Sound.

## EIZY Harmony

En la cabecera de EIZY Studio, abre **Harmony**. Puedes practicar con el ejercicio de escala o pulsar **Abrir partitura**. Para enlazar directamente a la mesa de armonía, usa el fragmento `#harmony` al final del enlace del estudio.

1. Importa MusicXML de tipo score-partwise, MXL o MIDI de tipo 0/1 con resolución PPQ. Elige la parte que lleve la melodía. Si el archivo tiene una sola pista polifónica, el estudio intenta aislar la voz superior. Para un resultado más preciso exporta una parte melódica con cifrado. Para una foto, pulsa **Escanear** o suelta la imagen en Harmony. De un PDF, exporta una imagen recortada de la melodía o convierte la partitura a MusicXML.
2. En **A · Base**, comprueba los acordes originales o estimados. Pulsa una celda y **Editar base** para corregir un símbolo. Se admiten símbolos como Dm7, Emaj7/G#, G7b9 y N.C. La restauración recupera los acordes de la importación.
3. En **B · Arreglo**, elige una de las siete técnicas. Cambia entre A y B desde el mismo pulso. Los métodos son bajo móvil, acordes sobre pedales, suspensiones y voces interiores, cadenas cromáticas, planos por cuartas, bloques y pasos disminuidos y síntesis de recursos. Pueden coincidir en pasajes breves. El motor evalúa las notas de la melodía, el espacio disponible y el movimiento entre las voces. Revisa el resultado con tu instrumento.
4. Elige piano o saxo alto, fraseo recto o swing, 30 a 200 BPM, 432, 440 o 444 Hz y una octava adicional. Prueba jazz, bossa nova, salsa o timba, con o sin clave de son o rumba en 2–3 o 3–2. También puedes usar la clave sola. El [banco acústico](../studio/AUDIO-CREDITS.txt) trae 86 muestras individuales de piano de cola, contrabajo pizzicato, batería y percusión. El saxo alto emplea un modelo de lengüeta. La cáscara mezcla el ataque grabado de un aro con el cuerpo de una campana de mambo. Compara el ride de jazz, la cáscara de salsa y los cortes de timba a lo largo de ocho compases.
5. Usa **M** para silenciar la melodía y practicarla, o **S** para escuchar un canal aislado. **A multipista** añade el audio de melodía, voicings, bajo y, si está activa, percusión. El estado de solo se traduce en silencios para conservar las demás pistas de la sesión. Al partir de una transcripción se respeta el inicio de su toma. La primera importación en una sesión vacía define el tempo. Las tomas siguientes no cambian la cuadrícula existente.
6. Guarda el audio y la mezcla con **Guardar** en Multipista. Exporta también **MusicXML** en Harmony para conservar la melodía, los acordes y las notas de piano y bajo de la versión elegida. El archivo .eizy contiene el audio renderizado. En Harmony, **Biblioteca** permite recuperar y volver a editar un arreglo por separado.

Para pasar de audio a partitura, selecciona la toma en **Multipista → Transcripción → Transcribir pista → Abrir en Harmony**. Esta ruta propone una línea melódica y una armonía en 4/4 a partir del tempo de la sesión. Es una estimación.

### Escuchar y ajustar las voces

Los títulos siguen el taller «Estero» del volumen III. La técnica aparece entre paréntesis. El ejercicio abre con **07 · La orilla inversa**. Vuelve al principio y compara **A** con **B**. Antes de Dm11, el arreglo prepara la llegada con Em11♭5 y A7(♭9,♭13). Pulsa el segundo de esos acordes. En la posición inicial del ejemplo el bajo da la y el piano toca sol, si bemol, do sostenido y fa. Pulsa **Estudiar acorde** y **Oír el enlace**. El piano y el contrabajo quedan solos hasta la llegada. Mantén fa, que pasa de ♭13 a tercera menor. Baja si bemol a la. Canta el enlace de la tercera de A7 a la fundamental de Dm sobre el bajo.

- **Comping** controla las entradas del piano. En automático sigue el estilo de la base. Compara **Sostenido** con **Jazz · swing** y **Jazz · espacios**. Escucha el silencio antes del primer ataque, las anticipaciones y las respuestas. El control de swing de la barra superior afecta solo a la melodía.
- **Voicing** permite probar posiciones sin fundamental, **Drop 2** o la distribución del Atril. Cuando el registro lo permite, Drop 2 baja una octava la segunda voz desde arriba. En inversiones con bajo indicado, pedales y estructuras por cuartas, el motor puede conservar la fundamental para respetar la técnica. Si faltan voces o espacio, mantiene una posición más cerrada.
- **Bajo** permite comparar notas sostenidas con una línea caminante. El método de pedal conserva su bajo fijo. La mano del piano puede anticiparse al bajo. Sigue los ataques en violeta y las notas del bajo en verde. Amplía el pentagrama para leer en pantalla pequeña.
- Baja el tempo, escucha una vez sin tocar y luego silencia **Voicings**. Toca las terceras y séptimas con el bajo. Añade las tensiones por separado. En la última pasada, recupera el ritmo del pentagrama y deja respirar los silencios.
- El estudio conserva las opciones con cada arreglo nuevo. Las sesiones guardadas antes de incorporar el comping se abren en **Sostenido** y **Del Atril**. Cambia el ritmo del piano y el bajo para probarlas con el acompañamiento nuevo.

El motor busca posiciones a lo largo de la frase. Considera los ataques y las notas sostenidas, el bajo, las voces guía y las tensiones. Favorece notas comunes, resoluciones cercanas y espacio para la melodía. Reduce la densidad si falta registro. Entre los recursos hay dominantes secundarias alteradas, sustituciones tritonales y estructuras superiores sobre pedal. Algunos símbolos admiten notas omitidas. El teclado y las partes exportadas muestran las alturas que se tocan.

En **B**, selecciona un acorde y pulsa **Me gusta** para favorecer posiciones similares en arreglos posteriores. **Otra posición** registra una preferencia negativa y busca una alternativa para ese ataque si hay espacio. **Mi sonido → Reiniciar preferencias** restaura el perfil inicial del navegador. Las valoraciones se comparten entre quienes usen el mismo perfil de navegador en este sitio.

El modelo de clasificación usa 15 características de intervalos, registro y movimiento. El ajuste inicial se hizo con 141 lecturas de 20 estudios del Atril. Se reservaron cuatro estudios para evaluar la distinción entre posiciones observadas y variantes artificiales con una voz desplazada una octava. Esa prueba mide una tarea limitada. La valoración artística corresponde al músico. El aprendizaje posterior ajusta coeficientes en el dispositivo con las valoraciones explícitas. Las partituras de la comunidad no entrenan el modelo.

### Escanear, guardar y compartir

1. Abre **PDF o foto** o arrastra el archivo a Harmony. Admite PDF de hasta 32 MiB e imágenes PNG, JPG o WebP de hasta 16 MiB. Usa una partitura impresa con las cinco líneas completas y espacio para el cifrado.
2. La lectura de fotos comienza al elegir el archivo. En PDF puedes usar **Escanear todo** en documentos de 2 a 24 páginas. También puedes girar una página, marcar un área o usar **Escanear página** y **Añadir página**. Hay un límite de 24 fragmentos y 1536 figuras por lectura. Si se omite una página al leer el documento, verás su número.
3. Consulta **Figuras y ligaduras** y **Cifrado base**. El lector ubica los acordes por compás y pulso de negra, contando desde 1. Si quieres, ajusta una figura o un símbolo antes de pulsar **Abrir base y guardar**.
4. Escucha **A · Base**. Se conserva la melodía transcrita y se genera un acompañamiento sostenido a partir de los acordes leídos. Elige uno de los siete métodos o pulsa **B · Arreglo** para comparar. Si el lector no encuentra cifrado, A solo toca la melodía y B indica que la armonía es estimada. Comprueba los cambios parciales, pues un acorde detectado se mantiene hasta el siguiente.
5. **Ver original** permite comparar con la foto o el fragmento durante la sesión. **Revisar lectura** actualiza el mismo arreglo. Para conservar la partitura editable fuera del estudio, usa **MusicXML**.

El reconocimiento se ejecuta en el navegador. PDF.js 6.5.438 está incluido bajo [licencia Apache 2.0](../studio/PDF-LICENSE.txt). En los PDF, el texto incrustado tiene prioridad por compás. Para imágenes, una red pequeña de 84 unidades entrenada con caracteres sintéticos clasifica los signos del cifrado. Las reglas de notación combinan los signos y los sitúan respecto al pentagrama. Las cinco líneas, cabezas, plicas, barras, silencios y curvas se analizan por geometría. Las prolongaciones reconocidas mantienen dos figuras escritas y un ataque al reproducir. El lector no aprende de los archivos del usuario.

Se prioriza la melodía superior en clave de sol y se omiten los pentagramas identificados en clave de fa. La lectura es aproximada. La resolución, los acordes densos, los adornos, los cambios de sistema, los silencios, las ligaduras y las alteraciones pueden cambiar el resultado. Una curva entre sistemas no se reconoce automáticamente. Se propone un solo compás y un tempo inicial de 100 BPM. En MusicXML se conserva más información de la parte elegida.

- Al importar o confirmar un escaneo se guarda una copia editable de la línea seleccionada, el cifrado y los ajustes musicales. Para guardar el ejercicio inicial usa **Biblioteca → Guardar arreglo**. Conserva el archivo original aparte.
- Sin sesión se usa IndexedDB en el navegador. Borrar los datos del sitio elimina esas copias. Con sesión en la edición alojada, los nuevos arreglos van a la biblioteca privada de la cuenta. Para trasladar uno local, ábrelo desde **Guardados en este dispositivo** y usa **Guardar arreglo**.
- Para compartir, entra en **Biblioteca → Publicar**, usa un alias, comprueba el título y confirma que puedes publicar el material. **Copiar enlace** comparte la versión visible en **EIZY Mundo**. El público puede descargar sus notas. Los cambios posteriores permanecen privados hasta **Actualizar versión**. **Retirar** desactiva el enlace, pero no borra copias ya descargadas.

### Alcance de la lectura

- En MusicXML, MXL y MIDI, hasta 8 MiB, 10 000 notas y 4096 negras por partitura. Cada render admite cinco minutos por canal, sujeto a la memoria del dispositivo y los límites de la sesión.
- Compás constante y tempo inicial. El lector sigue los compases escritos y no desarrolla las repeticiones. La vista utiliza notas en tono de concierto y enarmónicos simplificados. En pasajes MIDI densos, comprueba la duración y las alteraciones en un editor de partituras.
- MusicXML mantiene los tiempos escritos de las tres partes e incluye indicaciones de swing. La reproducción del swing depende del editor. La afinación de referencia, los timbres, la percusión y los niveles se conservan en el audio. El diseño editorial, las indicaciones de ejecución y las voces descartadas del original no se reproducen.
- La partitura se procesa en el navegador. El estudio incluye la fuente Bravura de Steinberg bajo SIL Open Font License 1.1, con su licencia en [Bravura-LICENSE.txt](../studio/Bravura-LICENSE.txt).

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

Usa HTTPS para el micrófono y permite los workers locales en la política del sitio. En un despliegue estático las funciones de navegador y la demo quedan disponibles. El clasificador de voicings funciona en el navegador. Los modelos externos de audio requieren la versión local. Para biblioteca con cuenta y Mundo, sigue la [guía del servicio web](../web/README.md). El sitio no incluye acceso remoto a tu computadora, a tus modelos ni a los archivos de los alumnos.
