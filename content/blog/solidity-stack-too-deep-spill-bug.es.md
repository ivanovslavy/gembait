El error Stack too deep en Solidity es el que casi todo desarrollador de contratos acaba viendo, y la respuesta estándar viene impresa en el propio mensaje: compila con `--via-ir`. En julio de 2026 el equipo de Solidity publicó que el mecanismo detrás de esa respuesta llevaba siendo incorrecto desde la 0.7.2 en un patrón concreto: funciones mutuamente recursivas. Aquí explicamos qué hace esa vía de escape, quién estuvo expuesto y qué cambiar en tu build.

## Por qué aparece el error Stack too deep en Solidity

La EVM guarda los valores de trabajo en una pila, y sus instrucciones `DUP` y `SWAP` solo alcanzan las 16 posiciones superiores. Si una función mantiene vivos más valores de los que caben ahí, el compilador no puede generar su código. No es un aviso de estilo: es un límite de la máquina.

El pipeline IR (`viaIR: true`) suele esquivarlo con el **stack-to-memory mover**: las variables que no caben se trasladan a direcciones fijas de memoria y se leen con `mload`/`mstore`.

El truco tiene una condición previa: la función no puede ser recursiva. Todas las copias activas de la función comparten esa posición fija, así que si la función vuelve a entrar en sí misma, la llamada interna sobrescribe el valor de la externa. Por eso, antes de mover nada, el compilador construye un grafo de llamadas y excluye toda función que esté en un ciclo.

## El bug: una detección de ciclos que no veía bucles cruzados

Según el [aviso oficial](https://www.soliditylang.org/blog/2026/07/09/unsound-spill-in-mutual-recursion-bug/) (bug `UnsoundSpillInMutualRecursion`, SOL-2026-2, severidad media), la detección de ciclos podía pasar por alto una función cuando dos ciclos se cruzan:

```solidity
function a() internal { b(); c(); }
function b() internal { a(); }
function c() internal { b(); }
```

Las tres son recursivas. Una búsqueda en profundidad que marca `b` como terminada puede llegar después a `c → b`, detenerse ahí y no cerrar nunca el bucle de vuelta a `a`. Depende del orden de visita, y por eso cuesta tanto reproducirlo.

Si además la función mal clasificada era lo bastante grande como para necesitar el traslado a memoria, sus variables locales iban a posiciones fijas, la recursión las sobrescribía y el contrato calculaba un valor erróneo. Sin revert, sin evento, nada que la monitorización pudiera detectar. La versión 0.8.36 sustituyó la búsqueda por el algoritmo de componentes fuertemente conexas de Tarjan.

![Ilustración isométrica abstracta de un grafo de llamadas en el que un bucle nunca se cierra: el fallo del stack-to-memory mover de via-ir detrás de la solución al error Stack too deep](/images/blog/solidity-stack-too-deep-spill-bug/mid.webp)

## ¿Estuviste expuesto? Una lista breve

| Pregunta | Si la respuesta es "no" |
|---|---|
| ¿Compilado con `viaIR: true` en 0.7.2–0.8.35? | No afectado: el pipeline legacy nunca ejecuta el mover. |
| ¿Contiene funciones internas mutuamente recursivas? | No afectado. |
| ¿Dos de esos ciclos comparten una función? | No afectado. |
| ¿Un compilador corregido rechaza ahora una función que 0.8.35 aceptaba? | El binario antiguo casi seguro no trasladó nada ahí. |

El equipo analizó unos 207.000 contratos `via-ir` verificados en Sourcify, encontró 272 con una función mal clasificada y ninguno en el que el traslado incorrecto llegara a producirse. Eso cubre código público verificado, no tus repositorios privados. Desde la 0.8.21 el mover funciona con independencia del optimizador, de modo que desactivarlo nunca fue una protección.

Un segundo bug relacionado del mover (SOL-2026-4, colisión de posiciones de spill en recursión mutua) no se corrigió hasta la 0.8.37, y versiones posteriores arreglaron otros problemas. En el momento de escribir esto la versión actual es la 0.8.39, y es la que fijaríamos.

## Nuestra lectura: el error nuevo es una buena noticia

Lo útil es lo que pasa después de actualizar. Si el compilador corregido informa de repente de "Stack too deep" en código que ayer compilaba, no es una regresión. Está rechazando un traslado que nunca debió hacer. Volver a la 0.8.35 mantiene el riesgo y solo oculta el mensaje.

Las soluciones honestas son las de siempre:

- acotar las variables temporales en bloques `{ }` para que haya menos valores vivos a la vez;
- agrupar valores relacionados en un `struct` en memoria;
- dividir una función larga en helpers internos con entradas y salidas claras;
- sustituir la recursión por un bucle; en la cadena, la recursión rara vez compensa su gas y su riesgo.

La lección general: ante cualquier flag que convierta un fallo duro en un éxito silencioso, pregúntate de qué invariante depende y prueba el pipeline que despliegas. Un CI que compila sin `viaIR` mientras producción compila con él está probando otro programa.

## Qué hacer mañana

1. Busca `viaIR` en `hardhat.config.*` y `via_ir` en `foundry.toml`, incluidos los perfiles de release.
2. Si está activado, fija `solc` a la versión actual y recompila todo.
3. Trata cada nuevo "Stack too deep" como un hallazgo: reestructura, no bajes de versión.
4. Haz que el CI compile con los mismos ajustes de `viaIR`, optimizador y EVM que producción.
5. Revisa la [lista de bugs conocidos](https://docs.soliditylang.org/en/latest/bugs.html) para cada versión que publiques.

Una segunda revisión de un código compilado con `via-ir` forma parte de nuestro [desarrollo Web3](/es/pricing/web3-development). Otro bug que solo aparece con el pipeline IR es el [bug de `delete` en transient storage](/es/blog/solidity-transient-storage-delete-bug).

## Preguntas frecuentes

### ¿Me afecta si nunca activé via-ir?

No. El bug está en el stack-to-memory mover del pipeline IR. El pipeline legacy, que es el predeterminado en solc, Hardhat y Foundry, no lo ejecuta.

### ¿Ayuda desactivar el optimizador?

No a partir de la 0.8.21. Antes de esa versión, la exposición requería `--via-ir` y el optimizador a la vez.

### ¿Debo compilar contratos de producción con --via-ssa-cfg?

Todavía no. Desde la 0.8.36 este generador de código experimental SSA CFG puede trasladar valores a memoria, y el equipo lo presenta como el final a largo plazo de stack too deep, pero no es el backend predeterminado.
