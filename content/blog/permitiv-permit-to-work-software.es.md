El software de permisos de trabajo sustituye el formulario en papel que autoriza los trabajos peligrosos: trabajos en caliente, entrada en espacios confinados, intervenciones en sistemas activos. Es fácil equivocarse al elegirlo, porque una copia digital del papel cambia muy poco. El valor está en lo que el papel no puede hacer: comprobar las condiciones previas automáticamente, mostrar todos los permisos activos en un solo lugar y guardar un registro que se pueda verificar después.

Esta guía recoge lo que debe hacer un buen software de permisos de trabajo, las preguntas que conviene hacer a cualquier proveedor y en qué punto está nuestro producto, Permitiv.

## Qué debe garantizar un sistema de permisos de trabajo

Un permiso define el trabajo, el lugar, los riesgos, las precauciones y quién lo aprobó. La guía de la HSE británica sobre sistemas de permisos de trabajo ([HSG250](https://www.hse.gov.uk/pubns/books/hsg250.htm)) es una buena referencia neutral sobre el proceso. El software no cambia el proceso; cambia la fiabilidad con la que se cumple.

En papel fallan sobre todo tres cosas:

- **Las condiciones se copian, no se comprueban.** Una medición de gases se anota a mano y nadie la compara con el límite en el momento de activar el permiso.
- **Los conflictos no se ven.** Dos permisos sobre el mismo equipo, o un trabajo en caliente junto a un espacio confinado abierto, solo aparecen si alguien se acuerda.
- **Cuesta fiarse del registro.** Tras un incidente, la cronología se reconstruye a partir de letra manuscrita y archivadores.

## Software de permisos de trabajo: 10 preguntas para el proveedor

| # | Pregunta | Cómo es una buena respuesta |
|---|---|---|
| 1 | ¿Qué comprobaciones son automáticas? | Límites de gases, aislamientos y certificaciones se validan antes de activar |
| 2 | ¿Quién toma la decisión de seguridad? | Reglas deterministas y la firma de una persona concreta, nunca la salida de un modelo |
| 3 | ¿Se puede alterar el registro de auditoría? | Solo se añade, cada registro enlazado con el anterior, verificable |
| 4 | ¿Muestra conflictos entre permisos? | El mismo equipo o zona se señala antes de aprobar |
| 5 | ¿Funciona con mala conectividad? | El uso en campo con móviles y tabletas está pensado para ello |
| 6 | ¿Las certificaciones están ligadas a las personas? | Un certificado caducado bloquea el permiso, no es solo un aviso |
| 7 | ¿Dónde están los datos? | Alojados, o en tus propios servidores si se exige |
| 8 | ¿Cada organización está aislada? | Aislamiento estricto entre clientes, probado, no un simple filtro en la interfaz |
| 9 | ¿Se puede empezar en pequeño? | Los módulos se activan por separado |
| 10 | ¿Se puede exportar todo? | Exportación completa de permisos e historial en formato abierto |

Las preguntas 2 y 3 merecen más tiempo. Un sistema que deja a un asistente de IA «aprobar» una entrada en espacio confinado, o que permite a un administrador editar la historia en silencio, es peor que el papel, porque parece fiable.

![Ilustración isométrica abstracta de un núcleo determinista sellado con un anillo asistente orbitando fuera: un permiso de trabajo digital en el que la IA nunca toma la decisión de seguridad](/images/blog/permitiv-permit-to-work-software/mid.webp)

## Dónde encaja la IA en un permiso de trabajo digital

La IA es útil alrededor del permiso: redactar un borrador a partir de una plantilla, resumir un turno, encontrar el procedimiento de una tarea, responder «qué sigue bloqueando este trabajo». No le corresponde la decisión. Si una medición de gases está dentro de límites, si un certificado es válido, si un permiso puede activarse: eso deben ser reglas que un ingeniero de seguridad pueda leer, y una persona firma el resultado.

Ese es el límite que fijamos para Permitiv desde el primer día.

## En qué punto está Permitiv

[Permitiv](/es/products/permitiv) es la plataforma de GEMBA IT para operaciones industriales: planificación de turnos, check-in y check-out, permisos digitales (de trabajo, en caliente, espacios confinados), inventario, oficina integrada y un asistente de IA. Está **en desarrollo**; el desarrollo empezó en julio de 2026.

Lo que existe es la base, construida antes que cualquier función de negocio:

- núcleo multi-tenant con aislamiento estricto entre organizaciones (el mismo tipo de problema que tratamos en [row level security de PostgreSQL multi-tenant](/es/blog/postgres-rls-leaks-between-tenants-pool));
- un registro de auditoría de solo añadido en el que cada registro está encadenado criptográficamente con el anterior;
- auditorías de seguridad de esa base.

Dos decisiones son fijas: el asistente de IA nunca toma una decisión de seguridad, y las empresas pueden ejecutar la plataforma en su propia infraestructura (edición Docker auto-hospedada) para que los datos operativos se queden con ellas. No hay fecha pública de lanzamiento y no vamos a inventarla. Detalles y novedades en [permitiv.com](https://permitiv.com).

## Qué hacer mañana

- Toma tres permisos recientes y anota qué condiciones comprobó una persona copiando números.
- Pasa las diez preguntas anteriores por tu sistema actual o por el proveedor que estés valorando.
- Pide una demostración del registro de auditoría: cambia algo y comprueba cómo se ve el cambio.
- Decide dónde deben estar tus datos de permisos antes de comparar precios.

## Preguntas frecuentes

### ¿Qué es un software de permisos de trabajo?

Un software que crea, aprueba, activa y cierra permisos de trabajo de forma digital, comprueba condiciones como mediciones de gases y certificaciones, y guarda un registro consultable y verificable.

### ¿Puede la IA aprobar un permiso?

No debería. La IA puede preparar borradores y responder preguntas; la activación debe depender de reglas legibles y de la firma de una persona concreta.

### ¿Permitiv está disponible hoy?

Todavía no. La base está construida y probada en seguridad, y los primeros módulos están en desarrollo. Sigue el avance en permitiv.com.
