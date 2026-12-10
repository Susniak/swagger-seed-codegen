# Changelog

All notable changes to this package are documented in this file.

## [0.0.1] - 2026-12-10

### Added

- Generate deterministic JSON seed data for a mock database from OpenAPI 3 or Swagger 2.
- Write `db.json`, one `collections/<name>.json` file per resource, and `manifest.json`.
- Seed rows from component schemas, formats, enums, and foreign-key names, using a fixed `seed`.
- Serve generated collection files from a local HTTP server. `--serve` and `"serve": true` start it after a generate. One route maps each path to a JSON file inside `outDir`. `"routes"` chooses those paths.
