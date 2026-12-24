# Estado de desarrollo

## Disponible

- Biblioteca de Python para cálculos de pulso, PPQ, clave y acordes.
- EIZY Studio en el navegador con mezcla, tomas de micrófono, análisis aproximado, cambio de tempo y afinación.
- Sesiones locales, exportaciones WAV y transcripción a MIDI y MusicXML.
- Base de práctica creada con Sound y guía de integración web.

## Experimental

Basic Pitch, Demucs y SAM Audio tienen adaptadores locales. Faltan pruebas de inferencia con pesos reales y mediciones por dispositivo. El piano de seis fuentes y el aislamiento por texto necesitan especial revisión.

## Próximas tareas

- Medir errores de tempo y de octava en grabaciones de prueba con permisos.
- Mejorar detección de séptimas y cambios de acorde en tomas de latin jazz.
- Añadir edición de eventos y cambios de compás antes de exportar.
- Evaluar sincronización de tomas con dispositivos de distintas latencias.
- Medir memoria y procesamiento de sesiones largas en móviles.
