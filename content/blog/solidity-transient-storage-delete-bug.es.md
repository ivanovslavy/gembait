La transient storage en Solidity llegó en la 0.8.28 como una funcionalidad limpia del lenguaje: declaras una variable de estado `transient` y el compilador usa los opcodes de EIP-1153 `TSTORE` y `TLOAD`, que se reinician al final de cada transacción. En febrero de 2026 el equipo de Solidity publicó el bug SOL-2026-1: con `--via-ir`, un `delete` sobre una variable transient podía compilarse como un borrado de almacenamiento persistente, o al revés. La corrección es solc 0.8.34. Aquí explicamos el bug, cómo revisar tus contratos y qué enseña sobre las funcionalidades nuevas.

## Cómo se compila la transient storage en Solidity

La transient storage es un espacio clave-valor separado, mucho más barato que `SSTORE` e ideal para bloqueos de reentrada y flags por transacción:

```solidity
address transient _caller;

modifier nonReentrant() {
    require(_caller == address(0), "reentrant");
    _caller = msg.sender;
    _;
    delete _caller;   // clears transient slot 0
}
```

El estado persistente y el transient usan layouts separados, así que `_caller` (transient) y una variable persistente pueden vivir ambas en el slot 0 sin tocarse. El compilador tiene que elegir el opcode correcto cada vez.

## El bug: un helper para dos tipos de almacenamiento

El generador de código IR crea pequeños helpers de Yul reutilizables, uno por operación y tipo, y los guarda en caché por nombre. Según el [aviso del equipo de Solidity](https://www.soliditylang.org/blog/2026/02/18/transient-storage-clearing-helper-collision-bug/), el nombre del helper de "poner a cero" no incluía la ubicación del almacenamiento. Un borrado persistente y uno transient del mismo tipo de valor compartían, por tanto, un único helper, y el que se generaba primero decidía si usaba `sstore` o `tstore`.

El resultado puede ser grave: el código fuente dice "libera el bloqueo transient" y el bytecode borra el slot 0 persistente, que en muchos contratos guarda el owner o un flag de inicialización. O bien el borrado persistente escribe en transient storage y no deja ningún efecto duradero.

El equipo lo califica de severidad **alta**. Un contrato solo estaba expuesto si se cumplía todo esto:

| Condición | Notas |
|---|---|
| solc 0.8.28 a 0.8.33, `viaIR: true` | el pipeline legacy no está afectado; la corrección es 0.8.34 |
| `delete` sobre una variable de estado transient | |
| un borrado de almacenamiento persistente de un tipo de valor coincidente en el mismo bytecode | también `pop()` o asignar un array más corto, porque los arrays se borran slot a slot como `uint256` |

Cuál de las dos ubicaciones se borraba realmente dependía del orden en que el generador procesaba el código. El análisis coordinado detrás del aviso encontró solo tres contratos desplegados que encajaban con el patrón, ninguno de ellos una aplicación pública en producción.

![Ilustración isométrica abstracta de un armario de almacenamiento permanente y otro temporal conectados a una sola palanca: el bug de borrado de la transient storage en Solidity con via-ir](/images/blog/solidity-transient-storage-delete-bug/mid.webp)

## Nuestra lectura: la auditoría se apoya en el compilador

SOL-2026-1 es instructivo por el lugar donde se esconde. Los tests unitarios suelen ejecutarse con el pipeline legacy mientras el build de release usa `via-ir`. Las herramientas formales razonan sobre el código Solidity y confían en el compilador. El código verificado en un explorador parece correcto, porque el código es correcto. Solo el Yul generado o el bytecode muestran el problema.

- **Una funcionalidad nueva del lenguaje es código nuevo del compilador.** La palabra clave `transient` era joven; el código que la unía a los antiguos helpers de borrado, más todavía. Quien la adopta pronto asume ese riesgo.
- **Borrar una variable transient a menudo es innecesario.** La transient storage se reinicia igualmente al terminar la transacción. Sí importa cuando una misma transacción usa el bloqueo dos veces, así que conviene saber por qué está esa línea.
- **Prueba el pipeline que publicas.** Si producción usa `viaIR`, el CI también, con la misma versión del compilador y los mismos ajustes del optimizador.

## Cómo revisar un contrato

1. Consulta la versión exacta del compilador y los ajustes en los artefactos del build o en los metadatos verificados del explorador.
2. Si la versión es 0.8.28–0.8.33 y `viaIR` está activado, busca en el código variables de estado `transient` que se borren o reinicien.
3. Genera el IR y busca un helper compartido:

```bash
solc --via-ir --ir MyContract.sol | grep -n "storage_set_to_zero"
```

Un borrado transient y uno persistente que llaman al mismo helper son la firma del bug. A partir de la 0.8.34 usan helpers distintos.

4. Recompila con 0.8.34 o posterior y compara el bytecode. Si ha cambiado, planifica un nuevo despliegue: actualizar el compilador no arregla el código que ya está en la cadena.

En un proxy eso es una actualización de la implementación; en un contrato inmutable, una migración.

## Qué hacer mañana

- Fija `solc` a una versión exacta y actual (0.8.39 en el momento de escribir esto; la corrección en sí está en la 0.8.34) en todo proyecto que use `transient`.
- Haz que el CI compile con los ajustes del pipeline de producción.
- Añade la [lista de bugs conocidos](https://docs.soliditylang.org/en/latest/bugs.html) de Solidity a tu checklist de release.
- Si un contrato adopta una funcionalidad reciente, pide al revisor que lea el IR generado de esa parte.

Los problemas a nivel de compilador como este son justo lo que una [auditoría de smart contracts](/es/pricing/smart-contract-audit) debe preguntar: versión, pipeline y funcionalidades usadas. Un caso relacionado con el mismo pipeline es el [bug de via-ir con stack too deep](/es/blog/solidity-stack-too-deep-spill-bug).

## Preguntas frecuentes

### ¿Me afecta si nunca usé via-ir?

No. El bug estaba solo en el generador de código IR. El pipeline legacy borra el almacenamiento persistente y el transient mediante código distinto.

### Actualicé a 0.8.34. ¿Ya está corregido mi contrato desplegado?

No. El bytecode desplegado no cambia. Tienes que recompilar y desplegar una nueva implementación o migrar.

### ¿Están implicados los mappings o arrays transient?

En las versiones afectadas Solidity solo admitía transient storage para tipos de valor, así que la exposición se limita a variables como `address transient` o `uint256 transient`.
