ADELANTE

TAREA ÚNICA: AI-ARCH.2 — Corregir el mapa de arquitectura: fuentes y motor en el front.

Contexto: AI-ARCH.1 creó `web/public/proto/ai-architecture.html`, pero muestra `Grounding /
fuentes` del lado del Worker. La arquitectura correcta es: libro, catálogo, polar y pronóstico
quedan en el front como datos locales/offline; el motor de ruteo queda en el front; el Worker
solo consulta Internet como fuente viva y recibe un paquete de evidencia acotado desde el front.
La IA recomienda; el front calcula y aplica. AI-FE.2 sigue en validación: no tocarla.

Archivo:
- Modificar solo `web/public/proto/ai-architecture.html`.
- No tocar `web/public/proto/index.html`, `ai-flow.html`, `ai-console.html`, `web/src/`,
  `AGENTS.md`, `docs/` ni `queue/`.

Cambios obligatorios:
1. Sacar el nodo `Grounding / fuentes` del carril de IA/Worker.
2. Crear en el carril del front un nodo de fuentes locales:
   `Libro · Catálogo · Polar · Pronóstico`, con nota `local / offline`.
3. Dejar `Internet` como nodo separado del lado del Worker, con nota `fuente viva · fetch servidor`.
4. Mantener `Motor de ruteo` en el carril del front, con polar + pronóstico local y nota
   `crea ruta nueva; no modifica rutas de solo lectura`.
5. Mostrar el flujo correcto:
   - fuentes locales → consola (contexto de solo lectura);
   - consola → Worker con consulta + paquete de evidencia acotado (ruta, waypoints, citas,
     candidatos), no el libro entero;
   - Worker ↔ Internet;
   - Worker → consola con respuesta, citas separadas e intención tipada;
   - confirmación → motor del front → ruta nueva.
6. Corregir los textos de los pasos y las invariantes para que digan que el Worker no tiene
   copia del libro/catálogo ni calcula ruteo; solo consulta Internet y usa la evidencia que
   vino del front.
7. En `Sin Internet: IA apagada`, aclarar que fuentes locales, mapa, ficha, catálogo y motor
   siguen operativos; no hay respuestas guardadas ni acciones de IA.
8. Mantener controles play/pausa, anterior/siguiente, reinicio y velocidad. Sin dependencias ni
   recursos externos. Responsive 1440×1000 y 390×844.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` 262/262.
- Playwright 1440×1000 y 390×844: sin errores de consola; se ven `Libro · Catálogo · Polar ·
  Pronóstico` en el front, `Internet` en el Worker y `Motor de ruteo` en el front; controles
  siguen funcionando; estado sin Internet correcto.

Commit: `AI-ARCH.2: fuentes y motor en el front`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
