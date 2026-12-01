# Language key export

`POST /api/convert-key/export-language-keys` uses the existing convert-key login middleware. It accepts JSON with `format` (`js` or `xlsx`), `rows` (objects containing string `group`, non-empty `key`, and `value`), and optional `fileName`.

The response is a private attachment with a generated safe filename. It does not fetch remote URLs, evaluate uploaded code, persist files, or use Blob storage. The caller is responsible for supplying all loaded language keys. The frontend exports all loaded rows regardless of search or pagination.

A single group uses the existing JS module generator or two-column Excel generator (`Key`, `Propose Content`). For multiple groups, JS contains one dictionary per group; Excel creates separate sheets and retains the exact group name in column C. Duplicate keys in a group are rejected. Keys in different groups remain separate.

The endpoint accepts 1-50000 rows and has a route-specific 4 MB JSON parser mounted before the ordinary parser in `src/index.ts`. It returns HTTP 400 for invalid input and HTTP 500 for generation errors. `Content-Disposition` is exposed for browser downloads. Deployment requires updating this backend as well as the frontend.

The shared JS generator now quotes non-identifier keys, emits a computed property for `__proto__`, and serializes values with JSON string escaping. This also improves existing Excel-to-JS conversions while preserving their `export default` module contract. Excel generation reuses the existing worksheet format.

Validation commands:

```sh
./node_modules/.bin/tsc --noEmit
node --import tsx --test tests/languageKeyExport.test.ts
```

The HTTP tests mount the actual export controller in an isolated Express app without the database or production credentials. They verify real JS/XLSX bytes, complete 1249-row payloads larger than 100 KB, validation failures, and attachment headers. Browser integration used a separate test credential and the same controller; production authentication/deployment was not exercised.
