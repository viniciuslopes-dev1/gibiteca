// Cloudflare R2 pela API do S3. As chaves ficam só nos segredos das Edge Functions.
import { AwsClient, AwsV4Signer } from 'npm:aws4fetch@1.0.20';

const ACCOUNT = Deno.env.get('R2_ACCOUNT_ID');
const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID') || '';
const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY') || '';
const BUCKET = Deno.env.get('R2_BUCKET') || 'gibiteca';
const ENDPOINT = Deno.env.get('R2_ENDPOINT') || `https://${ACCOUNT}.r2.cloudflarestorage.com`; // R2_ENDPOINT: só nos testes
export const configured = !!((ACCOUNT || Deno.env.get('R2_ENDPOINT')) && accessKeyId && secretAccessKey);

const opts = { accessKeyId, secretAccessKey, service: 's3', region: 'auto' };
const client = new AwsClient({ ...opts, retries: 3 });
const objUrl = (key: string) => `${ENDPOINT}/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;

async function presign(method: string, url: URL, expires: number, headers: Record<string, string> = {}) {
  url.searchParams.set('X-Amz-Expires', String(expires));
  // allHeaders: tamanho e tipo entram na assinatura, então o R2 recusa um arquivo diferente do reservado
  const signed = await new AwsV4Signer({ ...opts, method, url: url.toString(), headers, signQuery: true, allHeaders: true }).sign();
  return signed.url.toString();
}

// o prazo vale para começar o envio, que o app faz logo em seguida
const PUT_SECONDS = 300;
export const signPut = (key: string, size: number, type: string) =>
  presign('PUT', new URL(objUrl(key)), PUT_SECONDS, { 'content-length': String(size), 'content-type': type });

export function signGet(key: string) {
  const url = new URL(objUrl(key));
  // nunca abre como página: baixa como arquivo
  url.searchParams.set('response-content-type', 'application/octet-stream');
  url.searchParams.set('response-content-disposition', 'attachment');
  return presign('GET', url, 3600);
}

// Tamanho real do arquivo guardado, ou null se ele não existe
export async function sizeOf(key: string): Promise<number | null> {
  // lista em vez de HEAD: a resposta HEAD pode vir sem Content-Length
  const found = (await list(key)).find((o) => o.key === key);
  return found ? found.size : null;
}

export async function remove(key: string) {
  const res = await client.fetch(objUrl(key), { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${res.status}`);
}

async function list(prefix: string) {
  const url = new URL(`${ENDPOINT}/${BUCKET}`);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('max-keys', '1000');
  url.searchParams.set('prefix', prefix);
  const res = await client.fetch(url.toString());
  if (!res.ok) throw new Error(`R2 LIST ${res.status}`);
  const xml = await res.text();
  // as chaves do app só têm letras, números, "/", "-" e "."
  return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    key: m[1].match(/<Key>([^<]*)<\/Key>/)![1],
    size: Number(m[1].match(/<Size>(\d+)<\/Size>/)![1]),
  }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Apaga tudo o que uma conta guardou. O id é conferido para nunca listar o bucket inteiro.
export async function removeAllOf(userId: string) {
  if (!UUID.test(userId)) throw new Error('id de conta inválido');
  let n = 0;
  for (let round = 0; round < 100; round++) {
    const keys = (await list(`${userId}/`)).map((o) => o.key);
    if (!keys.length) return n;
    for (let i = 0; i < keys.length; i += 20) await Promise.all(keys.slice(i, i + 20).map(remove));
    n += keys.length;
  }
  throw new Error('R2: sobraram arquivos da conta');
}
