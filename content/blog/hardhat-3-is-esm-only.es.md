La migración a Hardhat 3 parece un simple cambio de versión en `package.json` y resulta ser un pequeño proyecto. Hardhat 3 exige que el proyecto sea un módulo ES, registra los plugins de otra forma, abre las conexiones de red de manera explícita y añade perfiles de build que cambian tu bytecode. Hardhat 3.0 salió como beta en agosto de 2025 y se declaró estable en la 3.7.0, en mayo de 2026, así que la mayoría de equipos que siguen en Hardhat 2 tienen ahora este paso por delante. Este artículo ordena los pasos de forma que funcionen y señala los dos puntos donde los proyectos pierden más tiempo.

## Por qué la migración a Hardhat 3 no es una simple actualización

La [guía oficial de migración](https://hardhat.org/docs/migrate-from-hardhat2) lo dice sin rodeos: Hardhat 3 requiere que tu proyecto sea un módulo ES. Una configuración de Hardhat 2 con `module.exports` y `require()` deja de cargarse, aunque no haya cambiado nada en tu Solidity. Eso es lo que despista: los contratos están bien; lo que se ha movido es el cargador, una capa por debajo.

El error habitual es renombrar la configuración a `.cjs`. Va en la dirección contraria: Hardhat 3 quiere que el proyecto pase a ESM, no que se quede anclado en CommonJS.

## La migración, paso a paso

**1. Convierte el proyecto a ESM.** Añade `"type": "module"` a `package.json`. Sustituye `require` por `import`, y `__dirname` por rutas construidas a partir de `import.meta.url`.

**2. Reescribe la configuración con `defineConfig` y lista todos los plugins.**

```ts
import { defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: { version: "0.8.39" },
});
```

En Hardhat 2 bastaba con importar un plugin para activarlo. En Hardhat 3 tienes que importarlo **y** añadirlo a `plugins`. Un plugin solo importado no hace nada, y sin dar error.

**3. Abre las conexiones de red de forma explícita.** `hre.network` ya no es una conexión única y siempre disponible. Los scripts y los tests crean una:

```ts
import { network } from "hardhat";

const { viem } = await network.create();
const counter = await viem.deployContract("Counter");
```

Cuidado con los tutoriales antiguos: `network.connect()` sigue funcionando, pero quedó obsoleto en Hardhat 3.4.0 en favor de `network.create()` y `network.getOrCreate()`.

**4. Decide cómo despliegas.** Hardhat Ignition es el sistema de despliegue integrado. Si usas `hardhat-deploy`, su línea 2.x es compatible con Hardhat 3 pero se basa en otra librería (rocketh) con una API nueva, así que planifícalo como una reescritura de tus scripts de despliegue, no como un cambio de versión.

**5. Fija los ajustes del build.** Lo vemos en la siguiente sección; es el paso que los equipos se saltan.

![Ilustración isométrica abstracta de un bloque de módulo CommonJS que se transforma en un conector de módulo ES, con bloques de plugins esperando a ser listados: el núcleo de la migración a Hardhat 3](/images/blog/hardhat-3-is-esm-only/mid.webp)

## La trampa de los perfiles de build

Hardhat 3 añade [perfiles de build](https://hardhat.org/docs/guides/writing-contracts/build-profiles). El perfil `default` compila sin optimizador. El perfil `production` activa el optimizador (200 runs) y los builds aislados, e Ignition usa `production` por defecto.

La consecuencia: el bytecode que pruebas en local puede no ser el que despliegas, y la verificación del contrato en un explorador falla porque los ajustes que das por supuestos no son los que se usaron. La solución es aburrida y fiable:

| Ajuste | Recomendación |
|---|---|
| `version` | exacta, nunca un rango |
| `optimizer` | explícito en cada perfil que uses |
| `evmVersion` | explícito, acorde con la cadena de destino |
| `viaIR` | igual en tests y en despliegue |

Después, ejecuta la batería de tests con el mismo perfil con el que despliegas, al menos en el CI.

## Nuestra lectura: planifica la versión mayor como un proyecto

Una versión mayor es una declaración de intenciones: los mantenedores se han permitido romper cosas. No dice nada de cuánto trabajo te cuesta esa ruptura. Hardhat 3 es un buen ejemplo: cada cambio es razonable, pero juntos tocan la configuración, todos los scripts, todas las fixtures de test y el pipeline de despliegue.

Lo práctico es tratarlo como un trabajo propio: una rama aparte, una pasada completa de tests, una decisión meditada sobre la herramienta de despliegue y una comparación de bytecode antes del primer despliegue en producción. Meterlo en una actualización rutinaria de dependencias es la forma de acabar depurando un cargador de configuración un viernes.

## Qué hacer mañana

1. Lee la guía de migración entera una vez, antes de cambiar nada.
2. Crea una rama, añade `"type": "module"` y convierte la configuración.
3. Lista cada plugin en `plugins` y comprueba después que cada uno se ejecuta de verdad.
4. Sustituye el uso directo de `hre.network` por `network.create()`.
5. Fija compilador, optimizador y versión de EVM en cada perfil; compara el bytecode con el build de Hardhat 2.
6. Elige entre Ignition y hardhat-deploy 2.x y reserva tiempo para reescribir los scripts de despliegue.

Las migraciones de toolchain como esta forman parte de nuestro [desarrollo Web3](/es/pricing/web3-development). Los ajustes del compilador importan también más allá de Hardhat; lee [por qué via-ir no era una solución segura para stack too deep](/es/blog/solidity-stack-too-deep-spill-bug).

## Preguntas frecuentes

### ¿Puedo mantener una configuración CommonJS en Hardhat 3?

No. Hardhat 3 exige que el proyecto sea un módulo ES, y la guía de migración no ofrece ningún modo CommonJS.

### ¿Por qué dejaron de funcionar mis plugins después de que la configuración compilara?

Porque importar ya no basta. Cada plugin también debe figurar en el array `plugins` de `defineConfig`.

### ¿Por qué falla la verificación en el explorador después de migrar?

Normalmente por los perfiles de build: el despliegue usó los ajustes de `production`, distintos de los que usas al verificar. Fija los ajustes de forma explícita.
