Un revert reason en viem suele ser preciso: la función del contrato, el error personalizado y sus argumentos. Activa el batching de multicall en el cliente y la misma llamada fallida puede volver como "Execution reverted for an unknown reason." Los datos siguen ahí; simplemente viem no los decodifica en ese camino. Se reportó como el [issue #4006 de viem](https://github.com/wevm/viem/issues/4006) en octubre de 2025 y se cerró como "not planned", así que es un comportamiento con el que hay que diseñar, no un bug que vaya a desaparecer. Aquí explicamos por qué ocurre y tres formas de mantener errores legibles.

## Dónde está el batching de multicall en viem

Hay dos ajustes distintos que se llaman `batch`, y es fácil confundirlos:

| Ajuste | Dónde | Qué hace |
|---|---|---|
| `batch.multicall` | `createPublicClient({ batch: { multicall: true } })` | agrupa los `eth_call` hechos en una ventana corta en una sola llamada `aggregate3` de Multicall3 |
| `batch` | `http(url, { batch: true })` | envía varias peticiones JSON-RPC en una sola petición HTTP |

Los dos están desactivados por defecto. Solo el primero cambia cómo se ven los reverts:

```ts
const client = createPublicClient({
  chain: base,
  transport: http(rpcUrl),
  batch: { multicall: true },
})
```

## Por qué desaparece el revert reason en viem

Con el batching de multicall, tu `readContract` no se envía como un `eth_call` propio. Se convierte en una entrada de `aggregate3`, que devuelve `(bool success, bytes returnData)[]`. Cuando tu llamada interna hace revert, la llamada externa sigue teniendo éxito y los bytes del revert vuelven dentro de `returnData`.

Los bytes sobreviven; quien abrió el #4006 mostró los mismos datos en bruto en los dos modos. Lo que cambia es el formateo: el camino que convierte los datos del revert en "reverted with the following reason" está pensado para un `eth_call` directo. En el camino de multicall obtienes el mensaje genérico, y Sentry se llena de errores con los que nadie puede hacer nada.

La ruta de depuración típica sale cara: culpar al proveedor RPC, cambiar de proveedor, revisar el ABI, añadir los fragmentos de error. Nada de eso ayuda, porque la causa es un ajuste del cliente que se activó por rendimiento y se olvidó.

![Ilustración abstracta de un pipeline de datos en el que una rama conserva el detalle del error y la otra lo reduce a un símbolo genérico: el camino de multicall que oculta el revert reason en viem](/images/blog/viem-multicall-eats-revert-reasons/mid.webp)

## Tres formas de mantener errores legibles

**1. Simula antes de escribir.** `simulateContract` es la comprobación previa documentada para transacciones, y sus ejemplos muestran la forma estándar de leer un error decodificado:

```ts
try {
  await client.simulateContract({ address, abi, functionName: 'claim', account })
} catch (err) {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      showError(revert.data?.errorName ?? revert.shortMessage)
    }
  }
}
```

**2. Dos clientes, uno para cada tarea.** Mantén el batching donde compensa, en páginas que lanzan decenas de lecturas a la vez, y usa un cliente sin él en los flujos donde el usuario necesita un error claro. Mismo RPC, dos clientes, y la intención queda visible en el import.

**3. Decodifica tú los bytes.** Si tienes que quedarte con un solo cliente con batching, busca los datos del revert en la cadena de errores y pásalos a `decodeErrorResult({ abi, data })`. Necesita los fragmentos de error en tu ABI; los errores personalizados de OpenZeppelin 5, como `ERC721NonexistentToken`, se decodifican sin problema una vez están ahí. El lugar exacto de los datos en la cadena de errores es un detalle de implementación, así que cubre este código con un test que falle si viem lo cambia.

La acción explícita `multicall({ contracts })` es otro caso: con `allowFailure: true` devuelve cada fallo como `{ status: 'failure', error }`, decodificado con tu ABI. La trampa es solo el batching implícito.

## Nuestra lectura: optimizar no debe costar observabilidad

`batch.multicall` ahorra viajes de ida y vuelta, y en una galería o un panel con cincuenta lecturas eso importa. En un flujo que hace dos lecturas, la ventana de batching aporta poco, y el error que pierdes es justo el que necesita soporte.

Antes de activar cualquier optimización que se sitúe entre tu código y la red, hazte dos preguntas: ¿cómo se ve un fallo con ella activada? y ¿seguiremos sabiendo qué falló? Si la respuesta es "un motivo desconocido", esa optimización solo tiene sitio en páginas con muchas lecturas.

## Qué hacer mañana

1. Busca `multicall: true` en tu código y lista dónde se usa ese cliente.
2. Asegúrate de que toda escritura pasa antes por `simulateContract`.
3. Separa el cliente si las lecturas agrupadas sirven a flujos de cara al usuario.
4. Añade al ABI del frontend todos los errores personalizados que puedan lanzar los contratos.
5. Añade un test E2E que provoque un revert conocido y compruebe el nombre del error decodificado.

Un manejo claro de errores entre contratos y frontends forma parte de nuestro [desarrollo Web3](/es/pricing/web3-development). Para otro caso en que un comportamiento por defecto de una librería cambia valores en silencio, lee sobre el [bug de zona horaria de timestamptz en Prisma](/es/blog/prisma-timestamptz-timezone-offset-bug).

## Preguntas frecuentes

### ¿Afecta a la acción explícita multicall()?

No. Esa acción devuelve resultados por llamada y decodifica los fallos con el ABI que le pasas. El problema es el batching implícito a nivel de cliente.

### ¿Puedo saltarme el batching en una sola llamada?

La acción `call` de viem acepta un flag `batch` en su código fuente, pero no aparece en la documentación. Un segundo cliente es la vía documentada y más clara.

### ¿Desactivar el batching hará más lenta mi app?

Solo donde hay muchas lecturas a la vez. En flujos con una a tres lecturas, mide primero; la diferencia suele ser pequeña.
