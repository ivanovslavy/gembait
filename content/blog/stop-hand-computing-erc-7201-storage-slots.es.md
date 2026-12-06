El almacenamiento con espacio de nombres ERC-7201 es la forma en que los contratos actualizables modernos evitan que su estado colisione: cada módulo guarda sus datos en un slot derivado de una cadena única. El punto débil siempre ha sido que ese slot era una constante hexadecimal de 32 bytes escrita a mano en el código, y el compilador nunca la comprobaba. Solidity 0.8.35 añade un builtin `erc7201` que calcula el slot en tiempo de compilación. Aquí verás el riesgo, el patrón nuevo y una migración verificable.

## Qué resuelve el almacenamiento con espacio de nombres ERC-7201

Con la herencia normal, Solidity coloca las variables de estado en orden. Añade una variable a un contrato base en una actualización y todo lo posterior se desplaza. Es la clásica colisión de almacenamiento en proxies, y ha roto actualizaciones reales.

[ERC-7201](https://eips.ethereum.org/EIPS/eip-7201) da a cada módulo su propia región. El slot base se calcula a partir de un identificador de namespace:

```solidity
keccak256(abi.encode(uint256(keccak256(bytes(id))) - 1)) & ~bytes32(uint256(0xff))
```

El `- 1` hace que la preimagen sea desconocida, y enmascarar el último byte deja sitio para 256 slots consecutivos. OpenZeppelin Contracts 5 usa este patrón en todos sus contratos actualizables.

## El riesgo: un hash que nadie comprueba

Hasta ahora, el patrón en el código tenía este aspecto:

```solidity
/// @custom:storage-location erc7201:example.main
struct MainStorage { uint256 total; address admin; }

// keccak256(abi.encode(uint256(keccak256("example.main")) - 1)) & ~bytes32(uint256(0xff))
bytes32 private constant MAIN_LOCATION =
    0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500;
```

Tres cosas deben coincidir: la cadena de la anotación, la cadena que se hasheó y la constante. El compilador no comprueba ninguna. Una constante copiada de otro proyecto, una cadena renombrada sin recalcular, un error en un solo dígito hexadecimal: todo compila, se despliega y apunta dos módulos a los mismos slots. Nada hace revert. Lo ves más tarde como valores que "cambian solos".

## La solución en Solidity 0.8.35: que calcule el compilador

La [versión 0.8.35](https://www.soliditylang.org/blog/2026/04/29/solidity-0.8.35-release-announcement/) añade `erc7201(string) returns (uint)`, un builtin que el compilador evalúa en tiempo de compilación. Es estable y no necesita el flag `--experimental`. Para el patrón de struct con namespace, calcula el slot en una variable local:

```solidity
pragma solidity ^0.8.35;

/// @custom:storage-location erc7201:example.main
struct MainStorage { uint256 total; address admin; }

function _main() private pure returns (MainStorage storage $) {
    uint256 slot = erc7201("example.main");
    assembly { $.slot := slot }
}
```

Un detalle que comprobamos con solc 0.8.39: una `bytes32 constant X = bytes32(erc7201(...))` no se puede leer desde inline assembly (error 7615, ahí solo se admiten constantes literales), así que la variable local es la forma que compila. El builtin también sirve como base del layout de todo un contrato: `contract Vault layout at erc7201("example.main") { ... }`.

El slot es el mismo valor que tendría una constante correcta escrita a mano. La diferencia es que ya no puede estar mal. Mantén la anotación `@custom:storage-location`, porque herramientas como el plugin de upgrades de OpenZeppelin la leen para validar los layouts.

![Ilustración isométrica abstracta de dos retículas de almacenamiento que se resuelven cada una en sus propios slots: la idea del almacenamiento con espacio de nombres ERC-7201](/images/blog/stop-hand-computing-erc-7201-storage-slots/mid.webp)

## Nuestra lectura: las constantes derivadas son cosa del compilador

La regla general es anterior a ERC-7201. Todo valor derivado de una cadena del código debería derivarlo el compilador, no escribirlo una persona:

| Valor | Escrito a mano (arriesgado) | Derivado (seguro) |
|---|---|---|
| Selector de función | `0xa9059cbb` | `IERC20.transfer.selector` |
| Id de rol | hash literal | `keccak256("MINTER_ROLE")` |
| Typehash EIP-712 | hash literal | `keccak256("Permit(...)")` |
| Slot ERC-7201 | hash literal | `erc7201("example.main")` (0.8.35+) |

Queda una trampa: la anotación y el argumento del builtin siguen siendo dos cadenas. Si el comentario dice `example.main` y la llamada dice `example.mian`, las herramientas y el runtime no coinciden. En la revisión, compáralas carácter a carácter.

Las cadenas de namespace también forman parte de la interfaz permanente del contrato. Cambiar una en una actualización lleva todos sus datos a una región vacía. El estado nuevo va a un namespace nuevo; los existentes no se renombran nunca.

## Cómo migrar un código existente

1. Sube el compilador a 0.8.35 o posterior en una rama aparte, compila y guarda los artefactos.
2. Sustituye cada constante de ubicación escrita a mano por `erc7201("<mismo id que en la anotación>")` en el getter.
3. Compila de nuevo con el mismo compilador y compara. Si todas las constantes eran correctas, el bytecode de runtime solo difiere en el hash de metadatos.
4. Si alguna constante cambia, detente: o la constante antigua o la cadena estaban mal. Lee los slots del proxy en producción (`cast storage <proxy> <slot>`) antes de decidir cuál contiene los datos.
5. Mantén en el CI las comprobaciones de seguridad de upgrades (`validateUpgrade` o el plugin de upgrades de Foundry) para que los cambios de layout rompan el build.

## Qué hacer mañana

- Busca `erc7201:` en tu código y anota cada anotación junto a su constante.
- Recalcula cada constante una vez con `cast index-erc7201 <id>` o con el builtin, y corrige cualquier discrepancia.
- En contratos nuevos, usa un compilador actual (0.8.39 en el momento de escribir esto) y no escribas nunca el hexadecimal a mano.
- Añade una regla de revisión: la cadena de la anotación es igual al argumento del builtin.

El layout de almacenamiento y la seguridad de los upgrades son parte habitual de nuestra [auditoría de smart contracts](/es/pricing/smart-contract-audit). El código actualizable también suele chocar con los límites del compilador; lee [por qué via-ir no era una solución segura para stack too deep](/es/blog/solidity-stack-too-deep-spill-bug).

## Preguntas frecuentes

### ¿Actualizar a 0.8.35 cambia mis contratos existentes?

No. El builtin es opcional. Las constantes escritas a mano siguen compilando como antes; el cambio solo elimina la posibilidad de un valor erróneo.

### ¿Puedo cambiar una cadena de namespace en una actualización?

No. Una cadena nueva significa un slot base nuevo, así que la nueva implementación lee almacenamiento vacío. Para estado nuevo, añade un namespace nuevo.

### ¿Sigo necesitando la anotación @custom:storage-location?

Sí. El builtin calcula el slot; la anotación indica a las herramientas de upgrades dónde vive el namespace.
