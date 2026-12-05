La idempotencia de webhooks de Stripe suele implementarse como «busco el ID del evento y, si es nuevo, lo proceso». Esa comprobación pasa todas las pruebas locales y aun así cobra dos veces a un cliente en producción. El culpable no es Stripe. La comprobación son dos operaciones, y en cuanto hay más de un worker, una segunda copia del mismo evento se cuela por el hueco entre ellas.

A continuación: dónde está el hueco, la sentencia SQL que lo cierra y una lista de comprobación para tu propio handler.

## Los duplicados son normales, no raros

Stripe lo dice con claridad en su [documentación de webhooks](https://docs.stripe.com/webhooks): un endpoint puede recibir el mismo evento más de una vez y el orden de entrega no está garantizado. En modo live, los reintentos continúan hasta tres días.

El caso habitual no tiene nada de exótico. Tu endpoint tarda un momento, Stripe corta por timeout y programa un reintento, y justo entonces termina la petición original. Dos POST idénticos llegan a dos workers detrás del balanceador. Un informe P0 público en la [plataforma de donaciones SwiftCause (issue #525)](https://github.com/YNVSolutions/SwiftCause_Web/issues/525) describe exactamente esto: donaciones duplicadas a partir de un solo evento.

## La trampa de «comprobar y luego insertar»

El patrón de la mayoría de tutoriales:

```js
// ❌ Dos pasos: SELECT y luego INSERT
const { rows } = await pg.query(
  'SELECT 1 FROM webhook_events WHERE stripe_event_id = $1', [event.id]);
if (rows.length) return res.sendStatus(200);
await handleStripeEvent(event);          // email, pedido, llamadas externas
await pg.query('INSERT INTO webhook_events (stripe_event_id) VALUES ($1)', [event.id]);
```

El worker A hace el SELECT y no encuentra nada. El worker B lo hace un milisegundo después y tampoco. Los dos ejecutan los efectos secundarios. Una restricción única puede rechazar el segundo INSERT, pero solo después de que el email haya salido dos veces. Todas las peticiones devolvieron `200`, así que la monitorización no ve nada.

Una cola solo traslada la carrera a los consumidores, y un lock en Redis añade TTL y una nueva forma de quedarse colgado. La base de datos ya tiene la herramienta que necesitas.

## Idempotencia de webhooks de Stripe con un INSERT atómico

Une «¿ya lo he visto?» y «recuérdalo» en una sola sentencia:

```sql
CREATE TABLE webhook_events (
  stripe_event_id TEXT PRIMARY KEY,
  event_type      TEXT        NOT NULL,
  payload         JSONB       NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at    TIMESTAMPTZ
);
```

```js
// ✅ Una sola sentencia reclama el evento
const claim = await pg.query(
  `INSERT INTO webhook_events (stripe_event_id, event_type, payload)
   VALUES ($1, $2, $3)
   ON CONFLICT (stripe_event_id) DO NOTHING
   RETURNING stripe_event_id`,
  [event.id, event.type, event]);

if (claim.rowCount === 0) return res.sendStatus(200); // otro worker ya lo tiene
```

`INSERT ... ON CONFLICT` es atómico incluso con mucha concurrencia, como indica la [documentación de INSERT de PostgreSQL](https://www.postgresql.org/docs/current/sql-insert.html). Solo una transacción gana la fila. `RETURNING` devuelve una fila únicamente si la inserción ocurrió de verdad, así que `rowCount` te dice si ganaste. Sin segunda consulta y sin servicio de bloqueo.

![Ilustración isométrica abstracta de dos sobres idénticos ante un único torniquete por el que solo pasa uno: eventos duplicados de webhooks de Stripe filtrados](/images/blog/stripe-webhook-idempotency-race-condition/mid.webp)

## Tres detalles que deciden si aguanta

1. **Verifica primero la firma.** Llama a `stripe.webhooks.constructEvent` sobre el cuerpo en bruto antes de tocar la base de datos. Si no, una petición falsa puede reclamar de antemano un ID de evento real y el evento auténtico se ignora en silencio.
2. **Prevé un fallo después de reclamar.** Si el handler cae antes de escribir `processed_at`, el reintento de Stripe encontrará la fila y no hará nada. Borra la fila en la rama de error o ejecuta una revisión periódica de `processed_at IS NULL` con más de diez minutos, con alerta o reprocesado.
3. **Usa una transacción cuando puedas.** Si todos los efectos son escrituras en la misma base PostgreSQL, mete la reclamación y las escrituras en una transacción. Un rollback elimina también la reclamación y el reintento empieza limpio. Los emails y las llamadas a APIs externas no se pueden deshacer; por eso existe la versión en dos pasos «reclamar y luego marcar como procesado».

## Lista de revisión

| Comprobación | Cómo verificarla |
|---|---|
| Firma verificada sobre el cuerpo en bruto | `express.raw` en la ruta, `constructEvent` antes de cualquier consulta |
| Índice único sobre el ID del evento | `\d webhook_events` muestra clave primaria o índice único |
| La reclamación es una sola sentencia | No hay `SELECT` antes del `INSERT` para el mismo ID |
| El handler responde 2xx rápido | El trabajo pesado va después de reclamar, muy por debajo del timeout de Stripe |
| Las reclamaciones atascadas se ven | Consulta o alerta sobre `processed_at IS NULL` con más de 10 minutos |
| Lógica independiente del orden | El handler lee el estado actual del objeto en lugar de fiarse del orden |

La regla va más allá de Stripe: cualquier «comprobar y luego actuar» sobre filas compartidas tiene una ventana de carrera. `INSERT ... ON CONFLICT ... RETURNING`, `UPDATE ... WHERE status = 'pending' RETURNING` y `SELECT ... FOR UPDATE SKIP LOCKED` convierten dos pasos en uno. La misma trampa aparece dentro de tus transacciones; mira [transacciones con node-postgres sobre un pool](/es/blog/node-postgres-pool-begin-transaction-race).

## Qué hacer mañana

- Busca `stripe_event_id` en tu código y mira qué se ejecuta antes del INSERT.
- Sustituye cualquier «SELECT y luego INSERT» por la reclamación con `ON CONFLICT DO NOTHING RETURNING`.
- Añade la consulta de reclamaciones atascadas a tu monitorización.
- Envía el mismo evento dos veces en paralelo desde una prueba (`stripe trigger` más un reenvío) y confirma que hay un solo efecto.
- Revisa también la otra dirección: la [clave de idempotencia de Stripe](/es/blog/stripe-idempotency-key-breaks-after-login) protege las peticiones que tú envías.

Si quieres que lo revisemos o lo construyamos sobre tus propias cuentas de Stripe y PayPal, para eso está nuestro [servicio de integraciones de pago](/es/pricing/payment-integrations).

## Preguntas frecuentes

### ¿Hace falta una clave primaria o sirve cualquier restricción única?

Sirve cualquier índice único. `ON CONFLICT (columna)` puede apuntar a un índice único, así que puedes mantener una clave primaria numérica y añadir `UNIQUE (stripe_event_id)`. La atomicidad es la misma.

### ¿Funciona en MySQL o SQLite?

Sí, con su propia sintaxis: `INSERT ... ON DUPLICATE KEY UPDATE` en MySQL e `INSERT ... ON CONFLICT DO NOTHING` en SQLite. Comprueba cómo informa cada uno de si la fila se insertó antes de confiar en ello.

### ¿Es lo mismo que la cabecera Idempotency-Key de Stripe?

No. Esa cabecera protege las peticiones que tú envías a Stripe. Este patrón protege los eventos que Stripe te envía a ti. La mayoría de aplicaciones necesita las dos cosas.
