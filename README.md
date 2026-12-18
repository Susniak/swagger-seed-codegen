# swagger-seed-codegen

Generate deterministic JSON seed data for a mock database from an OpenAPI 3 or Swagger 2 document.

Point it at a spec. It writes `db.json` (one array per resource, ready for [json-server](https://github.com/typicode/json-server)), one `collections/<name>.json` file, and `manifest.json`. The same spec and the same `seed` rewrite the same bytes. There is no timestamp. After generation your app does not import this package: keep the generator as a dev dependency, commit the JSON or regenerate it in CI, and point the mock server at `db.json`.

Version **1.0.1**. Node.js 20 or newer runs the generator. The package is [MIT](./LICENSE) licensed and ESM-only. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

The generator reads a local spec file or fetches an `http`/`https` URL you set. It writes only inside `outDir`. It does not run on install. Importing the package does not touch the network or the output directory.

## Install

```bash
npm install --save-dev swagger-seed-codegen
```

```json
{
  "scripts": {
    "seed": "swagger-seed-codegen",
    "seed:serve": "swagger-seed-codegen --serve"
  }
}
```

```bash
npm run seed
npm run seed:serve
npx json-server src/seeds/db.json
```

## Quick start

Create `swagger-seed-codegen.config.json` in the project root:

```json
{
  "input": "./openapi.json",
  "outDir": "src/seeds",
  "seed": 1,
  "count": 25
}
```

```bash
npx swagger-seed-codegen
```

`src/seeds/db.json`:

```json
{
  "pets": [{ "id": 1, "name": "Calm Birch", "categoryId": 2, "status": "available" }],
  "categories": [{ "id": 1, "name": "Quiet River", "parentId": 2 }]
}
```

The sample values above show the shape. A real run fills every property from the schema. `id` values are stable for a given `seed`.

## Generator configuration

Values are chosen in this order. The first one that is set wins, separately for each field. `seed` `0` and `count` `0` count as set.

1. A CLI flag (`--input`, `--out`, `--seed`, `--count`, `--serve`, `--port`) or the same field passed to `loadGeneratorConfig`.
2. A field in `swagger-seed-codegen.config.json`.
3. The built-in default. `input` has no default. A run without it stops.

`counts` and `routes` have no CLI flag. An overrides object replaces the whole map. It does not merge key by key.

### Where the file is found

The file name is exactly `swagger-seed-codegen.config.json`. The CLI looks in the current directory, then in each parent, and stops at the filesystem root. The nearest file wins.

`--config <path>` skips that search and reads only the file you named. A relative `--config` path is resolved from the current directory. A missing file stops the run with `Config file not found`.

The file is strict JSON. Comments and trailing commas are rejected with `<file> is not valid JSON`. The top level must be an object. Any key other than `input`, `outDir`, `seed`, `count`, `counts`, `serve`, `port`, and `routes` stops the run with `unknown field`.

Paths inside the file are resolved from the directory that contains the file. `http://` and `https://` values are used as written. Absolute paths are used as written. A relative CLI path is resolved from the current directory, not from the config file.

### `input`

The OpenAPI 3 or Swagger 2 document, as JSON.

|              |                                       |
| ------------ | ------------------------------------- |
| Config key   | `input`                               |
| CLI          | `--input <url-or-file>`               |
| Default      | none. The run stops until this is set |
| Programmatic | `loadGeneratorConfig({ input })`      |

A URL is fetched with `fetch`. Only `http` and `https` are accepted. `file:`, `data:`, and other schemes stop the run. A URL that embeds a username or password stops the run. Redirects are followed only while the next URL is still `http` or `https`, at most five times. The request times out after 30 seconds. A body larger than 20 MB stops the run. A local path is read as UTF-8 text.

OpenAPI 3 needs a non-empty string `openapi`, plus `info.title` and `info.version`. Swagger 2 needs `"swagger": "2.0"` and the same `info` fields. `definitions` are read as schemas. A response `schema` is read as JSON. YAML is not read; convert it first.

### `outDir`

The directory that receives the JSON. It is created when missing. On every successful run its contents are deleted and written again. A `.gitkeep` file in that directory is left in place. Point it at a folder that belongs to the seed data and to nothing else.

The run checks every generated path before it deletes anything. A path that normalizes outside `outDir` stops the run and leaves the previous output untouched. The run also refuses to replace the filesystem root, the home directory, any directory that contains the home directory, the current working directory, and any parent of the working directory. A symlink used as `outDir` is resolved first, and those same rules apply to the real path.

|              |                                   |
| ------------ | --------------------------------- |
| Config key   | `outDir`                          |
| CLI          | `--out <dir>`                     |
| Default      | `generated`                       |
| Programmatic | `loadGeneratorConfig({ outDir })` |

### `seed`

Integer from `0` to `4294967295`. The same spec and the same seed produce the same files. A different seed reshuffles generated strings, enums, and foreign-key picks. Primary keys that are plain integers stay `1..count` (or `minimum + index`) either way.

|              |                                 |
| ------------ | ------------------------------- |
| Config key   | `seed`                          |
| CLI          | `--seed <integer>`              |
| Default      | `1`                             |
| Programmatic | `loadGeneratorConfig({ seed })` |

### `count`

Default number of rows in each collection. Integer from `0` to `10000`. `0` writes an empty array.

A `counts` entry wins over `x-seed-count`, and `x-seed-count` wins over this default. When `counts` names both the collection (`pets`) and the schema (`Pet`) and the numbers differ, the run stops.

|              |                                  |
| ------------ | -------------------------------- |
| Config key   | `count`                          |
| CLI          | `--count <integer>`              |
| Default      | `10`                             |
| Programmatic | `loadGeneratorConfig({ count })` |

### `counts`

Object whose keys are collection names or schema names and whose values are row counts. A key that matches nothing stops the run. There is no CLI flag.

```json
{ "counts": { "Pet": 100, "categories": 5 } }
```

### `serve`

When the CLI runs and this is true, it writes the JSON and then serves it. `false` counts as set. `runGenerate` still only writes; the CLI calls `serveMocks` when this is true. `--check` cannot be combined with it.

|              |                                  |
| ------------ | -------------------------------- |
| Config key   | `serve`                          |
| CLI          | `--serve` (sets true)            |
| Default      | `false`                          |
| Programmatic | `loadGeneratorConfig({ serve })` |

### `port`

TCP port for the mock server. Integer from `0` to `65535`. `0` asks the operating system for a free port and counts as set. Used only when the server starts.

|              |                                 |
| ------------ | ------------------------------- |
| Config key   | `port`                          |
| CLI          | `--port <integer>`              |
| Default      | `3000`                          |
| Programmatic | `loadGeneratorConfig({ port })` |

### `routes`

Object whose keys are URL paths and whose values are JSON files inside `outDir`. A non-empty map is the whole route table: those paths are served, and the automatic `/<collection>` paths are not. An omitted or empty object keeps the automatic map. There is no CLI flag. The paths and files are checked when the server starts. A path outside `outDir` stops the run at config load.

```json
{ "routes": { "/api/pets": "collections/pets.json" } }
```

### CLI flags

| Flag                    | What it sets                                                     |
| ----------------------- | ---------------------------------------------------------------- |
| `--config <file>`       | Which JSON file to read. Skips the parent search.                |
| `--input <url-or-file>` | The spec. Overrides the file.                                    |
| `--out <dir>`           | The output directory. Overrides the file.                        |
| `--seed <integer>`      | The random seed. Overrides the file.                             |
| `--count <integer>`     | The default row count. Overrides the file.                       |
| `--serve`               | After a successful write, serve the mock files and keep running. |
| `--port <integer>`      | Port for the mock server. Overrides the file. Default 3000.      |
| `--check`               | Compare a fresh tree with `outDir` and write nothing. Exit 1.    |
| `-h`, `--help`          | Prints usage and exits 0.                                        |

An unknown flag exits 1 with `Unknown option`. A flag without a value exits 1 with `<flag> needs a value`. A bare path with no flag exits 1.

```bash
npx swagger-seed-codegen --input ./openapi.json --out src/seeds --seed 1 --count 25
npx swagger-seed-codegen --serve --port 4010
npx swagger-seed-codegen --check
```

`--check` builds the JSON in memory and compares that tree with `outDir`. A root `.gitkeep` is ignored. A missing directory, a missing file, a different file, or a leftover file exits 1. Nothing is written.

### From a script

Importing the package does not run the CLI.

```ts
import { loadGeneratorConfig, runGenerate } from 'swagger-seed-codegen'

const config = await loadGeneratorConfig({
  cwd: process.cwd(),
  input: './openapi.json',
  outDir: './src/seeds',
  seed: 1,
  count: 25,
  counts: { Pet: 100 },
})

await runGenerate(config)
await runGenerate(config, { check: true })
```

`check: true` throws when `outDir` does not match, and it does not write. The object passed to `runGenerate` is the resolved result: `input` is an absolute path or a URL, and `outDir` is an absolute path.

## What gets a table

A collection is one array in `db.json`.

**From paths.** The generator looks at `get`, `post`, `put`, `patch`, and `delete`. The first JSON success body (`2xx`, then `default` when no `2xx` exists) that unwraps to an object becomes a candidate. `application/json` wins over another `+json` type. Parameters such as `charset` are stripped first. XML and every other content type are ignored.

Unwrapping:

- An array schema uses its `items` schema. A tuple (`items` as an array) is not a collection.
- `{ "data": Pet[] }` and the same shape under `items`, `results`, `content`, `records`, or `rows` unwrap to `Pet`, when the wrapper itself has no `id`, `_id`, or `uuid`.
- A single-property object whose only property is an array unwraps the same way.

The collection name is the last static path segment, after a trailing `{param}` is removed:

| Path                                               | Name                                                                                         |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/pets`, `/pets/{id}`                              | `pets`                                                                                       |
| `/store/order/{orderId}`                           | `order`, when the schema name matches `order`                                                |
| `/pet/findByStatus` returning `Pet[]`              | `pets` (the schema plural, because `findByStatus` is not `Pet`)                              |
| `/pets/{id}/photos` returning `Photo` or `Photo[]` | `photos`                                                                                     |
| `/pets/{id}/upload` returning `UploadResult`       | skipped. The segment does not match the schema, and the body is not a list of a named schema |

One schema becomes one collection. `/pets` and `/pet/{id}` share `Pet`. The name that matches the plural (`pets`) wins over the singular (`pet`). A request-only schema such as `UpdatePet` is not a collection.

A path item `$ref` stops the run. External schema `$ref`s stop the run. A missing or cyclic local `$ref` stops the run.

`servers` is ignored. The collection name comes from the path and the schema. A server URL of `/api/v3` does not turn `/pets` into `/api/v3/pets`.

**From schemas.** When no path yields a collection, every object schema under `components.schemas` (Swagger `definitions`) becomes a collection. The name is the schema name with a lower-case first letter and a plural ending: `Pet` becomes `pets`, `Category` becomes `categories`. String enums are skipped. `manifest.json` records `"source": "schemas"` in that mode and `"source": "paths"` otherwise.

The plural is mechanical. A name ending in `ch`, `sh`, `s`, `x`, or `z` gains `es`. A consonant plus `y` becomes `ies`. Every other name gains `s`. `Person` becomes `persons` and `Child` becomes `childs`. `people` and `children` are not used.

Collection names are ASCII: a letter or digit, then letters, digits, `.`, `_`, or `-`, up to 128 characters. A collision appends the schema name.

## What a row contains

Every declared property is present. `required` does not drop fields. `readOnly` and `writeOnly` are both stored, because the row is the database record.

Values are chosen in this order:

1. The primary key, assigned up front so other rows can point at it.
2. `const`.
3. `x-seed-values`, an array on the schema. One entry is picked.
4. `null`, about one draw in eight, when the schema is `nullable` or its `type` includes `null`. The collection row itself is never null.
5. `enum`.
6. `discriminator.mapping`, then `oneOf`, then `anyOf`.
7. A foreign key, when the property name is `categoryId`, `category_id`, or (on the row itself) `parentId` / `parent_id`.
8. `format`, then a name hint, then a value of the schema's `type`.
9. `example`, then `default`, for a schema that has no type and no other generator. A `pattern` with a string `example` uses that example so the value can satisfy the pattern. A `pattern` without an example is not enforced.

`allOf` is merged. Keywords on the schema that contains `allOf` win. A keyword that appears only on a branch stays. Local `$ref` targets `#/components/schemas/Name` and `#/definitions/Name`.

`not`, `if`, `then`, `else`, and `prefixItems` are ignored. The draw still uses the rules above. An array still uses `items`, `minItems`, and `maxItems`. `prefixItems` does not insert a leading value.

Each value is drawn from the seed and that field's path, such as `pets[0].name`. Adding or removing a sibling property leaves the other values in place. Reordering properties changes their order inside the row, because that order follows the schema, and leaves the values in place.

Nesting stops nine levels under the row. The row is level 0. Each property and each array item is one level deeper. A `$ref` and `allOf` stay on the current level. An object at level 9 or deeper is `{}`. Levels 1 through 8 keep every declared property.

### Primary key

The key is `x-seed-primary-key` when that property exists, otherwise the first of `id`, `_id`, `uuid`, and `<singular>Id` (`petId` on `pets`).

| Schema            | Rows                                                                        |
| ----------------- | --------------------------------------------------------------------------- |
| integer or number | `minimum + index`, or `1..count` when `minimum` is omitted                  |
| `format: uuid`    | a UUID version 4 derived from the seed                                      |
| string            | `pet-1`, `pet-2`, padded or cut to `minLength` / `maxLength`                |
| `enum`            | the first `count` values, in order. Fewer values than `count` stops the run |
| `const`           | that value, and `count` must be `1`                                         |

`exclusiveMinimum: true` with `minimum` shifts the integer start up by one. An OpenAPI 3.1 numeric `exclusiveMinimum` does the same.

### Foreign keys

`categoryId` and `category_id` point at the `Category` schema or the `categories` collection, when that collection has rows and the types agree. A number key stored in a string property is stringified. The other direction is not linked. `parentId` and `parent_id` on the row itself point at another row of the same collection. A single-row collection points at itself. Nested objects do not treat `parentId` as that link.

A property that `$ref`s a collection schema embeds one whole row from that collection, so the copy matches the table. An array of that schema embeds several rows. A schema that is not itself a collection (`Tag` inside `Pet`) is generated in place. A cycle stops at `{ "<primaryKey>": <value> }` instead of recurring forever.

### Other fields

| Schema                                                                                                                        | Seed                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| string `format` `uuid`, `email`, `date`, `date-time`, `uri` / `url`, `hostname`, `ipv4`, `ipv6`, `byte`, `binary`, `password` | a value of that form                                                                 |
| property `name`, `title`, `email`, `phone`, `city`, `country`, `address`, `status`, `color`, `createdAt`, `birthDate`         | a readable value when the schema does not already fix it                             |
| integer with no bounds                                                                                                        | `0..1000`. `age` is `18..80`. `quantity`, `qty`, and `count` are `1..20`             |
| number with no bounds                                                                                                         | `0..1000` rounded to two places. `price`, `amount`, `cost`, and `total` are `1..200` |
| `minimum` / `maximum` / `multipleOf`                                                                                          | honored. A range that cannot be satisfied stops the run                              |
| boolean                                                                                                                       | `true` or `false`                                                                    |
| array                                                                                                                         | `minItems`..`maxItems`, or 1..3 when those are omitted. Capped at 30 items           |
| object with only `additionalProperties`                                                                                       | one or two keys, `key1` and `key2`                                                   |
| `additionalProperties` beside named fields                                                                                    | no extra keys                                                                        |

`x-seed-count` on the component schema sets that collection's row count. Put it on the schema object, not beside a `$ref`. `x-seed-primary-key` names the identity property.

## Output

```text
src/seeds/
  db.json
  collections/categories.json
  collections/pets.json
  manifest.json
```

`db.json` keys and `manifest.collections` are sorted by collection name. Property order inside a row follows the schema. The files end with a newline and use two-space indentation.

`manifest.json` records the generator name, `seed`, the default `count`, the document title and version, `source` (`paths` or `schemas`), and each collection's name, schema, primary key, and row count.

## What stays stable

The same document, `seed`, `count`, and `counts` rewrite the same bytes. A field keeps its value when a sibling property is added or removed, because the draw uses that field's path. Integer primary keys stay on `1..count` or `minimum + index` when the seed changes.

An unchanged spec keeps the same collection names and the same `db.json`, `collections/<name>.json`, and `manifest.json` layout. An object at nesting level 9 stays `{}`. `servers` stays ignored, so a mock route stays `GET /<collection>`. A schema plural stays mechanical, so `Person` stays `persons`. `not`, `if`, `then`, `else`, and `prefixItems` stay ignored, so adding them to a schema that already generates keeps the same bytes. The config keys and CLI flags in this document keep their meaning. Log lines from `runGenerate` and `serveMocks` are for a person running the command. Their wording is not part of the stable contract. A compatible release may accept a spec that used to stop, or add an optional config key whose omission preserves today's behavior. Changing the bytes, the collection names, a config key, or a CLI flag for input that already generates is a breaking change.

## Serve the mocks

`--serve` writes the JSON, then listens on `127.0.0.1` port `3000` and answers from the files it just wrote. `"serve": true` does the same thing. Omit both and the command writes the files and exits. `--check` cannot be combined with the server: the run stops before it reads the spec, and it writes nothing.

The process stays running. Each `GET` returns one JSON file. The server is one route. The path is looked up in a map, and the map points at a file inside `outDir`. A query string is ignored. The response is the whole file. `/pets/1` is not a row lookup.

With no `routes` entries, the map comes from `manifest.json`. Each collection `name` is served at `GET /<name>` from `collections/<name>.json`. A trailing slash is the same path. When `manifest.json` is missing, every safe `collections/*.json` file is served the same way. The OpenAPI `servers` array is not applied, so `GET /pets` stays `GET /pets` when the document mounts the API at `/api/v3`.

`GET /pets` on `127.0.0.1` port `3000` returns the bytes of `collections/pets.json` with `Content-Type: application/json`. A path that is not in the map returns `404` and `{ "error": "No mock for this route" }`. Any method other than `GET` or `HEAD` returns `405`. `OPTIONS` returns `204`. Responses send `Access-Control-Allow-Origin: *`, so a browser on another origin can read them. The command prints the URL it bound and each path.

`serveMocks` reads files that are already in `outDir`. It does not generate them. A missing file, a path outside `outDir`, or a directory with no collections stops before the port opens.

```ts
import { loadGeneratorConfig, runGenerate, serveMocks } from 'swagger-seed-codegen'

const config = await loadGeneratorConfig({
  cwd: process.cwd(),
  input: './openapi.json',
  outDir: './src/seeds',
})

await runGenerate(config)
const server = await serveMocks(config.outDir, {
  port: 0,
  routes: { '/pets': 'collections/pets.json' },
})

// server.url is the loopback origin and server.port
await server.close()
```

## License

[MIT](./LICENSE)
