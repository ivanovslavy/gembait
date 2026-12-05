La replicación PostgreSQL por streaming te da un servidor en espera (standby) que va unos segundos por detrás del principal, de modo que una máquina caída significa una conmutación y no una restauración de la copia de anoche. La configuración lleva menos de una hora. Las decisiones que la rodean (síncrona o no, quién promueve el standby, cómo encuentra la aplicación al nuevo principal) son las que deciden si de verdad te salva el día malo. Esta guía cubre ambas partes.

## Cómo funciona la replicación streaming

PostgreSQL escribe cada cambio en el Write-Ahead Log (WAL) antes de tocar los ficheros de datos. La replicación streaming envía esos registros WAL de forma continua desde el **principal** (primary, el que acepta escrituras) a uno o varios **standby**, que los aplican sobre su propia copia. Cuando el principal falla, **promueves** un standby: deja de aplicar WAL y empieza a aceptar escrituras.

La primera decisión es cuántos datos puedes permitirte perder.

| Modo | Qué espera el principal | Pérdida si cae el principal | Coste |
|---|---|---|---|
| Asíncrono (por defecto) | nada | las últimas transacciones aún no enviadas | ninguno |
| Síncrono (`remote_write`) | que el standby reciba el WAL | en la práctica, ninguna | algo de latencia por commit |
| Síncrono (`on`) | que el standby escriba el WAL en disco | ninguna | más latencia |
| Síncrono (`remote_apply`) | que el standby aplique el cambio | ninguna, y las lecturas en el standby están al día | la mayor latencia |

Una regla útil: asíncrono para la mayoría de aplicaciones, síncrono para datos donde una transacción perdida es un pago o un pedido perdido. Cuidado con la trampa del modo síncrono con un solo standby: si ese standby cae, los commits del principal se bloquean. Usa dos standby o prepárate para pasar a asíncrono durante el mantenimiento.

## Configuración de la replicación PostgreSQL paso a paso

**En el principal**, en `postgresql.conf`:

```conf
wal_level = replica
max_wal_senders = 5
wal_keep_size = 1GB
listen_addresses = '*'
# opcional, para modo síncrono:
# synchronous_standby_names = 'standby01'
```

Permite la conexión de replicación en `pg_hba.conf`, solo desde la dirección del standby:

```conf
host  replication  replicator  10.0.0.2/32  scram-sha-256
```

Crea un rol dedicado que solo pueda replicar y recarga:

```sql
CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD '...';
```

**En el standby**, clona el principal con `pg_basebackup`. La opción `-R` escribe `standby.signal` y los datos de conexión por ti, y `-C -S` crea un replication slot para que el principal conserve el WAL hasta que el standby lo reciba:

```bash
sudo -u postgres pg_basebackup -h 10.0.0.1 -U replicator \
  -D /var/lib/postgresql/16/main -P -Xs -R -C -S standby01
```

Arranca PostgreSQL en el standby. `hot_standby = on` (por defecto) le permite atender consultas de solo lectura.

![Ilustración isométrica abstracta de dos servidores de bases de datos unidos por un flujo de segmentos WAL y un indicador que mide el retraso de replicación](/images/blog/postgresql-streaming-replication-high-availability/mid.webp)

## Compruébala y vigila el retraso

En el principal:

```sql
SELECT client_addr, state, sync_state, replay_lag,
       pg_wal_lsn_diff(sent_lsn, replay_lsn) AS lag_bytes
FROM pg_stat_replication;
```

`state = streaming` significa que funciona. En el standby, `SELECT pg_is_in_recovery();` debe devolver `true`.

A partir de ahí, el número que importa es el retraso de replicación. Un standby que va una hora por detrás no sirve para conmutar. Configura alertas para tres cosas: `replay_lag` por encima de tu tolerancia, una fila que falta en `pg_stat_replication` y el espacio que ocupa el directorio WAL en el principal. Lo último importa porque un replication slot guarda WAL para un standby desconectado sin límite. Define `max_slot_wal_keep_size` para que un standby muerto no llene el disco del principal.

## La conmutación: la parte que hay que ensayar

Promueve un standby con cualquiera de estas dos opciones:

```bash
sudo -u postgres pg_ctl promote -D /var/lib/postgresql/16/main
```

```sql
SELECT pg_promote();
```

Las guías antiguas mencionan un fichero trigger, pero `promote_trigger_file` se eliminó en PostgreSQL 16, así que usa los comandos de arriba.

Promover es la mitad fácil. Después la aplicación tiene que llegar al nuevo principal: a través de un pooler como PgBouncer, una IP flotante o un nombre DNS con TTL corto. Y el antiguo principal nunca debe volver como un segundo principal. Antes de reconectarlo, reconstrúyelo como standby (`pg_rewind` o un `pg_basebackup` nuevo).

La conmutación manual basta cuando hay alguien de guardia y unos minutos de caída son aceptables. Cuando no lo son, usa una herramienta como Patroni, que guarda el líder en etcd o Consul y se encarga de la promoción y del aislamiento del nodo antiguo. Automatiza solo cuando el procedimiento manual funcione.

## Qué hacer mañana

1. Apunta cuántos segundos de escrituras perdidas puedes aceptar. Eso decide síncrono o asíncrono.
2. Monta un standby con `pg_basebackup -R -C -S` y revisa `pg_stat_replication`.
3. Define `max_slot_wal_keep_size` y añade alertas de retraso y de disco del WAL.
4. Ensaya una promoción sobre una copia y mide el tiempo, incluido el cambio en la aplicación.
5. Mantén las copias de seguridad: la replicación lleva un `DROP TABLE` al standby en segundos.

Para el panorama completo, mira [failover de servidores con poco presupuesto](/es/blog/building-failover-infrastructure-on-a-budget) y la [corrección de seguridad de REFRESH PUBLICATION en la replicación lógica](/es/blog/postgresql-refresh-publication-sql-injection). Si quieres que diseñemos y probemos la configuración, forma parte de nuestro servicio de [arquitectura de bases de datos PostgreSQL](/es/pricing/databases). Referencia oficial: la [documentación de PostgreSQL sobre servidores standby](https://www.postgresql.org/docs/current/warm-standby.html).

## Preguntas frecuentes

### ¿La replicación es una copia de seguridad?

No. Copia cada cambio, incluidos los errores y los borrados, al standby casi al instante. Sigues necesitando copias con recuperación a un punto en el tiempo.

### ¿Puedo leer desde el standby?

Sí, con `hot_standby = on`. Las consultas largas en el standby pueden chocar con la aplicación del WAL; `hot_standby_feedback = on` reduce las cancelaciones a cambio de algo de hinchazón en el principal.

### ¿Síncrona o asíncrona?

Asíncrona, salvo que perder las últimas transacciones confirmadas sea inaceptable. Si eliges síncrona, ten al menos dos standby para que un fallo no detenga las escrituras.
