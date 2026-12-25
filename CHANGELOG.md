# Changelog

## [0.9.0](https://github.com/fonchaves/spotnote/compare/v0.8.0...v0.9.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* Spotnote is now licensed under MPL-2.0. Versions up to 0.8.0 stay available under MIT.

### Features

* change the license from MIT to MPL-2.0 ([#2](https://github.com/fonchaves/spotnote/issues/2)) ([a4f0c77](https://github.com/fonchaves/spotnote/commit/a4f0c77fc9ffbe9719328b27f3f758def9e1edf7))

## [0.8.0](https://github.com/fonchaves/spotnote/compare/v0.7.0...v0.8.0) (2026-12-23)


### Features

* sign webhook calls with an optional Standard Webhooks secret ([2c3b874](https://github.com/fonchaves/spotnote/commit/2c3b8742bc0e555538ab85901334032d4777d29c))

## [0.7.0](https://github.com/fonchaves/spotnote/compare/v0.6.0...v0.7.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* remove the SUPPORTED_SCHEMA_VERSIONS export (use SPOTNOTE_SCHEMA_VERSION and the SpotnoteSchemaVersion type)
* return HTTP 400 UNSUPPORTED_SCHEMA_VERSION instead of VALIDATION_ERROR for a missing or unsupported schemaVersion, and have the widget ask the user to reload the page
* stop accepting schemaVersion 1 in the server and in the widget's saved failed batches

### Features

* remove the SUPPORTED_SCHEMA_VERSIONS export (use SPOTNOTE_SCHEMA_VERSION and the SpotnoteSchemaVersion type) ([92d2b90](https://github.com/fonchaves/spotnote/commit/92d2b90215e446c729d67fe5472104a4f26d6dbb))
* return HTTP 400 UNSUPPORTED_SCHEMA_VERSION instead of VALIDATION_ERROR for a missing or unsupported schemaVersion, and have the widget ask the user to reload the page ([92d2b90](https://github.com/fonchaves/spotnote/commit/92d2b90215e446c729d67fe5472104a4f26d6dbb))
* stop accepting schemaVersion 1 in the server and in the widget's saved failed batches ([92d2b90](https://github.com/fonchaves/spotnote/commit/92d2b90215e446c729d67fe5472104a4f26d6dbb))

## [0.6.0](https://github.com/fonchaves/spotnote/compare/v0.5.0...v0.6.0) (2026-12-04)


### Features

* bump payload schema to v2 and capture nearest stable anchor ([c62ac29](https://github.com/fonchaves/spotnote/commit/c62ac29a91b5a2c3ef1aa125e80bc3d8d98187cc))
* capture generic browser environment, UI state, and optional host getContext ([d3ee669](https://github.com/fonchaves/spotnote/commit/d3ee6696fd89110606f21e9bca4c5e2959eddef0))


### Bug Fixes

* redact split inline PII before separators and cap URLs at component boundaries ([fd13b4c](https://github.com/fonchaves/spotnote/commit/fd13b4ce7d7990cc788adae4cdf6a4c647c9cfbd))
* **server:** reapply schema length and byte limits after PII redaction ([1c0bcf3](https://github.com/fonchaves/spotnote/commit/1c0bcf331afd36f615a98797b28629be87f69e63))
* **widget:** check raw pre-separator text across block and br boundaries for PII ([d077252](https://github.com/fonchaves/spotnote/commit/d077252861d166fa031c6cbb1f89993a44bc454d))
* **widget:** only emit unique anchor selectors ([485839c](https://github.com/fonchaves/spotnote/commit/485839ce5e399e7d31ec62334635b15880fc92bd))
* **widget:** preserve spaces between text nodes in captured elementText ([07333ff](https://github.com/fonchaves/spotnote/commit/07333ff0080843126009d67e67336761ddb29e84))

## [0.5.0](https://github.com/fonchaves/spotnote/compare/v0.4.0...v0.5.0) (2026-12-04)


### Features

* **widget:** add theming, offset tokens, es locale, and property upgrade ([2eea862](https://github.com/fonchaves/spotnote/commit/2eea8627a6d8a271eef25610f810bd38e3927616))


### Bug Fixes

* **widget:** defer attributeChangedCallback during property upgrade ([e55dfd0](https://github.com/fonchaves/spotnote/commit/e55dfd0c3cd062b6009856cce82a9fbff50047d1))
* **widget:** guard initial attributeChangedCallback before connectedCallback ([b368421](https://github.com/fonchaves/spotnote/commit/b368421b0ec98d336942c5476d873573533a606b))
* **widget:** read and apply nonce via IDL property for CSP hiding ([67a7f71](https://github.com/fonchaves/spotnote/commit/67a7f71ef8c5109cb205eeb0bbd3477c1133569a))
* **widget:** use adoptedStyleSheets with nonce fallback for strict CSP ([b2b9602](https://github.com/fonchaves/spotnote/commit/b2b96029a936f713213e92ab1d11b0d43e923780))

## [0.4.0](https://github.com/fonchaves/spotnote/compare/v0.3.0...v0.4.0) (2026-12-04)


### Features

* **server:** add optional removeUser helper for user data erasure ([d981592](https://github.com/fonchaves/spotnote/commit/d9815922e2b72aeb11643843edfbbe671fb86f59))


### Bug Fixes

* **admin:** prevent users table from overflowing card on narrow viewports ([5c91fd6](https://github.com/fonchaves/spotnote/commit/5c91fd663d38828f9d65069c9dc80ac10d79141e))
* **admin:** send same-origin Referrer-Policy on admin responses ([318478b](https://github.com/fonchaves/spotnote/commit/318478b18d20bd82e3ca5aeec0e895f233f52bea))

## [0.3.0](https://github.com/fonchaves/spotnote/compare/spotnote-widget-v0.2.1...v0.3.0) (2026-12-03)


### ⚠ BREAKING CHANGES

* Replaces the separate @fonchaves/spotnote-widget and @fonchaves/spotnote-server GitHub Packages modules with the single public @fonchaves/spotnote package and adds required context.tag structure-first metadata to note payloads.

### Features

* implement spotnote v1 widget, server handler, schema, and docs ([811ba70](https://github.com/fonchaves/spotnote/commit/811ba70245da6466563958e29f64b262e2901f34))
* redesign spotnote as one self-contained public package ([b8d851f](https://github.com/fonchaves/spotnote/commit/b8d851ff39018ea080efcfec7bff9a606c0b92fb))


### Bug Fixes

* derive custom mount subpaths, warn on stripped query params, and guard aborted status cleanup ([3c1c13e](https://github.com/fonchaves/spotnote/commit/3c1c13e773b1ccd706c04738eeb7f3ce9a4cc19b))
* document Node.js &gt;=22 requirement in package READMEs ([28522ac](https://github.com/fonchaves/spotnote/commit/28522acc32554f43501366fd4796361ef82ae9ce))
* exclude release-please generated files from biome ([a01e84b](https://github.com/fonchaves/spotnote/commit/a01e84bfcc56e472c0d9816d51f97463c2dc283e))
* **server:** use 1-arg Next route types, add typesVersions, and harden webhook/PII handling ([388bd05](https://github.com/fonchaves/spotnote/commit/388bd058b698688fe4b71d273851585cad745420))
* **widget:** add htmlExcerpt text budget, dd/mm/yyyy masking, and user-scoped retry storage ([05ecc80](https://github.com/fonchaves/spotnote/commit/05ecc80bb01308a2970a8b1b91761926c637f841))
* **widget:** check route before reusing cached anchor and lock note edits while sending ([9f25d55](https://github.com/fonchaves/spotnote/commit/9f25d55f0fe2ec2861d0607169226f05af2e4600))
* **widget:** clear patch state on disconnect even when third-party wrapper is present ([ca888cf](https://github.com/fonchaves/spotnote/commit/ca888cff5a3ac160d93b88f6d4a3baf44167d7a8))
* **widget:** enforce strict attribute allowlist and strip credentials from DOM URLs ([92f5ab9](https://github.com/fonchaves/spotnote/commit/92f5ab99f0d4cfe80dc1fc4230ef84e6eadaaa38))
* **widget:** preserve unsaved edit draft while sendBatch() is in flight ([208a5ab](https://github.com/fonchaves/spotnote/commit/208a5ab20207006f4c216ff5ff094cf4f03aa21c))
* **widget:** redact all attributes on masked nodes and allow custom tag registration ([0d01857](https://github.com/fonchaves/spotnote/commit/0d01857970e6baa496098be8319ce581f8bacaa7))
* **widget:** redact PII in URL paths and &lt;br&gt;-split prose blocks ([e8379a3](https://github.com/fonchaves/spotnote/commit/e8379a356aa4add85321d8ff714321f9fd1d8b01))
* **widget:** refresh pins and panel on SPA route changes ([d4485bd](https://github.com/fonchaves/spotnote/commit/d4485bddb904ef80db43d7d00d98894f2a2ff086))
* **widget:** schedule post-navigation refresh for async SPA route renders ([41a387f](https://github.com/fonchaves/spotnote/commit/41a387ffca9ad7448c750b501f8dc04b80e05d3e))
* **widget:** share reference-counted history patch across instances ([2885654](https://github.com/fonchaves/spotnote/commit/2885654c7d95c322f10b9c30ee0ce8e67d945713))
* **widget:** strip query params and fragments from captured URLs by default ([099f221](https://github.com/fonchaves/spotnote/commit/099f2217bd395373d06b6006320dbca19ab51d8d))


### Continuous Integration

* replace commit-pinned gitleaks ignore with scoped allowlist ([27aa9f8](https://github.com/fonchaves/spotnote/commit/27aa9f80af031491c22251e154dfe6d4b586275c))
