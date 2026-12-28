# EIZY Records · E de tres rayas

<img src="EIZY_E.svg" width="132" height="108" alt="E de tres franjas coral sobre fondo transparente">

Este es el icono original de pestaña de EIZY Studio. El SVG coincide byte por byte con [studio/mark.svg de la versión 35789b3](https://github.com/eizyrecords-Engine/eizy-music-engine/blob/35789b386489c9d8e28a5901701d2bc832fef233/studio/mark.svg). Tiene tres franjas separadas de color coral `#FF324F`, con terminales oblicuos y fondo transparente.

| Archivo | Uso |
| --- | --- |
| [EIZY_E.svg](EIZY_E.svg) | Original vectorial en proporción 44 × 36. Usar para el sitio y el icono de pestaña. |
| [EIZY_E.png](EIZY_E.png) | Imagen de 1024 × 1024 píxeles con margen transparente vertical. |
| [favicon.ico](favicon.ico) | Icono en siete tamaños, de 16 a 256 píxeles. |

## Integración en otra página

Copia los tres archivos en la carpeta pública `/branding/eizy/` de la nueva web. En `<head>`, sustituye las declaraciones previas del icono de pestaña por estas etiquetas. El parámetro de versión ayuda a los navegadores a renovar la copia anterior.

```html
<link rel="icon" href="/branding/eizy/favicon.ico?v=tres-rayas">
<link rel="icon" href="/branding/eizy/EIZY_E.svg?v=tres-rayas" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="/branding/eizy/EIZY_E.png?v=tres-rayas">
```

Para mostrar el símbolo dentro de la página, respeta las proporciones del SVG y deja el fondo transparente.

```html
<img src="/branding/eizy/EIZY_E.svg" width="44" height="36" alt="EIZY Records">
```

Si la web usa una ruta pública distinta, adapta los enlaces. EIZY Studio utiliza la misma imagen en `studio/mark.svg`.
