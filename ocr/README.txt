型番の読み取り（OCR）で使う部品。iPad のブラウザの中だけで動く（外へは何も送らない）

ort.wasm.min.mjs / ort-wasm-simd-threaded.mjs / ort-wasm-simd-threaded.wasm
  onnxruntime-web 1.31.1（npm の公式パッケージから取り出したもの。2026-12-02 に入手、sha512 の照合済み）
  MIT License  Copyright (c) Microsoft Corporation. All rights reserved.

ch_PP-OCRv5_det_mobile.onnx / ch_PP-OCRv5_rec_mobile.onnx
  PaddleOCR（PP-OCRv5 mobile）の学習済みモデル。ocr-lab の runtime\models と同じもの（SHA-256 一致を確認）
  Apache License 2.0  Copyright (c) PaddlePaddle Authors.

SHA-256
  ch_PP-OCRv5_det_mobile.onnx   4D97C44A20D30A81AAD087D6A396B08F786C4635742AFC391F6621F5C6AE78AE
  ch_PP-OCRv5_rec_mobile.onnx   5825FC7EBF84AE7A412BE049820B4D86D77620F204A041697B0494669B1742C5
  ort-wasm-simd-threaded.mjs    30ED0B5CD1182EDE931FEA448AFB567D4DC705EC957AF09F108A2BE5F770DAC3
  ort-wasm-simd-threaded.wasm   4B884C203B0FA48D057BE3332C65513FF85AA3C5BDDD6946ACC0FAB7ECDA001D
  ort.wasm.min.mjs              C21D9C326D453A4A61398270C804D5979E118540597CB0C07F7B3D64E6098234

MIT License (onnxruntime-web)
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Apache License 2.0 (PaddleOCR models): http://www.apache.org/licenses/LICENSE-2.0
