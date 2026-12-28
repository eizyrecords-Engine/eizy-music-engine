# EIZY Studio en la web

La entrada de Harmony es `/studio/#harmony`. Mantén las rutas de Records, Academy y el resto del sitio. Para mostrar la versión estática basta servir `studio/` por HTTPS. En esa modalidad la biblioteca se queda en el navegador.

## Servicio de biblioteca y Mundo

1. Sirve la interfaz y `/studio/api/` en el mismo origen HTTPS. Reserva únicamente `/studio` y `/studio/*` para esta integración. La redirección de la raíz en `worker.mjs` es exclusiva de un subdominio dedicado.
2. Crea la tabla e índices con `web/schema.sql` en una base D1 nueva vinculada como `DB`. Si la tabla ya existe, verifica el esquema y conserva los datos. El despliegue de la vista previa ya tiene su migración.
3. Configura la identidad **antes de habilitar el servicio**. La vista previa utiliza la identidad autenticada que su plataforma añade al servidor. Fuera de ese entorno, sustituye la lectura de `oai-authenticated-user-id` en `worker.mjs` por el identificador estable de la sesión de EIZY validada en el servidor o `null` para visitas. Descarta siempre cabeceras de identidad enviadas por el cliente. Adapta el enlace de inicio de sesión en `studio/harmony-library.js` y vuelve a la misma ruta de Harmony. No expongas directamente el Worker con la cabecera de la vista previa en otro alojamiento.
4. Desde la raíz, ejecuta `node web/build.mjs` con Node 22.13 o posterior. El resultado es `dist/server/index.js`. Configura el enlace a D1 y el enrutamiento en tu proveedor. No expongas el servidor local de Python a internet.
5. Verifica con dos cuentas de prueba que la segunda no ve los borradores de la primera. Comprueba la publicación con una escala propia, cambia su título en privado y retira el enlace. Confirma después la respuesta 404. Las pruebas de aislamiento se pueden ejecutar sin publicar datos con `node --test tests/harmony-library.test.cjs`.

La API limita cada cuenta a 200 partituras y cada solicitud de escritura a 800 000 bytes. Guarda eventos musicales, título y ajustes. Una publicación copia ese estado en una instantánea y expone el alias elegido. La aplicación no transfiere fotos ni el archivo fuente a esta API. El perfil de preferencias se mantiene en el navegador.
