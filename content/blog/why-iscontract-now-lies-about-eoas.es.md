¿Cómo comprobar si una dirección es un contrato en Solidity? Durante años la respuesta fue `account.code.length > 0`, y su contrario se usaba como "esto es una persona". Desde que la actualización Pectra activó [EIP-7702](https://eips.ethereum.org/EIPS/eip-7702) en la mainnet de Ethereum en mayo de 2025, esa respuesta falla en las dos direcciones: una wallet normal puede tener código, y una transacción puede ejecutar lógica propia mientras `msg.sender == tx.origin`. Este artículo explica qué cambió, qué comprobaciones se rompen y la prueba de tres estados que las sustituye.

## Qué cambió con EIP-7702

EIP-7702 permite que una cuenta de propiedad externa (EOA) firme una autorización que la apunta a un contrato delegado. A partir de ahí, el código de la cuenta es un **indicador de delegación** de 23 bytes:

```
0xef0100 || <20-byte delegate address>
```

Las llamadas a la EOA ejecutan el código del delegado en el contexto de la propia EOA. Visto desde otro contrato:

| Opcode sobre una EOA delegada | Devuelve |
|---|---|
| `EXTCODESIZE` | 23, el tamaño del indicador |
| `EXTCODEHASH` | el hash del indicador, no del código del delegado |
| `EXTCODECOPY` | los bytes del indicador |

La clave privada sigue controlando la cuenta. Una wallet delegada sigue siendo una persona, pero ahora parece un contrato pequeño.

## Cuatro comprobaciones que ahora dan una respuesta errónea

**1. "Sin contratos" mediante la longitud del código.** `require(msg.sender.code.length == 0)` rechaza ahora a todo usuario que haya convertido su cuenta en una smart account 7702. Si la regla pretendía frenar bots, ahora también bloquea a usuarios reales de wallets modernas.

**2. "Sin contratos" mediante `tx.origin`.** `require(msg.sender == tx.origin)` era un filtro antibots muy popular. Una EOA delegada puede enviarse una transacción a sí misma, y el código del delegado puede llamar después a tu contrato varias veces en esa misma transacción, siempre con `msg.sender == tx.origin`. La comprobación pasa mientras se ejecuta lógica propia. Nunca fue una primitiva de seguridad; ahora ni siquiera es una heurística.

**3. Bifurcar según "es un contrato".** El código que trata las direcciones con código como contratos, para aplicar otras comisiones, reembolsos o callbacks, mete ahora a las EOA delegadas en la rama de contratos.

**4. Hooks del receptor.** Las transferencias seguras de ERC-721 y ERC-1155 llaman a `onERC721Received` / `onERC1155Received` cuando el destinatario tiene código. Una EOA delegada tiene código, así que el hook se llama; si el delegado no lo implementa, la transferencia hace revert. Es sobre todo un problema de quien desarrolla la wallet, pero los usuarios lo reportan a la dapp.

![Ilustración isométrica abstracta de un indicador de delegación de 23 bytes que se ramifica hacia un contrato delegado: por qué la longitud del código ya no sirve para comprobar si una dirección es un contrato en Solidity](/images/blog/why-iscontract-now-lies-about-eoas/mid.webp)

## Comprobar si una dirección es un contrato en Solidity: tres estados, no dos

La pregunta "¿tiene código?" tiene ahora tres respuestas con sentido:

```solidity
bytes3 constant DELEGATION_PREFIX = 0xef0100;

enum Kind { PlainEOA, DelegatedEOA, Contract }

function kindOf(address a) internal view returns (Kind) {
    bytes memory code = a.code;
    if (code.length == 0) return Kind.PlainEOA;
    if (code.length == 23 && bytes3(code) == DELEGATION_PREFIX) {
        return Kind.DelegatedEOA;
    }
    return Kind.Contract;
}
```

Decide en cada punto de llamada qué estado necesitas:

- **Niveles de comisión, precio para "particulares":** trata igual PlainEOA y DelegatedEOA; en ambos casos hay alguien con la clave detrás.
- **Política sobre delegados:** extrae el delegado (`address(bytes20(...))` tras el prefijo) y compáralo con una lista de implementaciones de wallet revisadas. OpenZeppelin incluye un helper para esto, `EIP7702Utils.fetchDelegate`.
- **"Solo personas, nada automatizado":** no hay una respuesta fiable en la cadena, y nunca la hubo. Un contrato en construcción también tiene código vacío. Usa firmas, límites de frecuencia o allowlists.

La misma lógica vale fuera de la cadena. `eth_getCode` devuelve `0x` para una EOA normal, `0xef0100…` para una delegada y otro bytecode para un contrato, así que indexadores y frontends pueden clasificar direcciones en los mismos tres estados.

## Nuestra lectura: comprobar la identidad es una decisión de diseño

La mayoría de estos filtros eran atajos para una pregunta que el código realmente quería hacer: "¿puedo confiar en que este llamante se comporte como una persona?". La longitud del código era un indicador cómodo porque, antes de 2025, solo los contratos tenían código. EIP-7702 no creó la debilidad; eliminó la coincidencia que la ocultaba.

Cuando revisamos contratos, tratamos cada `code.length`, `extcodesize`, `isContract` y `tx.origin` como una pregunta para el equipo: ¿qué querías decir aquí y sigue siendo cierto? Casi siempre la respuesta es uno de los tres estados anteriores, y el arreglo son unas pocas líneas.

## Qué hacer mañana

1. Busca en el código `code.length`, `extcodesize`, `isContract`, `tx.origin` y `extcodehash`.
2. Para cada resultado, anota cuál de los tres estados necesita la lógica.
3. Sustituye los filtros antibots por firmas, allowlists o límites por dirección.
4. Ejecuta los tests en una cadena local con el hardfork Prague o posterior, para que existan EOA delegadas en el entorno de pruebas.
5. Comprueba que las allowlists basadas en `EXTCODEHASH` no acepten por error una cuenta delegada.

Las comprobaciones sobre quién llama son un punto fijo de nuestra [auditoría de smart contracts](/es/pricing/smart-contract-audit). Para otro caso en que una suposición conocida cambió sin hacer ruido, lee sobre el [bug de delete con transient storage en Solidity](/es/blog/solidity-transient-storage-delete-bug).

## Preguntas frecuentes

### ¿Una EOA delegada sigue controlada por su clave privada?

Sí. La clave puede seguir firmando transacciones y puede cambiar o eliminar la delegación con una nueva autorización.

### ¿OpenZeppelin sigue teniendo Address.isContract?

No. Se eliminó en OpenZeppelin Contracts 5.0, en parte porque la comprobación se usaba mal con mucha frecuencia.

### ¿Cómo sé si una wallet está delegada?

Llama a `eth_getCode` para la dirección. Si el resultado empieza por `0xef0100`, está delegada, y los 20 bytes siguientes son la dirección del delegado.
