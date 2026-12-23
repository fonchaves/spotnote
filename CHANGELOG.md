# Changelog

## [0.8.0](https://github.com/fonchaves/spotnote/compare/v0.7.0...v0.8.0) (2026-12-23)


### Features

* sign webhook calls with an optional Standard Webhooks secret ([#47](https://github.com/fonchaves/spotnote/issues/47)) ([d794e78](https://github.com/fonchaves/spotnote/commit/d794e78b7cc8b947e0ba557649ba4f1f52b5c056))

## [0.7.0](https://github.com/fonchaves/spotnote/compare/v0.6.0...v0.7.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* remove the SUPPORTED_SCHEMA_VERSIONS export (use SPOTNOTE_SCHEMA_VERSION and the SpotnoteSchemaVersion type)
* return HTTP 400 UNSUPPORTED_SCHEMA_VERSION instead of VALIDATION_ERROR for a missing or unsupported schemaVersion, and have the widget ask the user to reload the page
* stop accepting schemaVersion 1 in the server and in the widget's saved failed batches

### Features

* remove the SUPPORTED_SCHEMA_VERSIONS export (use SPOTNOTE_SCHEMA_VERSION and the SpotnoteSchemaVersion type) ([fb2b3d9](https://github.com/fonchaves/spotnote/commit/fb2b3d9f3f9f804c7ea54117b9416a8ee73f3343))
* return HTTP 400 UNSUPPORTED_SCHEMA_VERSION instead of VALIDATION_ERROR for a missing or unsupported schemaVersion, and have the widget ask the user to reload the page ([fb2b3d9](https://github.com/fonchaves/spotnote/commit/fb2b3d9f3f9f804c7ea54117b9416a8ee73f3343))
* stop accepting schemaVersion 1 in the server and in the widget's saved failed batches ([fb2b3d9](https://github.com/fonchaves/spotnote/commit/fb2b3d9f3f9f804c7ea54117b9416a8ee73f3343))

## [0.6.0](https://github.com/fonchaves/spotnote/compare/v0.5.0...v0.6.0) (2026-12-04)


### Features

* bump payload schema to v2 and capture nearest stable anchor ([d53c9c3](https://github.com/fonchaves/spotnote/commit/d53c9c3ac81440a6a12a992d73733d9754ffbc5c))
* capture generic browser environment, UI state, and optional host getContext ([be416a2](https://github.com/fonchaves/spotnote/commit/be416a24b7fb612ada29750d0d341ca2d996683f))


### Bug Fixes

* redact split inline PII before separators and cap URLs at component boundaries ([7367b2a](https://github.com/fonchaves/spotnote/commit/7367b2a35d723bf216efde1cabaf465dd55d70c2))
* **server:** reapply schema length and byte limits after PII redaction ([7c1fc7b](https://github.com/fonchaves/spotnote/commit/7c1fc7b095e927c6c3742abdd072e715e862b84e))
* **widget:** check raw pre-separator text across block and br boundaries for PII ([c1e6896](https://github.com/fonchaves/spotnote/commit/c1e68962452818a08a7b90c15eb4ebb926b1996e))
* **widget:** only emit unique anchor selectors ([273e23f](https://github.com/fonchaves/spotnote/commit/273e23f25f57544f1068c7a1c5a507d80d5901cf))
* **widget:** preserve spaces between text nodes in captured elementText ([2df7b0b](https://github.com/fonchaves/spotnote/commit/2df7b0b043f542f3ad7e11625bdd409787d2b598))

## [0.5.0](https://github.com/fonchaves/spotnote/compare/v0.4.0...v0.5.0) (2026-12-04)


### Features

* **widget:** add theming, offset tokens, es locale, and property upgrade ([7204630](https://github.com/fonchaves/spotnote/commit/720463088525ff5fdc2977f110a632d3cc7a28ac))


### Bug Fixes

* **widget:** defer attributeChangedCallback during property upgrade ([cdf6073](https://github.com/fonchaves/spotnote/commit/cdf60730b5fb9be10501eb76dba7597c23c9d1f2))
* **widget:** guard initial attributeChangedCallback before connectedCallback ([b4583e1](https://github.com/fonchaves/spotnote/commit/b4583e1dcde1c0c0a2db2e733e6d52a7f20909be))
* **widget:** read and apply nonce via IDL property for CSP hiding ([251c4c1](https://github.com/fonchaves/spotnote/commit/251c4c110ca00f2eb50ecaf15f538eb4e9c991c3))
* **widget:** use adoptedStyleSheets with nonce fallback for strict CSP ([7fe2562](https://github.com/fonchaves/spotnote/commit/7fe25629d4eff8ab7e0f3d667fa56a742ff32b74))

## [0.4.0](https://github.com/fonchaves/spotnote/compare/v0.3.0...v0.4.0) (2026-12-04)


### Features

* **server:** add optional removeUser helper for user data erasure ([375b781](https://github.com/fonchaves/spotnote/commit/375b781bbe693489e84144eb93550477d28a82cb))


### Bug Fixes

* **admin:** prevent users table from overflowing card on narrow viewports ([979304d](https://github.com/fonchaves/spotnote/commit/979304d7847600370a593ce4766256f63e9742d0))
* **admin:** send same-origin Referrer-Policy on admin responses ([d8994e5](https://github.com/fonchaves/spotnote/commit/d8994e5058621f051807b785a858f51643f7f74b))

## [0.3.0](https://github.com/fonchaves/spotnote/compare/v0.2.1...v0.3.0) (2026-12-03)


### ⚠ BREAKING CHANGES

* Replaces the separate @fonchaves/spotnote-widget and @fonchaves/spotnote-server GitHub Packages modules with the single public @fonchaves/spotnote package and adds required context.tag structure-first metadata to note payloads.

### Features

* implement spotnote v1 widget, server handler, schema, and docs ([002ebab](https://github.com/fonchaves/spotnote/commit/002ebab859415cdcc6175b495f50db3c45b294b6))
* redesign spotnote as one self-contained public package ([1c20ecb](https://github.com/fonchaves/spotnote/commit/1c20ecb1793acdff117f0b7f9f46f70857c49ca8))


### Bug Fixes

* derive custom mount subpaths, warn on stripped query params, and guard aborted status cleanup ([153dff4](https://github.com/fonchaves/spotnote/commit/153dff4d3228571efca1d1cf0f56e88697391613))
* document Node.js &gt;=22 requirement in package READMEs ([a63ab1d](https://github.com/fonchaves/spotnote/commit/a63ab1d5279029f61e8eab8877ded9852ee0d757))
* exclude release-please generated files from biome ([218e6ee](https://github.com/fonchaves/spotnote/commit/218e6eea9dc80d43e2289d336b8b80365ea64273))
* **server:** use 1-arg Next route types, add typesVersions, and harden webhook/PII handling ([5f018ea](https://github.com/fonchaves/spotnote/commit/5f018ead3f19a584757feec53c6c9cab9d47ed45))
* **widget:** add htmlExcerpt text budget, dd/mm/yyyy masking, and user-scoped retry storage ([1717f82](https://github.com/fonchaves/spotnote/commit/1717f828f4003b5cea795f9c72ad99549e811503))
* **widget:** check route before reusing cached anchor and lock note edits while sending ([d20a8f9](https://github.com/fonchaves/spotnote/commit/d20a8f9dcf2d77a66c8ca321fe0d25a8a53fc741))
* **widget:** clear patch state on disconnect even when third-party wrapper is present ([ee830ad](https://github.com/fonchaves/spotnote/commit/ee830adf1a438b7afa69dca93dfe7e2d8bf87bcc))
* **widget:** enforce strict attribute allowlist and strip credentials from DOM URLs ([891d001](https://github.com/fonchaves/spotnote/commit/891d0016d48438de2e1f3721597cb804f18739a6))
* **widget:** preserve unsaved edit draft while sendBatch() is in flight ([fa56253](https://github.com/fonchaves/spotnote/commit/fa56253aca222165a87e146696b57b88db47ca21))
* **widget:** redact all attributes on masked nodes and allow custom tag registration ([75f3bdc](https://github.com/fonchaves/spotnote/commit/75f3bdca2c6409044a3c3288a29f8b7009fefeb9))
* **widget:** redact PII in URL paths and &lt;br&gt;-split prose blocks ([a034072](https://github.com/fonchaves/spotnote/commit/a0340726701caf22187591eb0ea5899a85095d84))
* **widget:** refresh pins and panel on SPA route changes ([9e53dd5](https://github.com/fonchaves/spotnote/commit/9e53dd586154a2101ddb5c913e889583fd894033))
* **widget:** schedule post-navigation refresh for async SPA route renders ([cf54711](https://github.com/fonchaves/spotnote/commit/cf54711a70836aca09beadb913fda3cc052cd0c5))
* **widget:** share reference-counted history patch across instances ([2ca399f](https://github.com/fonchaves/spotnote/commit/2ca399f57d8d2b635ef50a23807c36715584de77))
* **widget:** strip query params and fragments from captured URLs by default ([c8894fd](https://github.com/fonchaves/spotnote/commit/c8894fd20654754bcc1f0e65b13f5875efa66e36))


### Continuous Integration

* replace commit-pinned gitleaks ignore with scoped allowlist ([2f03ec4](https://github.com/fonchaves/spotnote/commit/2f03ec411a0dc6e058efeabe4c2fcfde25f238f2))
