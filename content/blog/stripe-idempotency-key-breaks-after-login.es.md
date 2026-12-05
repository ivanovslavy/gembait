Una clave de idempotencia de Stripe debería evitar los cobros dobles. Mal construida, hace otra cosa: bloquea a clientes que quieren pagar. El síntoma clásico es un checkout que funciona para invitados y falla con `400 idempotency_error` en cuanto alguien inicia sesión a mitad de compra. En Stripe no hay nada roto. Simplemente la clave ya no describe la petición a la que va unida.

Aquí está la regla que aplica Stripe, por qué el inicio de sesión la activa y cómo construir una clave estable cuando debe serlo y que cambie cuando hace falta.

## Qué promete realmente la clave

Cuando tu servidor crea un PaymentIntent, la red puede perder la respuesta después de que Stripe ya haya actuado. Reintentar a ciegas podría cobrar dos veces. Por eso envías la cabecera `Idempotency-Key`. Si Stripe ve la misma clave otra vez, no ejecuta la petición de nuevo: devuelve la respuesta guardada. Stripe conserva las claves al menos 24 horas.

Lo que se suele pasar por alto: Stripe también guarda los parámetros de la primera petición y compara con ellos cada petición posterior con la misma clave. Si difieren, la rechaza. Según la [referencia de peticiones idempotentes](https://docs.stripe.com/api/idempotent_requests), la clave queda ligada a los parámetros originales. El error dice:

```
Keys for idempotent requests can only be used with the same parameters
they were first used with.
```

Así que una clave no es una etiqueta para «este pedido». Es la huella de una petición concreta.

## Por qué el login rompe la clave de idempotencia de Stripe

El [issue #3903 de Vendure](https://github.com/vendurehq/vendure/issues/3903) muestra la reproducción más limpia:

1. Un invitado empieza el checkout; el servidor crea un PaymentIntent.
2. El invitado inicia sesión. Mismo carrito, mismo pedido.
3. El servidor vuelve a crear el PaymentIntent, ahora con el campo `customer`.
4. Stripe responde `400 idempotency_error`.

La clave se construía con `orderCode + amount`. Iniciar sesión no cambia ninguno de los dos, así que la clave seguía igual mientras el cuerpo de la petición ganaba `customer`. Misma clave, parámetros distintos: Stripe hizo exactamente lo que documenta. El mismo error aparece en muchos otros proyectos y lenguajes, siempre por la misma causa.

![Ilustración isométrica abstracta de dos sobres casi idénticos con la misma etiqueta, uno con una pieza extra, rechazados en un control como idempotency_error de Stripe](/images/blog/stripe-idempotency-key-breaks-after-login/mid.webp)

## El arreglo equivocado y el correcto

La tentación es generar una clave aleatoria en cada clic. El error desaparece, y la protección también. Un doble clic o un reintento automático llevan ahora dos claves distintas, y Stripe crea dos PaymentIntents. Un `400` visible se convierte en un cobro doble silencioso.

El arreglo correcto es que la clave sea honesta: que incluya cada dato que define «el mismo pago», y nada más.

```js
import { createHash } from 'node:crypto';

function paymentKey({ orderCode, amount, currency, customerId }) {
  const fingerprint = JSON.stringify({
    orderCode, amount, currency, customer: customerId ?? 'anon',
  });
  const hash = createHash('sha256').update(fingerprint).digest('hex').slice(0, 24);
  return `pi_v2_${orderCode}_${hash}`; // sube v2 cuando cambie la huella
}
```

Ahora el intento como invitado y el intento con sesión iniciada reciben claves distintas, porque son peticiones distintas. Dos clics del mismo cliente sobre el mismo pedido comparten una clave y no pueden cobrar doble. Un cupón o un nuevo método de envío cambian el importe, así que también obtienen una clave nueva, que es lo que quieres.

## Tabla de diseño de la clave

| Dato | ¿En la clave? | Por qué |
|---|---|---|
| ID de pedido o carrito | Sí | Define de qué compra se trata |
| Importe y moneda | Sí | Cupones y envío los cambian |
| ID de cliente (o `anon`) | Sí | El login lo añade a la petición |
| Metadata que envías | Sí, o mantenla fija | Stripe también la compara |
| Marca de tiempo o valor aleatorio | No | Destruye la protección ante reintentos |
| Versión | Sí, como prefijo | Permite cambiar la huella con seguridad |

Fíjate en la dirección: esta clave protege las peticiones que tú envías a Stripe. Los eventos que Stripe te envía necesitan su propia protección, explicada en [idempotencia de webhooks de Stripe](/es/blog/stripe-webhook-idempotency-race-condition). Y los reintentos dentro del propio SDK tienen sus sorpresas: mira [timeout en stripe-node tras un reintento](/es/blog/stripe-node-hangs-after-retry-timeout).

## Qué hacer mañana

- Localiza cada sitio donde asignas `idempotencyKey` y anota con qué campos se construye.
- Compara esa lista con todos los parámetros de la misma llamada. Lo que pueda cambiar entre intentos entra en la clave o se mantiene fijo.
- Sustituye las cadenas pegadas a mano por una huella con hash y un prefijo de versión.
- Prueba el flujo: checkout como invitado, inicio de sesión, pagar de nuevo. Espera éxito y un PaymentIntent por cada petición distinta.
- Prueba un doble clic con sesión iniciada. Espera un único cobro.

Si prefieres que revisemos todo el checkout sobre tus propias cuentas de Stripe y PayPal, consulta nuestro [servicio de integraciones de pago](/es/pricing/payment-integrations).

## Preguntas frecuentes

### ¿Qué significa el error de «same parameters»?

Stripe ya ha visto esta clave con otros parámetros. Guardó los datos de la primera petición y rechaza cualquier petición posterior con la misma clave que no coincida. La tarjeta no se toca; la petición queda bloqueada.

### ¿Genero una clave aleatoria para cada petición?

No. Eso elimina la protección contra cobros dobles en reintentos y dobles clics. Mantén la clave estable para un pago lógico y cámbiala solo cuando cambien los datos del pago.

### ¿Cuánto tiempo recuerda Stripe una clave?

Al menos 24 horas. Después la clave puede eliminarse y reutilizarla inicia una petición nueva, así que importa dentro de una sesión de checkout.
