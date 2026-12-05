El failover de servidores no necesita hardware caro ni un producto gestionado de alta disponibilidad. Para una aplicación web típica, dos servidores, una dirección IP que se puede mover, una réplica standby de PostgreSQL y un health check bien pensado cubren los fallos que de verdad ocurren: un host caído, un disco roto, un kernel panic. Esta guía explica el diseño, el orden de los pasos y las dos trampas que convierten un failover barato en un problema de datos.

## Qué debe hacer un failover

El failover no evita los fallos. Acorta el tiempo entre "se rompió" y "vuelve a funcionar". Un montaje económico tiene tres capas:

| Capa | Componente | De qué protege |
|---|---|---|
| Red | una IP flotante (una dirección que mueves entre servidores por API) | la desaparición del servidor principal |
| Aplicación | dos servidores de aplicación idénticos, uno activo y otro en espera | fallo del host o del sistema operativo |
| Datos | replicación streaming de PostgreSQL hacia un hot standby | la pérdida de la base de datos principal |

Muchos proveedores de hosting ofrecen una IP flotante o de failover con API. Hetzner Cloud, por ejemplo, documenta una acción `assign` que mueve la dirección a otro servidor en segundos, sin cambios de DNS. Los clientes siguen usando la misma IP y simplemente se reconectan.

## Failover de servidores paso a paso

El orden importa más que las herramientas. Un cambio seguro se ve así:

1. **Detectar.** Un health check en el standby llama al endpoint de salud del servidor principal cada pocos segundos. Un fallo aislado es ruido. Exige varios seguidos y, si puedes, comprueba desde más de un sitio.
2. **Aislar (fencing).** Asegúrate de que el antiguo primario no puede aceptar escrituras. Detén su aplicación y su base de datos, o sácalo de la red. Es el paso que la mayoría de los scripts se salta.
3. **Promover la base de datos.** Convierte el standby en primario con `pg_ctl promote` o `SELECT pg_promote();`.
4. **Mover la IP.** Llama a la API del proveedor para asignar la IP flotante al standby. La dirección también debe estar configurada en la interfaz de red del standby, o el tráfico llega y no va a ningún sitio.
5. **Verificar y avisar.** Lanza una petición real por la dirección pública y avisa a una persona. Un failover automático nunca debe ser silencioso.

La configuración completa de la replicación del paso 3 está en nuestra guía de [replicación PostgreSQL](/es/blog/postgresql-streaming-replication-high-availability).

![Ilustración isométrica abstracta de un haz de IP flotante que pasa de un servidor primario apagado a un servidor standby encendido](/images/blog/building-failover-infrastructure-on-a-budget/mid.webp)

## Trampa uno: split brain

El fallo más peligroso no es un servidor muerto. Es un servidor vivo pero inalcanzable desde el standby. El check falla, el standby se promueve solo y ahora dos bases de datos aceptan escrituras. Cuando la red se recupera, tienes dos historias divergentes y ninguna forma automática de unirlas.

La respuesta es el aislamiento: detén o desconecta el antiguo primario antes de promover y confirma el fallo desde un segundo punto. Si no puedes aislar de forma fiable, un botón manual de "promote" con alerta es más seguro que un cambio automático. Mejor perder minutos que perder la consistencia.

## Trampa dos: replicación síncrona que bloquea las escrituras

La replicación síncrona parece la opción segura: cada commit espera a que el standby lo confirme. Pero si el standby cae, los commits del primario también esperan y la aplicación deja de escribir aunque el primario esté sano. O usas replicación asíncrona y aceptas una pequeña ventana de posible pérdida de datos, o usas la síncrona con un plan para cuando el standby no esté disponible. Decídelo a propósito y déjalo por escrito.

## La aplicación tiene que sobrevivir al cambio

El failover de infraestructura dura segundos y la aplicación debe atravesarlos:

- **Reintenta las conexiones** unas cuantas veces con una pausa corta en lugar de caerte al primer error.
- **Gestiona los errores de conexiones inactivas** en el pool de la base de datos, para que una promoción no mate el proceso. Los ajustes del pool se explican en nuestro artículo sobre el [pool de conexiones node-postgres agotado](/es/blog/node-postgres-connection-pool-exhaustion).
- **Mantén los servidores de aplicación sin estado.** Las sesiones viven en la base de datos o en un almacén compartido, así que cambiar de servidor no desconecta a nadie.

## Qué no cubre

Dos servidores en un mismo centro de datos no sobreviven a la pérdida de ese centro, y la replicación no sustituye a las copias de seguridad: copia un `DELETE` erróneo al standby en milisegundos. Guarda copias externas probadas y monitoriza el retraso de replicación, porque un standby que va horas por detrás no es un standby.

## Qué hacer mañana

1. Escribe tu procedimiento de failover en cinco pasos: detectar, aislar, promover, mover la IP, verificar.
2. Comprueba si tu replicación es síncrona o asíncrona y decide qué pasa si el standby cae.
3. Añade una alerta sobre el retraso de replicación y sobre cada failover automático.
4. Haz un failover planificado en un día tranquilo y mide el tiempo.
5. Prueba una restauración desde copia de seguridad, por separado del failover.

Montamos servidores endurecidos, bases de datos standby y alertas en nuestro servicio de [servidores Linux y DevOps](/es/pricing/linux-devops), con alertas de retraso y salud de nuestros [sistemas de monitorización](/es/pricing/monitoring).

## Preguntas frecuentes

### ¿Es siempre mejor el failover automático que el manual?

No. Sin un aislamiento fiable, el failover automático puede provocar split brain. Un cambio manual con una alerta rápida suele ser el primer paso más seguro.

### ¿La replicación sustituye a las copias de seguridad?

No. La replicación copia los errores al instante. Guarda copias fuera del servidor y prueba las restauraciones con regularidad.

### ¿Necesito cambios de DNS para el failover?

No con una IP flotante. La dirección se mueve entre servidores por API, así que los clientes mantienen la misma IP y solo se reconectan.
