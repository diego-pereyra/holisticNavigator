ADELANTE

TAREA ÚNICA: AI-FE.1 — contrato de interacción IA ↔ front y diagrama animado.

Contexto: el front base UX-M A ya está validado y no se toca. La IA va como capa separada,
con su propio front, y se monta encima cuando el front base esté terminado. Esta tarea NO
implementa el Worker ni la IA real: deja cerrado el contrato y el diagrama que el front de IA
debe respetar. El Worker, el grounding y las credenciales van en tareas posteriores.

Archivos:
- `web/public/proto/ai-flow.html` (ya existe con cambios sin commitear: tomarlo como base y corregirlo).
- `web/public/proto/index.html` (agregar un enlace discreto “Flujo IA” en el topbar).

El diagrama debe mostrar 12 pasos y estas reglas:
1. La IA solo funciona con Internet. Sin red se apaga completa: no hay consulta, no hay respuesta,
   no hay acciones de IA. El front base sigue funcionando.
2. La IA recibe un `FrontContext` de solo lectura (ruta activa, variante, waypoint, posición,
   mes, zoom y si la ruta es del libro o propia). No toca el DOM ni las señales del front.
3. La IA puede crear una ruta nueva a partir de libro/catálogo + Internet. Ejemplo:
   “en buena época quiero ir de San Martín a Punta Cana”.
4. Antes de proponer, la IA pregunta el puerto de salida y el de llegada entre opciones concretas.
5. La propuesta usa la época, la ruta conocida y suma waypoints de aproximación al puerto elegido.
6. Nada se aplica solo: siempre hay preview y confirmación explícita.
7. Cualquier cambio sobre una ruta de solo lectura (libro/catálogo) crea una ruta nueva; la
   original nunca se modifica.
8. La IA devuelve respuesta, citas/fuentes e intención tipada; el front valida y aplica.
9. El Worker guarda la clave del modelo del lado servidor; la app no guarda conversaciones.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `ai-flow.html` abre en 1440×1000 y 390×844, sin errores de consola.
- Se ven los 12 pasos, autoplay, anterior/siguiente y modo sin red con la IA apagada.
- El enlace “Flujo IA” funciona desde `proto/index.html`.

Commit: `AI-FE.1: contrato de interacción IA-front`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
