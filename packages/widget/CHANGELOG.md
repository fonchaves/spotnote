# Changelog

## [0.2.1](https://github.com/fonchaves/spotnote/compare/spotnote-widget-v0.2.0...spotnote-widget-v0.2.1) (2026-12-02)


### Bug Fixes

* document Node.js &gt;=22 requirement in package READMEs ([a63ab1d](https://github.com/fonchaves/spotnote/commit/a63ab1d5279029f61e8eab8877ded9852ee0d757))

## [0.2.0](https://github.com/fonchaves/spotnote/compare/spotnote-widget-v0.1.0...spotnote-widget-v0.2.0) (2026-12-02)


### Features

* implement spotnote v1 widget, server handler, schema, and docs ([002ebab](https://github.com/fonchaves/spotnote/commit/002ebab859415cdcc6175b495f50db3c45b294b6))


### Bug Fixes

* **widget:** check route before reusing cached anchor and lock note edits while sending ([d20a8f9](https://github.com/fonchaves/spotnote/commit/d20a8f9dcf2d77a66c8ca321fe0d25a8a53fc741))
* **widget:** enforce strict attribute allowlist and strip credentials from DOM URLs ([891d001](https://github.com/fonchaves/spotnote/commit/891d0016d48438de2e1f3721597cb804f18739a6))
* **widget:** preserve unsaved edit draft while sendBatch() is in flight ([fa56253](https://github.com/fonchaves/spotnote/commit/fa56253aca222165a87e146696b57b88db47ca21))
* **widget:** redact all attributes on masked nodes and allow custom tag registration ([75f3bdc](https://github.com/fonchaves/spotnote/commit/75f3bdca2c6409044a3c3288a29f8b7009fefeb9))
* **widget:** refresh pins and panel on SPA route changes ([9e53dd5](https://github.com/fonchaves/spotnote/commit/9e53dd586154a2101ddb5c913e889583fd894033))
* **widget:** schedule post-navigation refresh for async SPA route renders ([cf54711](https://github.com/fonchaves/spotnote/commit/cf54711a70836aca09beadb913fda3cc052cd0c5))
* **widget:** strip query params and fragments from captured URLs by default ([c8894fd](https://github.com/fonchaves/spotnote/commit/c8894fd20654754bcc1f0e65b13f5875efa66e36))
