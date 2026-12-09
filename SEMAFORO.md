ADELANTE

TAREA ÚNICA: AI-ARCH.3 — Reconstruir el mapa de arquitectura por límites reales de ejecución.

Contexto: las versiones AI-ARCH.1/2 usaban carriles conceptuales (`front`, `IA`, `deploy`) y no
representaban bien la arquitectura real. La IA no es una capa: es una función que vive en el
navegador + Worker. Las fuentes no son una capa: son propiedad de los datos. AI-FE.2 sigue en
validación y no se toca.

Archivo:
- Reescribir solo `web/public/proto/ai-architecture.html`.
- No tocar `web/public/proto/index.html`, `ai-flow.html`, `ai-console.html`, `web/src/`,
  `AGENTS.md`, `docs/` ni `queue/`.

El mapa debe mostrar cuatro cajas de ejecución, no carriles:
1. **Navegador (cliente):** contiene front base, consola IA, motor de ruteo y datos locales
   (libro, catálogo, polar, pronóstico, IndexedDB/Cache). Es el único que calcula rutas y aplica
   cambios. Funciona offline.
2. **Cloudflare Worker:** endpoint sin estado; valida intención, aplica rate limit, elige
   proveedor y consulta Internet. No calcula ruteo, no tiene copia del libro/catálogo y no guarda
   conversaciones. Las claves viven acá, del lado servidor.
3. **Proveedores de IA:** Workers AI como primario y NVIDIA NIM como secundario con registry de
   modelos y fallback ante 429/5xx/timeout. Si ambos fallan, IA apagada.
4. **Internet:** fuentes vivas que solo consulta el Worker.

Relaciones obligatorias:
- Navegador → Worker (HTTPS): consulta + contexto de solo lectura + paquete de evidencia acotado
  (ruta, waypoints, citas, candidatos). No se manda el libro entero.
- Worker → Navegador: respuesta, citas separadas e intención tipada.
- Worker ↔ Proveedores; Worker ↔ Internet.
- Dentro del navegador: datos locales → front/motor; consola ↔ front (contexto solo lectura);
  confirmación → motor → ruta nueva; la ruta original de solo lectura queda intacta.
- El motor calcula números de navegación; la IA solo recomienda.
- Deploy como carril separado, fuera del runtime: GitHub Actions → build/test → Cloudflare Pages
  (front) + Cloudflare Worker. Secretos fuera del repo y del front.

Animación:
- Paquetes animados entre cajas, con play/pausa, anterior/siguiente, reinicio y velocidad.
- Secuencia mínima: pedido sin ruta → navegador arma contexto/evidencia → HTTPS al Worker →
  validación/rate limit → Workers AI → fallback NIM si falla → Worker consulta Internet →
  respuesta con citas/intención → preview y confirmación en la consola → motor del navegador crea
  ruta nueva.
- Estado `Sin Internet: IA apagada`: no hay Worker/modelos/respuestas guardadas; navegador, datos
  locales, mapa, ficha y motor siguen operativos.
- Carril de deploy animado aparte, sin mezclarse con el flujo de usuario.
- No mostrar tokens/API keys/secrets; solo `secret servidor`.
- No usar carriles `front`/`IA`/`deploy` como si fueran capas de ejecución. El deploy sí puede ser
  un carril aparte.

UI: español rioplatense, estética náutica oscura, sin emojis, targets ≥ 44 px. Responsive
1440×1000 y 390×844; en celular las cuatro cajas se apilan sin romper la animación.

Criterio de aceptación:
- `bash scripts/build-web.sh` OK.
- `cd web && npm test` 262/262.
- Playwright 1440×1000 y 390×844: sin errores de consola; se ven las cuatro cajas (Navegador,
  Worker, Proveedores, Internet), el motor dentro del navegador, Internet fuera del Worker y el
  carril de deploy separado; controles funcionan; estado sin Internet correcto.

Commit: `AI-ARCH.3: reconstruir mapa de arquitectura`.

Al terminar: `npm test` en `web/`, build, commit, `git push origin main` y escribir
`Status:done` como última línea de este archivo.

Status:done
