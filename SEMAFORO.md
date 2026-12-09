ADELANTE

TAREA ÚNICA: AI-ARCH.1 — Mapa animado de la arquitectura IA.

Contexto: AI-FE.1 (contrato/diagrama de flujo) y AI-FE.2 (consola demo) ya existen.
AI-FE.2 sigue en validación: esta tarea NO la cierra ni la modifica. Ahora hace falta un
mapa de arquitectura animado, separado del diagrama de flujo, que muestre cómo encajan el
front base, la consola IA, el Worker de Cloudflare, Workers AI, NVIDIA NIM, el motor de
ruteo, las fuentes y el deploy por GitHub Actions. El front base UX-M A no se toca.

Archivos:
- Nuevo `web/public/proto/ai-architecture.html` (HTML/CSS/JS/SVG propio, sin framework ni
  dependencias externas; no cargar librerías de animación).
- `web/public/proto/index.html`: agregar enlace discreto `Arquitectura IA` en el topbar,
  junto a `Flujo IA`, `Consola IA` y `Auditoría`.
- No tocar `web/src/`, `AGENTS.md`, `docs/`, `queue/` ni los HTML existentes salvo el enlace.

El mapa debe mostrar estas capas y relaciones:
1. Usuario / Front base: mapa, ficha, catálogo, motor de ruteo con polar del barco.
2. Consola IA: panel propio, contexto de solo lectura, preview, confirmación; sin acceso al
   DOM del mapa ni a las señales.
3. Cloudflare Worker: endpoint único, validación de intención, rate limit, sin persistencia
   de conversaciones, claves solo del lado servidor.
4. Proveedores: Workers AI como primario; NVIDIA NIM como secundario con registry de
   modelos y fallback ante 429/5xx/timeout. Si ambos fallan, IA apagada.
5. Fuentes/grounding: Libro, Catálogo, Internet y Pronóstico; la respuesta vuelve con citas
   separadas y una intención tipada.
6. Motor de ruteo: recibe la orden confirmada, calcula con polar + pronóstico y crea una
   ruta nueva; nunca modifica una ruta de solo lectura.
7. Deploy: GitHub Actions → Wrangler → Cloudflare; secrets de Cloudflare y NIM fuera del
   repo y fuera del front.

Animación:
- Paquetes/líneas animadas entre nodos, con play/pausa, paso anterior/siguiente, reinicio y
  velocidad. Debe poder recorrerse paso a paso sin depender de autoplay.
- Secuencia mínima: pedido sin ruta → consola toma contexto → Worker valida → Workers AI →
  fallback NIM si falla → grounding/citas → preview → confirmación → motor crea ruta nueva.
- Incluir un estado separado `Sin Internet: IA apagada` donde se ve que el front base sigue
  operativo y no hay respuestas guardadas.
- Incluir el carril de CI/CD (GitHub Actions → Cloudflare) animado aparte del flujo de usuario.
- Mostrar claramente qué calcula el motor y qué recomienda la IA; el Worker no inventa
  números de navegación.
- No mostrar tokens, API keys ni valores de secrets. Solo etiquetas `secret servidor`.

UI: español rioplatense, estética náutica oscura coherente con `ai-flow.html`, sin emojis,
sin siglas internas, targets ≥ 44 px. Responsive: 1440×1000 y 390×844 (en celular puede
apilarse verticalmente con scroll interno, sin romper la animación).

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` 262/262.
- Playwright en 1440×1000 y 390×844: sin errores de consola; enlace `Arquitectura IA`
  funciona; play/pausa, siguiente/anterior y reinicio responden; se ve el fallback NIM y el
  estado sin Internet.
- Sin recursos externos ni dependencias nuevas.

Commit: `AI-ARCH.1: mapa animado de arquitectura`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
