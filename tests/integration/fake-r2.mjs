// Um R2 de mentira para os testes: guarda arquivos na memória e confere a assinatura
// SigV4 de cada pedido, inclusive tamanho e tipo quando eles foram assinados.
import http from 'node:http';
import { createHash, createHmac } from 'node:crypto';

const SECRET = 'segredo-de-teste';
const store = new Map();
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const sha = (s) => createHash('sha256').update(s).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function valid(req, url) {
  const q = url.searchParams;
  const auth = req.headers.authorization;
  const cred = (auth ? auth.match(/Credential=([^,]+)/)[1] : q.get('X-Amz-Credential') || '').split('/');
  if (cred.length !== 5) return false;
  const signed = auth ? auth.match(/SignedHeaders=([^,]+)/)[1] : q.get('X-Amz-SignedHeaders');
  const sig = auth ? auth.match(/Signature=(\w+)/)[1] : q.get('X-Amz-Signature');
  const date = auth ? req.headers['x-amz-date'] : q.get('X-Amz-Date');
  if (!auth) {
    const t = Date.parse(date.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));
    if (Date.now() > t + Number(q.get('X-Amz-Expires')) * 1000) return false;
  }
  const query = [...q].filter(([k]) => k !== 'X-Amz-Signature').map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((p) => p.join('=')).join('&');
  const names = signed.split(';');
  const canon = [req.method, url.pathname, query, names.map((h) => `${h}:${req.headers[h] ?? ''}`).join('\n') + '\n', signed,
    req.headers['x-amz-content-sha256'] || 'UNSIGNED-PAYLOAD'].join('\n');
  const key = cred.slice(1).reduce((k, part) => hmac(k, part), 'AWS4' + SECRET);
  return hmac(key, ['AWS4-HMAC-SHA256', date, cred.slice(1).join('/'), sha(canon)].join('\n')).toString('hex') === sig;
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + req.headers.host);
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, PUT' };
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
    const send = (code, body = '', h = {}) => { res.writeHead(code, { ...cors, ...h }); res.end(body); };
    if (req.method === 'OPTIONS') return send(200);
    // porta dos fundos dos testes: ver e plantar arquivos sem assinatura
    const bucket = url.searchParams.get('bucket');
    if (url.pathname === '/_keys') return send(200, JSON.stringify([...store.keys()].filter((k) => !bucket || k.startsWith(bucket + '/')).map((k) => k.slice(k.indexOf('/') + 1))));
    if (url.pathname === '/_plant') { store.set(`${bucket || 'gibiteca'}/${url.searchParams.get('key')}`, Buffer.concat(chunks)); return send(200); }
    if (!valid(req, url)) return send(403, 'SignatureDoesNotMatch');
    const [, inBucket, ...rest] = decodeURIComponent(url.pathname).split('/');
    const key = `${inBucket}/${rest.join('/')}`;
    if (!rest.join('/')) {
      const found = [...store].filter(([k]) => k.startsWith(key + (url.searchParams.get('prefix') || ''))).slice(0, 1000);
      return send(200, `<ListBucketResult>${found.map(([k, v]) => `<Contents><Key>${k.slice(key.length)}</Key><Size>${v.length}</Size></Contents>`).join('')}</ListBucketResult>`);
    }
    if (req.method === 'PUT') { store.set(key, Buffer.concat(chunks)); return send(200); }
    if (req.method === 'DELETE') { store.delete(key); return send(204); }
    if (!store.has(key)) return send(404);
    send(200, store.get(key), { 'Content-Type': url.searchParams.get('response-content-type') || 'application/octet-stream' });
  });
}).listen(59000, '0.0.0.0', () => console.log('r2 de teste na porta 59000'));
