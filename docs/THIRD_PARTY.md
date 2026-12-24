# Third-party notices

src/parsers.mjs bundles a modified subset of Three.js: OBJ/FBX/STL in-memory parsers, math and data structures. The FBX parser has bounded arrays and uses local image descriptors instead of loaders. No network loader is exposed. The included Three.js sources incorporate fflate and Earcut. Versions below identify the packages used to obtain notices.

## three 0.187.0

~~~
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
~~~

## fflate 0.8.3

~~~
MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
~~~

## earcut 3.0.2

~~~
ISC License

Copyright (c) 2024, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
~~~

## Basis Universal

src/basis-module.mjs is a modified Emscripten glue module, from the Basis transcoder distributed with Three.js 0.187.0. Filesystem, URL, and streaming loaders were removed, and an ESM export was added. The src/basis-bytes*.mjs modules together contain the original pinned WASM bytes in base64. See BASIS-LICENSE.txt and BASIS-NOTICE.txt. Exact input hashes and reproduction steps are in scripts/build-basis.mjs.

## Blender companion

The companion encoder is distinct from the viewer decoder. The pinned upstream files, hashes and notices are in [the add-on vendor directory](../blender/strandlight_baker/vendor/SOURCES.txt).

## tex-decoder 2.0.0

Offline KTX1 software fallback (ASTC, ETC and BCn) under MIT. Pinned npm package tex-decoder@2.0.0, upstream https://github.com/hearhellacopters/tex-decoder, original source references preserved. Three independent ESM source files retained without external imports. License in TEX-DECODER-LICENSE.txt. Integrity sha512-CQg7hbRO7Ur1KMEVJEe9hdfg0WR//ONJK/939IZ3cjo9kj3Upt1K1mA95UoIDP46JqH89EkDrv0qjqQFi0s+5w==.
