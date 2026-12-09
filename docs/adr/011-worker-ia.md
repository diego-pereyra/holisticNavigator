# ADR-011: Worker de IA — excepción acotada a ADR-002

**Estado:** Aceptado · **Fecha:** 2026-12-09 · **Revisa:** ADR-002 (sin backend) · **Relacionado:** AI-ARCH.1/2/3, AI-DATA.1/2

## Contexto

La IA necesita dos cosas que el front no puede tener: claves de proveedores (NVIDIA NIM) y un
punto único para elegir proveedor, limitar abuso y validar la salida. Poner la clave en el
navegador la expone; llamar a NIM directo desde el navegador además choca con CORS y con el
control de cuota. ADR-002 prohíbe un backend propio para sesión, datos y clima.

La IA no es sesión, no es dato del barco y no es ruteo. Es una función opcional: si el Worker no
está, la app sigue funcionando sin IA.

## Decisión

Un único Worker de Cloudflare, `hn-ai`, **sin estado**, con este alcance exclusivo:

1. Recibe una consulta y un paquete de evidencia del front.
2. Valida tamaño, forma y origen.
3. Aplica un límite de consultas por IP hasheada (binding de rate limit; no se guarda la IP).
4. Elige proveedor: **Workers AI primario**, **NVIDIA NIM secundario**.
5. Valida que la salida sea un `RouteProposal` v1 con `parseRouteProposal` (mismo contrato del front).
6. Devuelve la propuesta y metadatos del proveedor. No guarda prompts, respuestas ni datos del barco.

Queda explícitamente fuera del Worker:

- sesión, cuentas, sincronización o base de datos;
- rutas propias, libro, catálogo, polar, pronóstico o bitácora;
- cálculo de ruteo o geometría (lo hace el motor del front);
- generación de GPX (lo serializa el front);
- cualquier clave en el front o en el repositorio.

## Consecuencias

- **Positivas:** las claves quedan del lado servidor; el front no cambia su arquitectura local;
  hay un solo lugar para rate limit, fallback y validación; apagar el Worker deja la app intacta.
- **Negativas:** la IA deja de ser 100 % offline (el resto sigue siéndolo); hay una dependencia
  operativa nueva (Cloudflare) y un costo variable de inferencia.
- **Límite:** el Worker no puede crecer hacia sync, clima o datos del usuario sin una ADR nueva.
  ADR-002 sigue vigente para todo lo demás.

## Alternativas descartadas

| Alternativa | Motivo |
|---|---|
| Llamar a NIM desde el navegador con la clave embebida | Expone la clave y no hay control de cuota |
| Proxy de IA dentro de Pages | Pages es estático; no ejecuta código de servidor |
| Backend completo propio para IA + datos | Contradice ADR-002 y mete operación innecesaria |
| Solo Workers AI, sin NIM | Sin fallback cuando el modelo o la cuota fallan |
| Guardar prompts/respuestas para “mejorar” | Privacidad: la consulta del barco no se persiste |
