ADELANTE

TAREA ÚNICA: BUG-NAV.1 — El próximo waypoint sigue el rumbo al destino.

Contexto: reportado 2026-12-10, postergado de AI-CHAT.1. Al activar una ruta y estar cerca de
ella, `navigate()` elige el waypoint más cercano —a veces uno ya pasado— en vez del siguiente en
el sentido de avance hacia el destino. La navegación tiene que respetar la dirección de la ruta
desde el waypoint de salida hasta el de llegada: nunca puede marcar como “próximo” un punto que
ya quedó atrás.

Archivos permitidos:
- `web/src/core/navigation.ts` y `web/src/core/navigation.test.ts`.
- `web/src/ui/app.ts` solo si hace falta ajustar el consumo de `NavFix` en `activeNav`,
  `remainingToDest` o el cálculo de millas restantes.
- `SEMAFORO.md`: solo `Status:done` al final.
- No tocar `AGENTS.md`, `docs/`, `queue/`, `BLOCKERS.md`, `.opencode/`, `sponsors/`, ni cambios
  ajenos. No rehacer AI-CHAT.1 ni tocar el Worker de IA.

Contrato que NO cambia:
- `navigate(track, lat, lon): NavFix | null` con los mismos campos (`nextIndex`, `nextName`,
  `nextIsDest`, `nextCorrected`, `nextLon`, `nextLat`, `bearingDeg`, `distanceNm`, `xteNm`,
  `alongNm`, `legNm`, `legIndex`).
- La ruta se recorre en el orden de `track.coords`: índice 0 = salida, último índice = destino.
- `xteNm` conserva el signo actual (positivo a estribor, negativo a babor) y `project()` sigue
  disponible con la misma firma.

Algoritmo:
1. Calcular, para cada tramo `i` (`coords[i]` → `coords[i+1]`), la distancia perpendicular al
   segmento con `project()`. Si la proyección cae fuera del tramo (`alongNm < 0` o
   `alongNm > legNm`), la distancia al tramo es la distancia al extremo más cercano; si cae
   dentro, es `abs(xteNm)`.
2. Elegir el tramo con **menor distancia al segmento**. En empate (dentro de 0,1 nm) gana el
   tramo con mayor progreso acumulado desde la salida (`suma de legNm anteriores + alongNm
   dentro del tramo`), y si sigue empatado, el de mayor índice. Así, al estar encima de un
   waypoint compartido por dos tramos, se elige el tramo saliente, no el entrante.
3. Fijar `legIndex = i` y `nextIndex = min(i + 1, n - 1)`. Nunca elegir el waypoint entrante
   cuando la posición está más allá de él en el sentido de avance, aunque esté más cerca.
4. `alongNm` devuelto se recorta a `[0, legNm]` del tramo elegido (evita distancias restantes
   negativas en `remainingToDest`). `xteNm` y `legNm` son los del tramo elegido; si la
   proyección cae fuera del tramo, `xteNm` se conserva con signo.
5. Si la posición está antes del primer waypoint (o sobre él), `nextIndex = 1`.
   Si está más allá del último waypoint, `nextIndex = n - 1` y las millas restantes son 0.

Tests nuevos en `navigation.test.ts` (además de los existentes):
- Posición antes del primer waypoint y sobre el primer waypoint → `nextIndex = 1`.
- Posición en medio de un tramo → `nextIndex = i + 1`, con XTE coherente.
- Posición apenas pasada un waypoint intermedio, pero más cerca de él que del siguiente →
  `nextIndex` es el siguiente hacia el destino, nunca el pasado.
- Posición justo encima de un waypoint intermedio compartido por dos tramos → gana el tramo
  saliente por progreso, `nextIndex = i + 1`.
- Posición después del destino → `nextIndex = n - 1`, `alongNm <= legNm`, millas restantes 0.
- Tramo con giro pronunciado/cerca de dos tramos: elige el sentido de avance, no el punto más
  cercano detrás.

Aceptación:
- `cd web && npm test` verde (incluye `navigation.test.ts` y `kinematics.test.ts`).
- `bash scripts/build-web.sh`, `bash scripts/budget.sh` y
  `npx tsc --noEmit -p web/tsconfig.json` verdes.
- Commit `BUG-NAV.1: el próximo waypoint sigue el rumbo al destino`, push a `origin/main`.
- Verificar `Deploy to GitHub Pages` en success (smoke real).
- La ficha de ruta activa sigue mostrando tramo, XTE y ETA coherentes; no se inventan nombres
  de capas, colores ni claves.

Al terminar: tests, build, commit, push, verificar CI y escribir `Status:done` como última línea
de este archivo.

Status: ready
