# Auditoría Impeccable de la v1.0.0 y correcciones (v2.0.0)

## Correcto (se mantiene)
1. Nada se escribe en Spotify sin revisión previa.
2. Deshacer la última aplicación y copia en JSON.
3. OAuth con PKCE, sin secreto, CSP restrictiva, datos pintados sin innerHTML.
4. Las acciones masivas solo tocan lo seleccionado y visible.
5. Reintento ante el límite de peticiones (429) y aviso antes de cerrar con cambios.

## Erróneo (corregido)
| # | Gravedad | Fallo | Corrección |
|---|---|---|---|
| 1 | P1 | Campos sin etiqueta, solo placeholder | label visible en todos |
| 2 | P1 | Tabla inservible en móvil, descripciones cortadas | fichas y textarea |
| 3 | P1 | Áreas táctiles pequeñas y texto de campo < 16px | 44px y 16px |
| 4 | P1 | Deshacer arrastraba cambios pendientes ajenos; cancelarlo los dejaba puestos | se bloquea con pendientes y cancelar revierte |
| 5 | P1 | Un fallo a medias no decía cuántas se aplicaron | "Aplicadas x de n" |
| 6 | P2 | "Cambios preparados" aunque nada cambiara | recuento real y avisos de campo vacío |
| 7 | P2 | Seleccionadas ocultas por el filtro sin avisar | se indica cuántas |
| 8 | P2 | Sin estados vacío, de reintento ni progreso; no se podía detener | añadidos |
| 9 | P2 | Estado "con cambios" solo por color | etiqueta de texto |
| 10 | P2 | Diálogo sin X ni cierre por fondo, página desplazable detrás | añadidos |
| 11 | P2 | Sesión caducada dejaba la pantalla a medias | vuelve al acceso |
| 12 | P3 | Nombre vacío y textos recortados en silencio; saltos de línea | se avisa; se limpian |
| 13 | P3 | Aspecto genérico | rediseño (surface.md) |

## Verificado
Chromium con API simulada a 280, 320, 390, 412, 844×390, 820, 1024 y 1920: sin desbordes, sin controles < 44px, sin campos sin nombre; aplicar, deshacer, error parcial y filtro vacío. Detector de Impeccable: sin hallazgos.

## Sin verificar
iPhone real (Safari), cuenta real de Spotify, lector de pantalla.
