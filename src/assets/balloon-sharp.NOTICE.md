# balloon-sharp.bin

Pesos da rede de ampliação **realesr-animevideov3** (SRVGGNetCompact, 4x) do projeto
[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), de Xintao Wang, tirados da
exportação ONNX de
[Tomoali/realesr-animevideov3-onnx](https://huggingface.co/Tomoali/realesr-animevideov3-onnx)
(`animevideov3_nchw_256x256_fp32.onnx`) e guardados em 16 bits.

Usado em `src/lib/sharpGpu.js`, no próprio aparelho. Nada é enviado para fora.

Formato: float16 little-endian, as 18 convoluções em sequência. Cada uma traz os
pesos em matrizes 4x4 na ordem `[saída/4][entrada/4][ky*3+kx][entrada%4][saída%4]`
(a primeira tem 3 entradas, completadas com zero até 4), depois os valores de soma
(bias) e as inclinações do PReLU por canal (um na última, que não tem PReLU).

## Licença

BSD 3-Clause License

Copyright (c) 2021, Xintao Wang
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
