# text-det.onnx

Detector de linhas de texto **PP-OCRv3 (det)** do [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR),
convertido para ONNX pelo projeto [RapidOCR](https://github.com/RapidAI/RapidOCR)
(arquivo `ch_PP-OCRv3_det_infer.onnx`). Licença Apache-2.0.

Usado em `src/lib/textDetector.js` para achar o texto dos balões, rodando no
próprio aparelho com onnxruntime-web (WebAssembly). Nada é enviado para fora.
