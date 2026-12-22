# anti-slop

The rules of [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) that
`@cloudflare/oxlint-config` does not carry, vendored from commit
`63dbb09f73438e550a6991dc6d778f979ffbf183` as its README asks. The other twelve
anti-slop rules reach the config through the `quality` plugin of
`@nkzw/oxlint-config`, which the Cloudflare config builds on.

| Rule | What it rejects |
| --- | --- |
| `no-module-mocking` | Vitest and Jest module mocks |
| `no-runtime-typeof` | ad hoc `typeof` narrowing instead of parsing |
| `no-shape-in-symbol-names` | `shape` in a local symbol name |
| `no-unknown-parameters` | `unknown` parameters, except `cause` and a type guard's subject |

Changes from upstream: the rules are plain objects typed with `satisfies Rule`
instead of `defineRule` calls, and `index.ts` exports a plain plugin object, so
nothing here imports `@oxlint/plugins` at run time. Bazel's lint action links
only `@cloudflare/oxlint-config`. The upstream tests are not vendored.

`../strict.ts` loads the plugin as `anti-slop` and turns its rules on.
