Unas transacciones node-postgres escritas como `pool.query('BEGIN')`, varias llamadas `pool.query('UPDATE …')` y `pool.query('COMMIT')` pasan todos los tests y aun así corrompen datos en producción. Nada lanza un error. El SQL es correcto. El problema es que las sentencias no se ejecutan en la misma conexión, así que no hay transacción. Este artículo explica por qué ocurre, cómo detectarlo y el único patrón seguro.

## La regla que la documentación dice en una frase

La [página de transacciones de node-postgres](https://node-postgres.com/features/transactions) lo dice claramente: todas las sentencias de una transacción deben usar la misma instancia de cliente, y no se deben hacer transacciones con `pool.query`.

La razón está en cómo funciona PostgreSQL. Una transacción, con sus bloqueos y sus filas sin confirmar, pertenece a una conexión del servidor. `pool.query()` toma cualquier conexión libre, ejecuta una sentencia y la devuelve. Con poca carga el pool te da siempre la misma conexión y la "transacción" funciona por casualidad. Con concurrencia real, no:

| Sentencia | Conexión | Qué hace realmente PostgreSQL |
|---|---|---|
| `BEGIN` | A | abre una transacción en A que nadie usa |
| `UPDATE … balance - 100` | B | se ejecuta y se confirma sola, fuera de transacción |
| `UPDATE … balance + 100` | C | también se ejecuta sola; si falla, nada deshace la primera actualización |
| `COMMIT` | D | avisa de que no hay ninguna transacción en curso |

El dinero salió de una cuenta y nunca llegó a la otra, y a tu código no llegó ningún error.

## Por qué las transacciones node-postgres pasan la revisión de código

Este bug cuesta verlo por tres motivos. Los tests lanzan las peticiones de una en una, así que el pool devuelve siempre la misma conexión. Un pool más grande hace la división más rara, y eso parece una solución. Y la versión rota se lee igual que la correcta salvo por una palabra: `pool` en vez de `client`.

El camino habitual de depuración lo empeora. Los equipos añaden `SELECT … FOR UPDATE`, pero el bloqueo se toma en una conexión y la actualización va por otra, así que no protege nada.

![Ilustración isométrica abstracta de una transacción dividida en tres huecos de conexión, con un bloqueo de pool.connect en el hueco equivocado](/images/blog/node-postgres-pool-begin-transaction-race/mid.webp)

## El único patrón seguro: mantener un cliente

Toma un cliente con `pool.connect()`, ejecuta todas las sentencias en él y libéralo en `finally`:

```js
async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

await withTransaction(pool, async (client) => {
  await client.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, fromId]);
  await client.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId]);
});
```

El envoltorio es lo importante. Dentro del callback solo existe `client`, así que nadie puede escribir `pool.query` por error. Todas las transacciones del código tienen la misma forma.

Tres detalles que conviene recordar:

- **`finally` siempre libera.** Un cliente sin liberar se pierde para el pool. Con suficientes, todas las peticiones se cuelgan: es el fallo descrito en nuestro artículo sobre el [pool de conexiones node-postgres agotado](/es/blog/node-postgres-connection-pool-exhaustion).
- **`ROLLBACK` también puede lanzar.** Si la conexión murió, recibes `Client was closed and is not queryable`. Si te tragas el error del rollback, conservas el original, que es el que necesitas.
- **No esperes trabajo lento dentro de la transacción.** Una llamada a una API externa entre dos consultas mantiene los bloqueos abiertos, y `idle_in_transaction_session_timeout` de PostgreSQL puede matar la sesión. Obtén los datos externos antes de `BEGIN`.

Los ORM siguen la misma regla. `$transaction(async (tx) => …)` de Prisma solo es seguro si dentro usas `tx`. Llamar al cliente global dentro del callback reproduce la misma división.

## Checklist rápida de auditoría

- [ ] Busca `pool.query('BEGIN` y `pool.query("BEGIN`. Cada coincidencia es un bug.
- [ ] Cada `pool.connect()` tiene `release()` en `finally`.
- [ ] Las transacciones pasan por un único envoltorio, no por bloques escritos a mano.
- [ ] No hay `await fetch(…)` ni otras llamadas de red entre `BEGIN` y `COMMIT`.
- [ ] Dentro de los callbacks de transacción del ORM solo se usa el objeto de la transacción.

## Qué hacer mañana

1. Lanza la búsqueda de la checklist y apunta cada sitio que abre una transacción.
2. Añade un helper `withTransaction` y mueve a él los dos primeros sitios.
3. Escribe un test de concurrencia: 100 transferencias en paralelo contra un pool con `max: 2` y comprueba que el saldo total no cambió.
4. Configura `idle_in_transaction_session_timeout` en la base de datos para que una transacción olvidada no retenga bloqueos para siempre.

Las transacciones, el pool y los caminos de error forman parte de cada backend que construimos en nuestro servicio de [backend y APIs con Node.js](/es/pricing/backend-apis).

## Preguntas frecuentes

### ¿Por qué mis tests nunca lo detectan?

Los tests suelen enviar una petición cada vez, así que todas las sentencias caen en la misma conexión. Solo las peticiones en paralelo contra un pool pequeño hacen visible la división.

### ¿Qué significa aquí "Client was closed and is not queryable"?

La conexión se cerró, a menudo por un timeout o un reinicio de la base de datos, mientras tu código aún tenía el cliente. Libéralo en `finally` y deja que salga el error de la sentencia original.

### ¿Es seguro un texto con varias sentencias como `BEGIN; UPDATE; COMMIT`?

Se ejecuta en una sola conexión y es atómico, pero no puedes pasar parámetros con seguridad entre sentencias ni hacer rollback según un resultado. Mejor mantener un cliente.
