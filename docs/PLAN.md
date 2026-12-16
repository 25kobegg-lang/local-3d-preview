# Fiberbench 0.3

Offline asset viewer. Opening the app does not load a model. The demo is programmatic and optional.
User-selected bytes and optional local sidecars go through in-memory parsers, then the common pose,
batch and WebGPU pipelines. The loopback server provides only allow-listed static UI and code files.
No model, texture, screenshot, production profile or project-specific metadata belongs in this tree.
See README for import support, resource limits, privacy boundaries and reproducible checks.
Standard KTX2 base-color transcodes run from pinned local WASM bytes; unsupported images degrade visibly to material color, without hiding an otherwise valid standard mesh. The independent structure checker outputs aggregate counts rather than asset content.
