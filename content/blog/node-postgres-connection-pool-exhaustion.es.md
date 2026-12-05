Cuando un servicio Node.js empieza a lanzar `sorry, too many clients already`, casi siempre está implicado el pool de conexiones node-postgres, aunque rara vez como la gente espera. El pool no ha fallado. Ha hecho exactamente aquello para lo que se configuró, y esa configuración nunca fue una sola decisión. Este artículo explica las tres formas en que un pool de `pg` se queda sin conexiones y propone un conjunto corto de ajustes y hábitos para evitarlo.

## Tres errores, una causa

El agotamiento del pool aparece con tres mensajes distintos, y por eso los equipos pierden horas tratándolos como bugs separados:

| Mensaje | Quién lo dice | Qué significa |
|---|---|---|
| `timeout exceeded when trying to connect` | el pool de tu aplicación | todos los clientes están ocupados y ninguno volvió dentro de `connectionTimeoutMillis` |
| `FATAL: sorry, too many clients already` | PostgreSQL | el servidor llegó a `max_connections` (100 por defecto) |
| `remaining connection slots are reserved…` | PostgreSQL | el mismo techo, alcanzado tres huecos antes por `superuser_reserved_connections` |

El primero a menudo ni aparece. Por defecto `connectionTimeoutMillis` vale `0` en node-postgres, es decir, "esperar para siempre". En lugar de un error tienes peticiones colgadas y una cola en el balanceador que crece hasta que todo el servicio parece caído.

## Por qué se agota el pool de conexiones node-postgres: la multiplicación que nadie hace

El `max` de `new Pool({ max: 20 })` es un presupuesto por proceso, no global. Diez contenedores con el `max: 10` por defecto pueden pedir a PostgreSQL 100 conexiones, todo el techo por defecto del servidor, antes de contar el job de migraciones, el worker de cron y la persona conectada con `psql`.

La fórmula real es:

```
pool.max × instancias de la app (en el pico) + margen para jobs y administradores
  ≤ max_connections − superuser_reserved_connections
```

Con `max_connections = 100`, 3 huecos reservados y 17 de margen quedan 80 para la capa web. Cuatro instancias pueden usar `max: 20` cada una. Si el autoescalado duplica las instancias, el mismo ajuste necesita 160. El tamaño del pool y el número de instancias son una sola decisión. Anótala junto a los límites de autoescalado.

Subir `max_connections` es el atajo tentador y casi siempre el equivocado. Cada conexión de PostgreSQL es un proceso del servidor con su propia memoria, así que cientos de conexiones casi inactivas cambian una caída brusca por un rendimiento lento y hambriento de memoria.

![Ilustración isométrica abstracta de un pool de postgres cuyos huecos de conexión se apagan uno tras otro a lo largo de una tubería](/images/blog/node-postgres-connection-pool-exhaustion/mid.webp)

## La fuga que vacía incluso un pool bien dimensionado

Incluso un pool de postgres bien dimensionado se vacía si los clientes no vuelven. La [guía de pooling de node-postgres](https://node-postgres.com/features/pooling) lo dice claro: si tomas un cliente y nunca lo liberas, el pool acabará vacío para siempre. El caso clásico es una transacción manual con `client.release()` al final del bloque `try`. La primera excepción se lo salta y el cliente se pierde.

```js
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // ... trabajo que puede lanzar
  await client.query('COMMIT');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  throw err;
} finally {
  client.release(); // en cada camino, siempre
}
```

De aquí salen dos reglas. Cada `pool.connect()` va unido a un `client.release()` dentro de `finally`. Y para una consulta suelta usa `pool.query()`, que toma y devuelve el cliente por ti. El checkout manual es solo para trabajo que debe quedarse en una conexión, como las transacciones, tema que tratamos a fondo en el artículo sobre [transacciones con node-postgres](/es/blog/node-postgres-pool-begin-transaction-race).

## Ajustes que fallan con ruido en vez de colgarse

```js
const pool = new Pool({
  max: 20,                        // según la fórmula de arriba
  idleTimeoutMillis: 10_000,      // suelta los clientes inactivos
  connectionTimeoutMillis: 5_000, // fallo rápido en vez de esperar siempre
});

pool.on('error', (err) => {
  console.error('idle client error', err); // el proceso no se cae
});
```

`connectionTimeoutMillis` convierte un cuelgue silencioso en un 503 rápido que se puede reintentar. El listener de `error` importa igual: la documentación advierte que el error de un cliente inactivo sin listener se convierte en una excepción no capturada que puede tumbar el proceso. Un reinicio de la base de datos o un failover se lleva entonces la aplicación, aunque no haya ninguna petición en curso.

## Cuando dimensionar deja de funcionar: serverless y PgBouncer

Las plataformas serverless crean instancias bajo demanda, así que no conoces el pico de instancias y la fórmula se rompe. La respuesta es un pooler externo como PgBouncer en modo transacción, donde muchas conexiones de la app comparten unas pocas conexiones reales. La trampa conocida son los prepared statements (`prepared statement "S_1" does not exist`). PgBouncer 1.21 y posteriores los gestionan con `max_prepared_statements`. En versiones anteriores, desactiva los prepared statements en el cliente.

## Qué hacer mañana

1. Rellena la fórmula con tus números reales: `max_connections`, huecos reservados, pico de instancias, `pool.max`.
2. Pon `connectionTimeoutMillis` en unos segundos y añade `pool.on('error')`.
3. Busca `pool.connect(` en el código y comprueba que cada uno tiene `release()` en `finally`.
4. Revisa `pg_stat_activity` agrupado por `state`. Un número creciente de `idle in transaction` indica una fuga.
5. Si usas serverless, pon un pooler delante antes del próximo pico de tráfico.

Si quieres una segunda opinión sobre esto, es justo la base que cubrimos en nuestro servicio de [backend y APIs con Node.js](/es/pricing/backend-apis).

## Preguntas frecuentes

### ¿Qué valor es bueno para pool max?

Empieza por la base de datos, no por la app: conexiones utilizables menos el margen, divididas entre el pico de instancias. Para muchos servicios pequeños bastan 10–20 por instancia.

### ¿Por qué el pool funciona en los tests y falla en producción?

Los tests lanzan una petición cada vez en un solo proceso. Las fugas y la multiplicación solo se acumulan con concurrencia y con el paso de los días.

### ¿Debo crear un Pool nuevo por petición?

No. Crea un pool al arrancar el proceso y reutilízalo. Un pool por petición elimina la reutilización y abre conexiones sin límite.
