# EIZY Records · Trasladar EIZY Studio y EIZY Harmony

## Probar el programa descargado

1. Extrae la carpeta del ZIP completa. En Windows abre **iniciar-estudio.cmd** con Python 3.10 o posterior instalado. Desde una terminal también puedes ejecutar `python start_studio.py --open`.
2. Abre **Harmony**. Selecciona Salsa en la base, Jazz en clave en el ritmo y **En clave · Drop 2** en Voicing. Escucha dos compases con clave 2–3 y luego prueba 3–2. Con **M** silencias cada pista y con **S** la escuchas sola.
3. La descarga pública permite ensayar con los sonidos integrados. Para activar la mezcla de las 73 muestras de salsa, necesitas la carpeta `studio` del respaldo privado de EIZY con sus archivos `salsa-*.mp3`. Desde la raíz de la descarga pública, usa `python start_studio.py --salsa-dir "RUTA_A_LA_CARPETA_CON_LOS_MP3" --open`. Conserva esa carpeta fuera del repositorio público.

## Probar piano, bajo y saxo

En **Mi sonido → Instrumentos locales**, selecciona **Cargar ZIP** junto al instrumento. Elige **Probar** para comparar dos intensidades de una nota. Pulsa **Quitar** para volver al sonido incluido. Para tocar la melodía con el saxo cargado, selecciona **Saxo alto · local** en la pista de melodía.

- Cada ZIP contiene un solo archivo de texto SFZ y los archivos WAV de las notas. Respeta sus subcarpetas y nombres. Se admiten ZIP sin cifrar, almacenados o comprimidos con Deflate, hasta 100 MiB.
- Usa WAV PCM de 16 o 24 bits en mono o estéreo, a 44,1 o 48 kHz de preferencia. Se mezclan en mono. Se admite hasta 100 MiB de audio mono decodificado por instrumento y hasta 60 s por muestra.
- Para obtener la entonación prevista, usa notas en tono de concierto y muestras de origen a 440 Hz. Durante la reproducción se aplica la referencia de afinación de Harmony.
- El lector usa un subconjunto de SFZ. Admite rutas relativas, notas, rangos de tecla e intensidad, tomas alternas por secuencia, afinación, volumen, ataque, liberación y bucles con puntos explícitos. Se reproduce una región por nota. Las notas sin región usan el instrumento incluido. Elige una articulación por banco, sin macros, capas simultáneas, cambios por teclas ni scripts.
- La reproducción y el envío a Multipista usan el sonido elegido. El MIDI lleva las notas. La pestaña descarta los bancos locales al recargar. Los archivos del ZIP no se adjuntan a los arreglos ni a las publicaciones.

## Crear una instancia independiente

Conserva la carpeta completa, la licencia y los créditos. Si vas a utilizar una cuenta diferente, crea un proyecto nuevo en ella y carga esta fuente. Consulta [la guía para publicar y configurar la biblioteca](../web/README.md). El sitio compilado necesita su propia base y una identidad de usuario validada por el servidor para las funciones en línea.

La copia del código deja fuera las sesiones de usuario, los secretos, la base en uso, las partituras guardadas y las muestras privadas. Para conservar un trabajo propio, exporta la sesión de Multipista en formato EIZY y las partituras en MusicXML o MIDI. Antes de incorporar nuevas grabaciones a una versión pública, comprueba los permisos de distribución de las muestras.
