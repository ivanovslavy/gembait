La función parseUnits de viem convierte una cadena decimal como `"1.45"` en unidades del token como `bigint`, y casi todos los campos de importe de una app con viem o wagmi pasan por ella. En julio de 2026 un reporte demostró que, con cadenas fraccionarias largas, podía redondear hacia el lado equivocado: el paso de redondeo pasaba por un `Number` de JavaScript. La corrección llegó en viem 2.55.4. Este artículo explica el mecanismo, cómo comprobar tu versión y cómo decidir qué debería hacer un parser de importes con los decimales que sobran.

## Cómo redondea parseUnits de viem los decimales de más

`parseUnits(value, decimals)` multiplica la cadena por 10^decimals sin coma flotante. `parseUnits("1.5", 6)` da `1500000n` para un token de 6 decimales como USDC; `parseEther` es la misma función con 18 decimales.

Cuando la cadena tiene más decimales que el token, viem redondea en lugar de lanzar un error. El [issue #4855](https://github.com/wevm/viem/issues/4855) mostró cómo lo hacía el código antiguo: tomaba el último dígito conservado más toda la cola descartada y llamaba a `Math.round(Number(...))`. Un `Number` de JavaScript es un double de 64 bits que guarda unos 15–17 dígitos significativos:

```js
Number('4.499999999999999999')  // 4.5
Math.round(4.5)                 // 5
```

El valor está por debajo de la mitad, pero el double más cercano es exactamente 4,5, así que redondea hacia arriba:

```ts
parseUnits('1.4499999999999999999', 1)
// before the fix: 15n   correct: 14n
```

## La corrección y cómo verificar tu versión

El [PR #4859](https://github.com/wevm/viem/pull/4859), fusionado el 18 de julio de 2026, delega el parseo de unidades en el módulo `Value` de Ox. Ahora mira solo el primer dígito descartado como carácter y hace el acarreo en el espacio de cadenas y `bigint`: redondeo half-up sin ningún float. La primera versión que lo incluye es la **2.55.4**.

| Comprobación | Comando | Resultado correcto |
|---|---|---|
| Versión instalada | `npm ls viem` | todas las copias ≥ 2.55.4 |
| Comportamiento | `parseUnits('1.4499999999999999999', 1)` | `14n` |
| Copias transitivas | `npm ls viem --all` | ninguna copia antigua fijada por otro paquete |

Revisa todo el árbol: los monorepos y los SDK suelen traer su propia copia más antigua.

![Ilustración abstracta de dígitos que pasan por una lente redonda borrosa y por bloques cuadrados nítidos: el paso por float detrás del bug de redondeo de parseUnits de viem](/images/blog/viem-parseunits-rounding-bug/mid.webp)

## Quién estaba realmente expuesto

La entrada humana casi nunca lo provoca: nadie teclea diecinueve decimales. El camino realista son las cadenas generadas por máquina:

- resultados de `precio × cantidad` de una librería decimal, serializados con toda su precisión;
- importes de APIs de exchanges o de precios con más dígitos que el token;
- valores convertidos entre tokens con distintos decimales.

Esas cadenas pasan por la rama de redondeo en cada llamada. La mayoría de las veces el resultado seguía siendo correcto, porque la cola no caía junto a un límite de redondeo. Eso es justo lo que hacía difícil ver el bug: una unidad errónea entre miles de registros.

## Nuestra lectura: decide si quieres redondear

El bug está corregido, pero plantea una pregunta mejor: ¿debe un parser de dinero redondear en silencio?

[ethers v6](https://docs.ethers.org/v6/api/utils/#parseUnits) responde que no. Su `parseUnits("1.2345678", 6)` lanza un `NUMERIC_FAULT` ("too many decimals for format") en lugar de decidir por ti. viem eligió ser tolerante. Ambos diseños son válidos para una librería, pero tu aplicación debería tomar la decisión de forma explícita:

- **Pagos y transferencias:** trunca o rechaza en la entrada, para que el importe enviado nunca sea mayor que el que vio el usuario.
- **Visualización y estimaciones:** redondear está bien, pero hazlo una sola vez y en un solo sitio.
- **Cálculos internos:** mantén unidades `bigint` de principio a fin y convierte a cadena solo para mostrar, con `formatUnits`, que no tiene paso de redondeo.

Un helper estricto para el caso de pagos es corto:

```ts
function toUnitsStrict(value: string, decimals: number): bigint {
  const [, frac = ''] = value.split('.')
  if (frac.replace(/0+$/, '').length > decimals) {
    throw new Error(`more than ${decimals} decimals: ${value}`)
  }
  return parseUnits(value, decimals)
}
```

La regla general va más allá de viem: cada punto en que una cadena se convierte en `Number` puede cambiar un valor en silencio. Las matemáticas exactas fallan con ruido; las de coma flotante fallan con educación, y eso es peor.

## Qué hacer mañana

1. Ejecuta `npm ls viem --all` y actualiza todas las copias a 2.55.4 o posterior.
2. Busca en los flujos de dinero `Number(`, `parseFloat(` y el `+` unario sobre cadenas.
3. Decide por flujo: redondear, truncar o rechazar. Déjalo por escrito.
4. Añade valores de prueba hostiles: colas de diecinueve dígitos, `…4999999…`, límites exactos en `…5`, `decimals: 0`.
5. Mantén los importes como unidades `bigint` entre la API y la llamada al contrato.

El manejo de importes entre frontend, backend y contrato forma parte de nuestro [desarrollo Web3](/es/pricing/web3-development). Otro ajuste de viem con un coste oculto es el [batching de multicall, que oculta los revert reasons](/es/blog/viem-multicall-eats-revert-reasons).

## Preguntas frecuentes

### ¿También estaban afectadas parseEther y parseGwei?

Sí. Ambas llaman a `parseUnits` con 18 y 9 decimales, así que compartían el camino de redondeo y comparten la corrección.

### ¿formatUnits tiene el mismo problema?

No. Va de `bigint` a cadena insertando el punto decimal. No hay nada que redondear.

### ¿ethers redondea los decimales de más?

No. ethers v6 lanza "too many decimals for format"; los ceros finales más allá de los decimales se permiten.
