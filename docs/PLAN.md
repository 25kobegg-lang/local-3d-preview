# Fiberbench 0.5.1

Offline asset viewer. Opening the app does not load a model. The demo is programmatic and optional.
User-selected bytes and optional local sidecars go through in-memory parsers, then the common pose,
batch and WebGPU pipelines. The loopback server provides only allow-listed static UI and code files.
No model, texture, screenshot, production profile or project-specific metadata belongs in this tree.
See README for import support, resource limits, privacy boundaries and reproducible checks.
Standard KTX2 base-color transcodes run from pinned local WASM bytes; unsupported images degrade visibly to material color, without hiding an otherwise valid standard mesh. The independent structure checker outputs aggregate counts rather than asset content.

The desktop launchers use Node.js 22+ and a fresh loopback port. The address on the console belongs
to that computer and process only.

The default fixed framing is captured per clip; bounding-box tracking is optional. Manual cameras use Blender coordinates and do not follow clip playback. Resize grips and camera slots are session-only. The viewport plays one selected clip at a time. Standard glTF skinning applies up to three influence
sets per vertex. The optional strand solver pins animated roots and responds to gravity, brush input
and pose-driven inertia on open, unbranched line chains. Time jumps reset the motion history; continuous
clips sustain tip lag. A local replacement PNG uses line UV0 instead of an extra layer.
Neither the preview nor the structure checker infers proprietary geometry or texture addressing.
For textured line previews, export authentic per-point UVs as TEXCOORD_0.
A PNG alone cannot recover a missing coordinate mapping.
The synthetic demo and tests are not evidence of compatibility with any private exporter.
