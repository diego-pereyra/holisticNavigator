# ADR-012: Historial de chat IA anónimo en KV

**Estado:** Aceptado · **Fecha:** 2026-12-11 · **Revisa:** ADR-011 (Worker de IA sin estado) · **Relacionado:** AI-CHAT.1

## Contexto

El chat de IA itera dentro de **una conversación**: varias vueltas refinan una propuesta y la
conversación termina cuando el navegante la aplica como ruta. La ruta aplicada queda activa y
visible; una conversación nueva puede partir de ella y de la posición actual. Guardar el hilo solo
en la pestaña pierde ese contexto al recargar; guardarlo en el Worker exige una decisión de
identidad y retención. El Worker `hn-ai` hoy es stateless y ADR-002 prohíbe backend de sesión,
datos y clima.

El historial no es una cuenta ni sincronización de rutas: es un hilo corto de consultas y
propuestas para poder iterar. La app sigue funcionando sin IA y sin historial.

## Decisión

Agregar al Worker `hn-ai` un binding **opcional** de KV:

```toml
[[kv_namespaces]]
binding = "AI_CHAT"
id = "aa449d78a5084c838a8c38cb4b450c46"
```

- **Identidad anónima por dispositivo:** el front genera un UUID (`crypto.randomUUID`) y lo guarda
  en el store local de la app como `hn.aiDevice`. El Worker solo guarda `sha256(deviceId)`, nunca
  la IP ni el UUID en claro.
- **Conversación:** `conversationId` UUID por hilo, guardado en el store local como
  `hn.aiConversation`. Clave KV: `chat:<sha256(deviceId)>:<conversationId>`.
- **Contenido:** últimos 20 mensajes (`user`/`assistant`), texto de la explicación y la última
  `RouteProposal`. Al modelo solo se le pasan los últimos 6 turnos y la propuesta anterior. No se
  guarda la evidencia completa, la posición ni datos de la bitácora.
- **Ruta activa:** se envía **solo al empezar una conversación nueva** y el Worker la guarda como
  snapshot del hilo. Las vueltas siguientes usan la propuesta anterior, no vuelven a mandar la
  ruta activa. Si se aplica una ruta, la conversación termina; la próxima conversación toma la
  ruta activa nueva.
- **Retención:** TTL corto de **1 hora** en cada escritura, como red de seguridad para una
  conversación abandonada; no hay retención de 30 días. Aplicar la propuesta **cierra la
  conversación** y borra su hilo de inmediato: queda la ruta activa y una conversación nueva puede
  partir de ella. También hay borrado manual desde la UI (`DELETE /v1/chat`).
- **Alcance:** solo chat IA. No hay cuentas, sync de rutas, catálogo ni clima. ADR-002 sigue
  vigente para todo lo demás.
- **Degradación:** si el binding `AI_CHAT` no existe o falla, el chat sigue funcionando sin
  historial y avisa “historial no disponible”. No se pierde la generación.

## Consecuencias

- **Positivas:** el hilo sobrevive a recargas y cambios de pestaña; se puede continuar desde el
  mismo dispositivo; no hay login; el borrado es explícito; el costo es un KV pequeño con TTL.
- **Negativas:** el Worker deja de ser 100 % stateless (excepción acotada); hay datos de consulta
  anónimos por hasta 1 hora si la conversación se abandona; el historial no se comparte entre
  dispositivos.
- **Privacidad:** no se guarda IP, no se guarda el UUID en claro, no se guardan rutas propias ni
  bitácora. La propuesta contiene waypoints porque es el objeto que el navegante pidió.

## Alternativas descartadas

| Alternativa | Motivo |
|---|---|
| Solo `localStorage` | No es online: se pierde al cambiar de dispositivo y no cumple el pedido |
| D1 con tablas | Schema y migraciones para un hilo corto; KV alcanza |
| Durable Object | Coordinación que este caso no necesita; más superficie operativa |
| Cuenta/login | ADR-010 lo deja postergado; el historial no justifica identidad |
| Guardar todo el hilo sin TTL | Más datos personales y costo sin beneficio |
