# balloon-seg.onnx

Segmentador de balões de fala **YOLOv8m-seg "speech bubble"** de
[kitsumed](https://huggingface.co/kitsumed/yolov8m_seg-speech-bubble)
(arquivo `model_dynamic.onnx`), treinado com Ultralytics YOLOv8.
Licença do modelo: **GPL-3.0** (o Ultralytics é AGPL-3.0). Este repositório é
público, com o código-fonte do app aberto, como essas licenças pedem.

Mudança feita aqui: quantização dinâmica para int8 (onnxruntime
`quantize_dynamic`, QUInt8), de 109 MB para 27 MB, com o mesmo resultado nas
123 páginas de teste (sobreposição média de 98% com o original).

Usado em `src/lib/balloonSeg.js`, rodando no próprio aparelho com
onnxruntime-web (WebAssembly). Nada é enviado para fora.
