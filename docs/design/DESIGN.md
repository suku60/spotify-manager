# Sistema de diseño
| Token | Valor | Uso |
|---|---|---|
| --bg | #000 | fondo (lo fija la dirección elegida) |
| --lilac | #c5b3ff | marco, navegación |
| --peach | #ffb48a | acciones de banco; cambios pendientes |
| --gold | #ffc33a | solo lo activo: pestaña, selección y acción principal |
| --peri | #8aa8ff | datos (canciones), campos con foco |
| --ink | #f4f0ff | texto sobre negro |

Tipos (locales, licencia OFL): Big Shoulders Display 800 en mayúsculas para marco y botones; Barlow Semi Condensed 500/700 para contenido. Los nombres de playlist nunca se fuerzan a mayúsculas.
Forma: píldoras y bloques planos, separados por 4px de negro. Sin degradados, sombras ni brillos.
Movimiento: entradas 200-320 ms, salida del diálogo 140 ms, curva (.2,.8,.2,1); se desplaza solo con translate, scale y opacity; colores en 200 ms. Con movimiento reducido todo es instantáneo. Sonido opcional, apagado por defecto.
Estados: todo estado lleva texto además de color.
Lista: ocupa todo el ancho; una sola columna con nombre, descripción y visibilidad en cada fila y el filtro queda fijo al hacer scroll.
Barras de scroll: píldora lila sobre negro.
