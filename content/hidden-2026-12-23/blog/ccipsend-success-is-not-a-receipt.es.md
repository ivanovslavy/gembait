Un receptor de Chainlink CCIP es el contrato de la cadena de destino que recibe los tokens y el mensaje. La mayoría de los bugs contables cross-chain nacen de tomar el lado de origen como la verdad: `ccipSend` devolvió un ID de mensaje, el explorador está en verde, así que se actualizan los libros. Un envío exitoso demuestra que el mensaje salió. No demuestra cuánto llegó, ni que tu receptor se ejecutara, ni que lo hiciera una sola vez. Aquí relacionamos esas brechas con la documentación de CCIP y damos las reglas que aplicamos en las revisiones.

## Qué garantiza realmente un ccipSend exitoso

En la cadena de origen, `ccipSend` cobra la comisión, bloquea o quema los tokens y emite el mensaje. Todo lo demás ocurre después y en otro sitio:

| Paso | Dónde | Puede diferir de lo enviado |
|---|---|---|
| Comisión del pool en puntos básicos | origen, antes de bloquear/quemar | el importe se reduce |
| Conversión de decimales | pool de destino | el importe se redondea a la precisión de destino |
| Ejecución de `ccipReceive` | destino | puede hacer revert → el mensaje queda en `FAILURE` |
| Receptor sin código o sin la interfaz | destino | llegan los tokens, `ccipReceive` nunca se llama |

Las cuatro están documentadas. Las [comisiones de CCIP](https://docs.chain.link/ccip/concepts/fees-and-billing) indican que la comisión de un token pool puede ser un porcentaje descontado del importe transferido. Los [token pools](https://docs.chain.link/ccip/v1/evm/concepts/cross-chain-token/token-pools) redondean a los decimales de la cadena de destino. Un receptor que hace revert deja el mensaje en un estado fallido que puede [ejecutarse manualmente](https://docs.chain.link/ccip/concepts/manual-execution). Y si la dirección receptora no tiene código o no declara la interfaz de receptor, solo se transfieren los tokens.

## Regla 1 del receptor de Chainlink CCIP: contabiliza lo que llegó

Un receptor de CCIP recibe `Client.Any2EVMMessage`, cuyo campo `destTokenAmounts` contiene los importes de tokens en la representación de la cadena de destino. Ese es el número con el que hay que contabilizar, no el importe guardado en la cadena de origen:

```solidity
function _ccipReceive(Client.Any2EVMMessage memory m) internal override {
    if (!allowedSource[m.sourceChainSelector][abi.decode(m.sender, (address))])
        revert UnknownSender();
    if (m.destTokenAmounts.length != 1 || m.destTokenAmounts[0].token != asset)
        revert UnexpectedTokens();
    uint256 received = m.destTokenAmounts[0].amount;
    _credit(abi.decode(m.data, (address)), received);
}
```

Si el origen debe mostrar participaciones al instante, márcalas como provisionales y liquídalas al llegar la confirmación con el importe recibido. Nada es definitivo hasta que se cuenta en la cadena donde está el dinero.

![Ilustración isométrica abstracta de un paquete que se divide en otro más pequeño entre dos plataformas: la diferencia que un receptor de Chainlink CCIP debe conciliar](/images/blog/ccipsend-success-is-not-a-receipt/mid.webp)

## Regla 2: vincula cada instrucción a su receptor

Los sistemas cross-chain suelen pasar instrucciones firmadas: informes, aprobaciones de retirada, órdenes de rebalanceo. Una firma solo sobre el contenido puede reutilizarse en otra cadena o en otra instancia del mismo contrato. Mete el destino dentro de los datos firmados:

```solidity
bytes32 digest = keccak256(abi.encode(
    REPORT_TYPEHASH, block.chainid, address(this), reportHash, nonce
));
```

Después consume el nonce. Es la idea de la separación de dominio de EIP-712, aplicada a los mensajes de tu propio protocolo. CCIP autentica el transporte; no sabe qué significa tu payload.

## Regla 3: reintenta solo lo que puede cambiar

Un mensaje fallido se puede reintentar manualmente, a menudo con más gas. Eso ayuda cuando la causa era temporal. No ayuda cuando la causa es estructural, por ejemplo un importe tan pequeño que el vault de destino lo redondea a cero participaciones. Cada reintento choca contra el mismo muro y, si tu lógica procesa los mensajes en orden, bloquea todo lo que viene detrás.

Antes de guardar un reintento, pregúntate qué haría que la misma llamada tuviera éxito más tarde. Si la respuesta es "nada", registra el importe aparte, emite un evento y sigue. `previewDeposit` en un vault ERC-4626 responde a la pregunta de las cero participaciones sin mover fondos.

Los propios [Cross-chain Vault Adapters](https://docs.chain.link/solutions/cross-chain-vault-adapter) de Chainlink muestran la misma distinción: allí los fallos se retienen en lugar de revertirse, el CCIP Explorer sigue mostrando éxito, y por eso la documentación indica seguir el evento `MessageFailed`. "Entregado" y "depositado" son dos estados distintos.

## Nuestra lectura: prueba con un puente hostil

Estos bugs sobreviven porque el puente de pruebas es demasiado amable. Un router simulado que siempre entrega exactamente lo enviado, una vez y en orden, solo puede probar el camino feliz. Dale controles: que descuente una comisión, que redondee a menos decimales, que entregue dos veces, que entregue tarde, que haga revert en el receptor. Después comprueba un invariante tras cada paso:

```text
shares or credits issued  <=  assets actually received on the destination
```

Añade tests sobre fork contra los token pools reales que usas, y un test que reproduzca una instrucción firmada contra todos los demás receptores y cadenas de tu entorno, esperando un revert en cada caso.

## Qué hacer mañana

1. Localiza cada punto que actualiza saldos al tener éxito `ccipSend` y llévalo al receptor.
2. Lee `destTokenAmounts` en cada receptor; no reutilices nunca el importe de origen.
3. Añade `chainid` y `address(this)` a cada instrucción cross-chain firmada.
4. Clasifica los fallos en temporales o estructurales antes de permitir reintentos.
5. Monitoriza los mensajes fallidos y tus propios eventos de fallo, no solo el estado del explorador.

Los receptores cross-chain son un punto prioritario de nuestra [auditoría de smart contracts](/es/pricing/smart-contract-audit). Para un cambio relacionado en lo que puede hacer una dirección, lee [cómo comprobar si una dirección es un contrato tras EIP-7702](/es/blog/why-iscontract-now-lies-about-eoas).

## Preguntas frecuentes

### Si ccipReceive hace revert, ¿se pierden los tokens?

No. El mensaje queda registrado como fallido y puede ejecutarse manualmente, normalmente tras corregir la causa o con un límite de gas mayor.

### ¿Por qué mi receptor recibió tokens pero no el mensaje?

Si la dirección no tiene código, o `supportsInterface` devuelve false o hace revert, CCIP transfiere solo los tokens y nunca llama a `ccipReceive`.

### ¿El ID del mensaje es prueba de entrega?

No. Es un número de seguimiento. La entrega depende de la finalidad en origen, de la ejecución en destino y de que tu receptor no haga revert.
