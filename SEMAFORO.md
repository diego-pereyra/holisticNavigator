ADELANTE

TAREA ÚNICA: AI-FE.2 — Consola IA propia (demo) sobre el front base, sin Worker real.

Contexto: AI-FE.1 cerró el contrato y el diagrama animado. El front base UX-M A ya está
validado y NO se toca. La IA va como capa separada, con su propio frente, montada encima del
prototipo cuando el front base esté terminado. Esta tarea implementa la consola visual y el
flujo de interacción con datos simulados. NO implementa Worker, claves, red real ni grounding:
eso queda para AI-BE.1.

Archivos:
- Nuevo `web/public/proto/ai-console.html` (HTML/CSS/JS propio, sin framework ni dependencias).
- `web/public/proto/index.html`: agregar enlace discreto “Consola IA” en el topbar.
- No tocar `web/src/`, `AGENTS.md`, `docs/` ni `queue/`.

La consola debe mostrar estos estados y reglas:
1. Escritorio/tablet: panel lateral derecho de 380–420 px sobre el mapa/prototipo, sin
   reemplazar la ficha. Celular: hoja casi completa sobre el front, con cierre claro; al
   cerrar se vuelve al estado anterior. Abrir/cerrar con botón y `Esc`.
2. En línea vs sin conexión: sin Internet la IA se apaga completa; no hay respuestas
   guardadas, no hay consulta, no hay acciones de IA. El front base sigue operativo.
3. Sin ruta seleccionada: contexto `Sin ruta · posición/mes`; permite pedir un viaje
   origen → destino sin exigir una ruta previa.
4. Flujo de ejemplo hasta preview: “El Pireo → Catania para Reyes (5/1 antes de 21:00)”.
   La IA pregunta puertos si faltan, pregunta el momento de salida (ya, fecha exacta o
   ventana) y, si el pedido es “llegar antes de”, razona hacia atrás. El margen lo decide
   la IA. La polar del barco se toma del contexto; no se pregunta velocidad si está cargada.
5. La recomendación es de la IA; el motor de ruteo es una herramienta auditable. La consola
   muestra escenarios, ETA, margen y fuentes separadas (`Libro`, `Catálogo`, `Internet`).
   Al ser demo, los números van rotulados “demo” y no se presentan como pronóstico real.
6. Preview de ruta nueva: puertos, ventana de salida, llegada estimada, waypoints de
   aproximación y fuentes. Botones `Crear ruta nueva` / `Cancelar`. Nada se aplica solo;
   la ruta original de solo lectura queda intacta. Al confirmar, mostrar “Ruta nueva creada
   (demo)” y que la original no cambió.
7. Si falta polar o fecha: estado de pregunta, sin preview.
8. No guardar conversaciones; dejar una nota visible.

UI: español rioplatense, estética náutica oscura, targets ≥ 44 px, sin emojis, sin siglas
internas. Verificar 1440×1000 y 390×844.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` 262/262.
- Playwright: sin errores de consola; abrir/cerrar; modo sin red con IA apagada; flujo sin
  ruta hasta preview del ejemplo; confirmar crea la ruta demo y aclara que la original no cambió.
- Enlace “Consola IA” funciona desde `proto/index.html`.

Commit: `AI-FE.2: consola IA sobre el front`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
