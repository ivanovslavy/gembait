Una integración de Stripe que funciona en modo de prueba todavía no está lista para dinero real. La mayoría de los problemas al salir a producción vienen de lo que una demo del camino feliz nunca toca: un webhook que llega dos veces, un reembolso emitido desde el Dashboard, una tarjeta que falla en la renovación. Esta checklist resume qué necesita una integración de Stripe correcta para un SaaS pequeño antes de cambiar a las claves live, y cómo comprobar cada punto.

La base es la [checklist de go-live de Stripe](https://docs.stripe.com/get-started/checklist/go-live) y su documentación de webhooks; la agrupación y las prioridades son nuestras.

## La checklist de integración de Stripe de un vistazo

| Punto | Por qué | Cómo comprobarlo |
|---|---|---|
| Claves de prueba y live separadas | Una clave live en staging cobra tarjetas reales | `sk_live_` no aparece en el repo ni en los logs de CI |
| Versión de API fijada | El payload sigue la versión de la cuenta si no se fija | Versión fijada en la librería y en el endpoint |
| Firma verificada sobre el cuerpo crudo | Cualquiera puede enviar un evento falso de "pagado" | Una firma incorrecta devuelve 400 |
| Webhooks idempotentes | Stripe puede enviar un evento dos veces | Reenvía un evento; el pedido cambia una vez |
| Sin depender del orden | El orden de entrega no está garantizado | El handler lee el estado actual del objeto |
| Respuesta 2xx rápida | Los handlers lentos expiran y se reintentan | El trabajo pesado va a una cola |
| Reembolsos en ambos sentidos | Los reembolsos del Dashboard no pasan por tu código | Reembolsa en el Dashboard; la base de datos se actualiza |
| Disputas hacia una persona | Se retiran los fondos y las pruebas tienen plazo | `charge.dispute.created` avisa a alguien |
| Impuestos y recibos | Clientes y contables necesitan documentos correctos | Un pago live genera el recibo correcto |
| Pagos fallidos vigilados | Los fallos silenciosos en renovaciones son bajas | Alerta en `invoice.payment_failed` |

## Claves y entornos

Guarda las claves de prueba (`sk_test_…`) y las live (`sk_live_…`) en archivos de entorno distintos, nunca en el repositorio. Staging usa solo claves de prueba. Rota cualquier clave que haya acabado en un chat, un ticket o una captura durante el desarrollo. Para procesos que solo leen datos, una clave restringida limita el daño de una filtración.

Los objetos de prueba no existen en modo live. Productos, precios y cupones se vuelven a crear allí, así que carga los IDs de precios desde la configuración en lugar de escribirlos en el código.

## Webhooks: verificados, idempotentes, sin depender del orden

Aquí viven la mayoría de los errores. Cuatro reglas:

1. **Verifica la firma sobre el cuerpo crudo.** Si un parser JSON lo toca antes, la verificación falla. Las librerías oficiales aceptan 5 minutos de margen en la marca de tiempo, así que mantén los relojes del servidor con NTP. Nunca pongas la tolerancia a 0: desactiva la comprobación de frescura.
2. **Guarda el ID del evento y descarta duplicados** con un insert atómico sobre una columna única. La condición de carrera de la versión SELECT-luego-INSERT está en [idempotencia de webhooks de Stripe](/es/blog/stripe-webhook-idempotency-race-condition). Stripe advierte que dos eventos distintos pueden describir el mismo cambio, así que deduplica también los efectos de negocio por `data.object.id` más `event.type`.
3. **No confíes en el orden.** Consulta el objeto actual o compara estados en vez de suponer que `created` llega antes que `updated`.
4. **Responde 2xx rápido y trabaja después.** En modo live Stripe reintenta las entregas fallidas con backoff exponencial durante hasta tres días. Un handler que envía correos en línea expirará, se reintentará y los enviará otra vez.

Las llamadas salientes necesitan el mismo cuidado: crea pagos con una idempotency key derivada de los datos de entrada, no de la sesión ([por qué falla tras el login](/es/blog/stripe-idempotency-key-breaks-after-login)).

![Ilustración isométrica de una cola de webhooks verificada e idempotente en una integración con Stripe](/images/blog/stripe-integration-checklist/mid.webp)

## Reembolsos y disputas

El equipo de soporte reembolsará desde el Dashboard, no solo desde tu panel. Por eso la fuente de verdad es el webhook, no tu botón: actualiza accesos, créditos y facturas a partir de los eventos de reembolso.

Una disputa (chargeback) es distinta: se retiran los fondos y tienes un plazo para aportar pruebas. Envía `charge.dispute.created` a una persona con los datos del pedido. Conserva logs de entrega y registros de aceptación de condiciones como pruebas.

## Impuestos, recibos y pagos fallidos

Decide antes del lanzamiento quién calcula el impuesto: Stripe Tax o tus propias reglas. Después revisa una transacción live de principio a fin: importe, línea de IVA, correo con el recibo y la factura que recibe tu contable.

En suscripciones, una renovación fallida es la pérdida silenciosa más común. Escucha `invoice.payment_failed` y `payment_intent.payment_failed`, decide qué ve el cliente (periodo de gracia, banner, correo) y envía a alguien un recuento diario.

## Qué hacer mañana

1. Busca `sk_live_` en el repositorio, las variables de CI y los logs; rota lo que encuentres.
2. Envía a tu endpoint un webhook con firma incorrecta y confirma un 400.
3. Reenvía un evento desde el Dashboard y confirma que nada ocurre dos veces.
4. Reembolsa un pago de prueba desde el Dashboard y revisa tu base de datos.
5. Configura alertas para `charge.dispute.created` e `invoice.payment_failed`.

Nuestro servicio de [integraciones de pago](/es/pricing/payment-integrations) configura Stripe en tu propia cuenta, con webhooks y configuración de prueba y live, desde 700 € sin IVA.

## Preguntas frecuentes

### ¿Puedo usar un mismo endpoint de webhook para prueba y live?

La URL puede ser la misma, pero Stripe los trata como endpoints distintos con signing secrets distintos. Tu servidor debe usar el secret correcto en cada entorno.

### ¿Cuánto tiempo reintenta Stripe un webhook fallido?

En modo live, hasta tres días con backoff exponencial. Reenviar un evento a mano no detiene los reintentos automáticos.

### ¿Necesito Stripe Tax para un SaaS pequeño?

No necesariamente. Cada factura necesita el impuesto correcto; Stripe Tax es una vía, tus propias reglas revisadas son otra.
