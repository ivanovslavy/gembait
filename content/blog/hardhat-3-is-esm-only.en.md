A Hardhat 3 migration looks like a version bump in `package.json` and turns out to be a small project. Hardhat 3 requires the project to be an ES module, registers plugins differently, opens network connections explicitly and adds build profiles that change your bytecode. Hardhat 3.0 shipped as a beta in August 2025 and was declared stable in 3.7.0 in May 2026, so most teams on Hardhat 2 now face this move. This article puts the steps in the order that works and marks the two places where projects lose the most time.

## Why a Hardhat 3 migration is not an upgrade

The [official migration guide](https://hardhat.org/docs/migrate-from-hardhat2) states the core change plainly: Hardhat 3 requires your project to be an ES module. A Hardhat 2 config with `module.exports` and `require()` stops loading, even though nothing in your Solidity changed. That is what confuses people: the contracts are fine, the loader one layer below them is what moved.

The usual wrong turn is renaming the config to `.cjs`. It goes in the opposite direction; Hardhat 3 wants the project to move to ESM, not to pin CommonJS.

## The migration, step by step

**1. Make the project ESM.** Add `"type": "module"` to `package.json`. Replace `require` with `import`, and `__dirname` with paths built from `import.meta.url`.

**2. Rewrite the config with `defineConfig` and list every plugin.**

```ts
import { defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: { version: "0.8.39" },
});
```

In Hardhat 2 an import was enough to activate a plugin. In Hardhat 3 you must import it **and** add it to `plugins`. A plugin that is only imported does nothing, without an error.

**3. Open network connections explicitly.** `hre.network` is no longer a single, always-available connection. Scripts and tests create one:

```ts
import { network } from "hardhat";

const { viem } = await network.create();
const counter = await viem.deployContract("Counter");
```

Watch out for older tutorials: `network.connect()` still works but was deprecated in Hardhat 3.4.0 in favour of `network.create()` and `network.getOrCreate()`.

**4. Decide on deployments.** Hardhat Ignition is the built-in deployment system. If you use `hardhat-deploy`, its 2.x line supports Hardhat 3 but is built on a different library (rocketh) with a new API, so plan it as a rewrite of your deploy scripts, not as a version bump.

**5. Pin build settings.** See the next section; this is the step teams skip.

![Abstract isometric illustration of a CommonJS module block reshaped into an ES module socket, with plugin blocks waiting to be listed, the core of a Hardhat 3 migration](/images/blog/hardhat-3-is-esm-only/mid.webp)

## The build profile trap

Hardhat 3 adds [build profiles](https://hardhat.org/docs/guides/writing-contracts/build-profiles). The `default` profile compiles without the optimizer. The `production` profile enables the optimizer (200 runs) and isolated builds, and Ignition uses `production` by default.

The consequence: the bytecode you test locally can differ from the bytecode you deploy, and contract verification on an explorer fails because the settings you assume are not the settings used. The fix is boring and reliable:

| Setting | Recommendation |
|---|---|
| `version` | exact, never a range |
| `optimizer` | set explicitly in every profile you use |
| `evmVersion` | set explicitly, matching the target chain |
| `viaIR` | the same in tests and deployment |

Then run the test suite with the same profile you deploy with, at least in CI.

## Our reading: plan the major version as a project

A major version is a statement of intent: the maintainers allowed themselves to break things. It says nothing about how much work the breakage costs you. Hardhat 3 is a good example: each change is reasonable, but together they touch the config, every script, every test fixture and the deploy pipeline.

The practical approach is to treat it as its own piece of work: a separate branch, a full test pass, a deliberate decision on the deployment tool and a bytecode comparison before the first production deploy. Bundling it into a routine dependency update is how teams end up debugging a config loader on a Friday.

## What to do tomorrow

1. Read the migration guide once, end to end, before changing anything.
2. Create a branch, add `"type": "module"` and convert the config.
3. List every plugin in `plugins`, then check that each one actually runs.
4. Replace direct `hre.network` use with `network.create()`.
5. Pin compiler, optimizer and EVM version in every profile; compare bytecode with the Hardhat 2 build.
6. Choose Ignition or hardhat-deploy 2.x and budget the deploy-script rewrite.

Toolchain migrations like this are part of our [Web3 development work](/en/pricing/web3-development). Compiler settings matter beyond Hardhat too; see [why via-ir was not a safe fix for stack too deep](/en/blog/solidity-stack-too-deep-spill-bug).

## FAQ

### Can I keep a CommonJS config in Hardhat 3?

No. Hardhat 3 requires the project to be an ES module, and the migration guide offers no CommonJS mode.

### Why did my plugins stop working after the config compiled?

Because importing is no longer enough. Every plugin must also be listed in the `plugins` array of `defineConfig`.

### Why does explorer verification fail after the migration?

Usually because of build profiles: deployment used `production` settings that differ from what you verify with. Pin the settings explicitly.
