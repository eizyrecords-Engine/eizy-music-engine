# Diagnóstico automático de EIZY Studio

El diagnóstico recorre las herramientas de Studio en Chromium con la demo pública. Trabaja sobre una copia local de `studio/`. No visita un dominio de producción ni necesita credenciales. Los resultados sirven para reproducir un fallo antes de enviar una corrección.

## Ejecutar la revisión

Desde la raíz del proyecto y con Python 3.10 o superior, instala Playwright en un entorno virtual y ejecuta la revisión.

```sh
python -m pip install "playwright>=1.50,<2"
python -m playwright install chromium
python tests/browser/studio_smoke.py --audit-only
```

La opción `--audit-only` usa la demo del repositorio. No necesita FFmpeg, micrófono ni modelos de IA. La prueba completa usa FFmpeg y un micrófono virtual. Consulta [las instrucciones para colaboradores](../CONTRIBUTING.md).

El flujo **Tests** ya ejecuta la prueba completa en los envíos y solicitudes de cambio que procesa GitHub Actions. La revisión se ejecuta al principio de la prueba de Chromium. Una incidencia hace fallar ese paso y deja un resumen en GitHub Actions. El flujo tiene permisos de lectura. No modifica el código, no aprueba cambios y no despliega la web.

## Qué comprueba

El recorrido abre Análisis, Transcripción, Separación IA y Acompañamiento a 320, 390, 741, 768, 1024 y 1440 píxeles. El ancho de 741 comprueba el primer píxel después del cambio de diseño móvil.

| Regla | Evidencia | Qué revisar |
| --- | --- | --- |
| `layout` | Desbordamiento horizontal superior a un píxel en la página o en los contenedores principales | Anchos de los controles y salto de línea. Las tiras desplazables de notas y acordes se excluyen de esta medida. |
| `panel` | Una herramienta falta o su botón, estado y panel visible no coinciden | `data-tab`, `aria-controls`, `aria-pressed` e identificadores |
| `labels` | Hay controles sin nombre accesible | Texto, etiquetas y nombres de botones, selectores y campos |
| `ids` | Se repite un identificador o una etiqueta no apunta a un control | Atributos `id` y `for` |
| `keyboard` | Falla la apertura de la guía, su cierre o la vuelta del foco | Enter, Escape y botón de ayuda |
| `load` | Error de JavaScript, recurso fallido o demo que no carga | Servidor local y consola del navegador |
| `outside` | La página intenta solicitar un recurso fuera del servidor local | La prueba intercepta esa solicitud y la bloquea |

## Del hallazgo a la corrección

La salida incluye `ok`, el número de vistas, los hallazgos y una recomendación por regla. El valor de `layout` se expresa en píxeles. Las otras reglas indican cantidades o incidencias. El informe evita incluir textos de la página, nombres de grabaciones y direcciones externas.

```json
{"ok":true,"views":24,"findings":[],"actions":{}}
```

Por ejemplo, si `layout` marca 45 en `analysis` a 741 píxeles, abre Studio a ese ancho y comprueba si la barra de transporte oculta el volumen. Permite que los controles se distribuyan en dos filas y repite la misma prueba. Revisa después los otros anchos para detectar efectos secundarios.

1. Registra la revisión de Git, la regla, el panel, el ancho y el resultado anterior.
2. Revisa las solicitudes abiertas para evitar duplicados. Crea una rama nueva en un fork y reproduce el fallo.
3. Haz un cambio pequeño. Conserva la prueba que lo detecta y añade un caso si aparece un patrón nuevo.
4. Ejecuta la batería completa. Incluye en el Pull Request la evidencia anterior y posterior, las pruebas realizadas y las limitaciones.
5. Deja la aprobación y el despliegue a la persona responsable.

Una revisión asistida por IA puede comparar estos informes y proponer un cambio desde un fork. El diagnóstico funciona por reglas y no envía datos a un modelo. El acceso del colaborador se gestiona por separado. La comprobación no sustituye las pruebas de Safari, latencia de hardware, calidad musical ni una revisión completa de accesibilidad.
