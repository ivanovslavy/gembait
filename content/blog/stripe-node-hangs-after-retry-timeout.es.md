El timeout en stripe-node sirve para cortar una petición que tarda demasiado. Entre las versiones 22.6.0 y 23.0.0, con el cliente HTTP basado en fetch, hacía otra cosa: tras un reintento exitoso, el temporizador del intento fallido seguía armado y los procesos Node de vida corta esperaban 80 segundos completos antes de salir. El trabajo estaba hecho; el proceso simplemente no terminaba.

El arreglo es actualizar. La lección es más amplia y merece cinco minutos si ejecutas llamadas a Stripe en scripts, tareas cron, tests o funciones serverless.

## El síntoma y a quién afecta

El informe es el [issue #2897 de stripe-node](https://github.com/stripe/stripe-node/issues/2897), del 15 de octubre de 2026: un script obtiene un cliente, lo imprime y se queda colgado 80 segundos, pero solo cuando el primer intento recibió un 5xx y el SDK reintentó. Un segundo informe independiente, [#2908](https://github.com/stripe/stripe-node/issues/2908), vio la misma cola de 80 segundos tras una ejecución de tests.

Lo que necesitas saber:

- stripe-node reintenta automáticamente las peticiones fallidas; `maxNetworkRetries` vale 1 por defecto.
- Cada petición tiene un `timeout`, de 80 000 ms por defecto, controlado por un temporizador.
- Ambos informes usan `Stripe.createFetchHttpClient()`. El `NodeHttpClient` por defecto ata su timeout al socket y no está afectado.

Estás expuesto en Deno, Bun o Cloudflare Workers, donde el cliente fetch es lo habitual, o en Node si lo elegiste expresamente.

## Por qué el timeout en stripe-node seguía armado

La regresión vino de un buen arreglo. Antes de 22.6.0 el temporizador se limpiaba al llegar las cabeceras, de modo que una conexión que se atascaba al enviar el cuerpo podía colgarse para siempre ([#2814](https://github.com/stripe/stripe-node/issues/2814)). El [PR #2815](https://github.com/stripe/stripe-node/pull/2815) mantuvo el temporizador armado hasta leer el cuerpo y lo liberaba en el código que lo lee.

La ruta de reintento nunca lee el cuerpo de la respuesta fallida. La descarta y envía una petición nueva. Nadie liberaba el temporizador anterior, así que el event loop de Node veía un timeout vivo y mantenía el proceso hasta que saltaba.

![Ilustración isométrica abstracta de un sobre descartado aún unido por un hilo luminoso a un temporizador: un reintento de stripe-node que deja su temporizador atrás](/images/blog/stripe-node-hangs-after-retry-timeout/mid.webp)

## El arreglo

El [PR #2895](https://github.com/stripe/stripe-node/pull/2895) llegó en **stripe-node 23.0.1 el 22 de octubre de 2026**. Las respuestas ganaron un método `dispose()` y la ruta de reintento lo llama antes de descartar una respuesta:

```ts
if (RequestSender._shouldRetry(res, requestRetries, maxRetries)) {
  res.dispose?.();
  return retryRequest(makeRequest, apiVersion, headers, requestRetries + 1);
}
```

`dispose()` limpia el temporizador, aborta el controlador de la petición y cancela el cuerpo no leído para que el socket vuelva al pool. Actualizar es todo el arreglo:

```bash
npm install stripe@latest   # 23.0.1 o posterior
```

Si hoy no puedes actualizar, baja el `timeout` a un valor acorde con tu carga; así limitas cuánto vive el temporizador huérfano. No pongas `maxNetworkRetries: 0` para esquivarlo. Cambiarías una salida lenta por pagos realmente fallidos.

## Tabla de versiones

| Versión de stripe-node | Cliente fetch | Cliente Node por defecto |
|---|---|---|
| hasta 22.5.0 | Sale bien, pero existe el cuelgue antiguo con el cuerpo (#2814) | No afectado |
| de 22.6.0 a 23.0.0 | La petición reintentada deja su temporizador armado | No afectado |
| 23.0.1 y posteriores | Corregido | No afectado |

## La lección para cualquier código

El bug es un cambio de propietario clásico. El arreglo de 22.6.0 trasladó «quién limpia el temporizador» de la llamada fetch a «quien lea el cuerpo». Era lo correcto. Pero cada ruta que descarta una respuesta sin leerla recibió una obligación nueva, y la ruta de reintento era una de ellas.

Cuando cambies la limpieza de automática a «alguien debe llamar a X», busca cada sitio que descarta el recurso: bucles de reintento, returns anticipados, ramas de error. Ahí se fugan temporizadores, sockets y descriptores de archivo. Una protección barata en los tests: falla la ejecución si quedan handles activos al terminar, que es justo como el sanitizer de tests de Deno detectó este caso.

Los reintentos también afectan a la idempotencia. Una llamada de creación reintentada debe llevar la misma clave, como se explica en [clave de idempotencia de Stripe tras el login](/es/blog/stripe-idempotency-key-breaks-after-login), y los eventos entrantes necesitan su propia protección: [idempotencia de webhooks de Stripe](/es/blog/stripe-webhook-idempotency-race-condition).

## Qué hacer mañana

- Ejecuta `npm ls stripe` en cada servicio y script que hable con Stripe.
- Si usas el cliente fetch y la versión está entre 22.6.0 y 23.0.0, actualiza a 23.0.1 o posterior.
- Define un `timeout` explícito acorde con tu carga en lugar de depender de 80 segundos.
- En CI, haz fallar los tests que dejen handles o temporizadores abiertos.
- Mantén `maxNetworkRetries` en 1 o más para las llamadas de pago.

Construir o revisar una integración de Stripe sobre tus propias cuentas forma parte de nuestro [servicio de integraciones de pago](/es/pricing/payment-integrations).

## Preguntas frecuentes

### ¿Afecta al cliente HTTP de Node por defecto?

No. El cliente por defecto aplica el timeout al socket y desaparece con la petición. El bug requiere `createFetchHttpClient()`.

### ¿Qué versiones están afectadas?

De 22.6.0 a 23.0.0 con el cliente fetch. El arreglo está en 23.0.1, publicada el 22 de octubre de 2026, y en las versiones posteriores.

### Mis tests de Deno avisan de un temporizador fugado tras una llamada a Stripe. ¿Es el mismo bug?

Muy probablemente, si la llamada se reintentó. Actualiza a 23.0.1 o posterior. Si usas un mock de fetch, asegúrate de que devuelve un `Response` real con cuerpo, porque el arreglo cancela ese cuerpo.
