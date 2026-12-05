Si tu servicio Node.js empezó a fallar con ERR_STREAM_PREMATURE_CLOSE en node-fetch justo después de actualizar el runtime, el servidor del otro lado probablemente está bien. El error vino de una colisión entre una corrección de seguridad de Node.js y una vieja heurística de node-fetch@2, una librería que muchos proyectos ejecutan sin saberlo. Este artículo explica el mecanismo, qué versiones están afectadas y qué cambiar para que la próxima versión de seguridad no tumbe tu servicio.

## Cómo se veía el error

El mensaje apunta al servidor remoto:

```
FetchError: Invalid response body while trying to fetch https://www.googleapis.com/drive/v3/files: Premature close
  code: 'ERR_STREAM_PREMATURE_CLOSE'
```

El informe público, [nodejs/node#63989](https://github.com/nodejs/node/issues/63989), mostró caminos de código independientes fallando a la vez: llamadas a Google Drive con `googleapis`, URLs firmadas de `@google-cloud/storage` y el login de `firebase-tools`. Tenían una cosa en común. Todos pasan por `gaxios`, que usa `node-fetch@2` con un `http.Agent` keep-alive, un pool que reutiliza conexiones TCP entre peticiones. Volver a Node 24.16.0 hacía desaparecer el error. Node 24.17.0, parte de la versión de seguridad del 18 de junio de 2026, lo traía de vuelta.

## Por qué apareció ERR_STREAM_PREMATURE_CLOSE en node-fetch tras un parche de seguridad

Dos piezas de código, escritas con años de diferencia, chocaron:

| Capa | Qué hacía | Por qué era razonable |
|---|---|---|
| Node.js 24.17.0 (corrección de CVE-2026-48931) | añadía un listener de `'data'` a cada socket keep-alive inactivo para destruirlo si llegan bytes inesperados | cierra el "response queue poisoning", donde bytes adelantados del servidor se asignan a la siguiente petición |
| node-fetch@2 | cuenta los listeners de `'data'` extra en el socket para detectar una respuesta chunked cortada | una heurística que funcionó años, señalada como riesgo de falsos positivos en [node-fetch#1767](https://github.com/node-fetch/node-fetch/issues/1767) en 2023 |

El nuevo listener de protección hacía que node-fetch concluyera que una respuesta completa se había cortado, así que lanzaba el error con respuestas que habían llegado byte a byte. Normalmente la primera petición en un socket nuevo funcionaba y las siguientes en el socket reutilizado fallaban, por eso el bug parecía intermitente en servicios tranquilos y constante en los cargados.

![Ilustración isométrica abstracta de una conexión keep-alive de node-fetch donde un pequeño sensor en una tubería inactiva dispara una falsa señal de corte](/images/blog/node-fetch-err-stream-premature-close/mid.webp)

## La solución

El núcleo de Node lo corrigió en el [PR #64004](https://github.com/nodejs/node/pull/64004), fusionado el 20 de junio de 2026. La protección se mantiene, así que la CVE sigue cerrada, pero ahora usa un hook de lectura interno que otro código no puede ver ni contar. Las versiones reparadas son:

- Node 24.x: **24.18.0** o posterior
- Node 22.x: **22.23.1** o posterior
- Node 26.x: **26.4.0** o posterior

No te quedes en 24.16.0. Volver atrás oculta el error pero elimina todas las correcciones de la versión de seguridad de junio. Si no puedes actualizar durante unos días, hay dos puentes honestos:

```js
// 1) Desactiva temporalmente keep-alive en el cliente afectado (más lento, pero correcto)
const { Agent } = require('node:http');
const agent = new Agent({ keepAlive: false });

// 2) Donde el código sea tuyo, usa el fetch integrado de Node (undici)
const res = await fetch(url);
```

El `fetch` integrado nunca se vio afectado, porque undici no usa el pool de sockets heredado de `http.Agent` ni la comprobación de listeners de node-fetch.

## La lección: saber qué código abre tus sockets

El análisis apunta a dos hábitos que vale la pena adoptar.

**Los clientes HTTP transitivos forman parte de tu superficie de ataque y de fallo.** Casi nadie eligió node-fetch@2 aquí. Llegó a través de `gaxios`, dentro de `googleapis`, dentro de otras herramientas. `npm ls node-fetch` tarda segundos y te dice si estás expuesto a este tipo de bug.

**Actualiza el runtime por etapas, incluso con parches de seguridad.** Aplicar los parches rápido es lo correcto. El riesgo es aplicarlos en todas partes en el mismo minuto. Lleva la nueva versión de Node primero a un servicio o una instancia, vigila los errores un día y luego continúa. El coste en tiempo es pequeño comparado con una caída de todos los servicios.

| Comprobación | Comando o acción |
|---|---|
| ¿Está node-fetch@2 en el árbol? | `npm ls node-fetch` o `pnpm why node-fetch` |
| ¿Qué Node corre en producción? | `node --version` dentro de la imagen desplegada, no en el portátil |
| ¿Está fijada la versión? | etiqueta exacta como `node:24.18.0-slim`, no `node:24-slim` |
| ¿Hay un paso canary? | un servicio o instancia recibe primero las versiones nuevas |

## Qué hacer mañana

1. Ejecuta `npm ls node-fetch` en cada servicio y anota dónde aparece la versión 2.
2. Revisa la versión de Node en tus imágenes de producción y pasa a 24.18.0, 22.23.1, 26.4.0 o posterior.
3. Fija versiones exactas del runtime en los Dockerfile para que las actualizaciones sean deliberadas.
4. Añade una etapa canary para actualizaciones del runtime en tu pipeline de despliegue.
5. Donde el código sea tuyo, sustituye node-fetch@2 por el `fetch` integrado.

La higiene de dependencias y las actualizaciones seguras forman parte de cómo montamos servicios en nuestro trabajo de [backend y APIs con Node.js](/es/pricing/backend-apis). Lectura relacionada: por qué un [pool de conexiones node-postgres](/es/blog/node-postgres-connection-pool-exhaustion) puede agotarse bajo carga.

## Preguntas frecuentes

### ¿Debo volver a Node 24.16.0?

Solo durante horas, no semanas. Elimina el error pero también las correcciones de seguridad de junio de 2026. Actualiza hacia delante, a una versión reparada.

### ¿Afecta esto al fetch integrado de Node?

No. El fetch integrado usa undici, que no comparte sockets con el pool heredado de `http.Agent` ni cuenta listeners.

### ¿Cómo sé si me afectó?

Estuviste expuesto si node-fetch@2 está en tus dependencias, usa un agente keep-alive y en producción corrió Node 24.17.0, 22.23.0 o 26.3.1.
