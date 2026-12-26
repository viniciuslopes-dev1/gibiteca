// Faz o papel da função da mensalidade: recusa cancelar quando o e-mail começa com "presa-".
Deno.serve(async (req) => {
  const { action } = await req.json();
  const claims = JSON.parse(atob(req.headers.get('Authorization')!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  const ok = action === 'encerrar_conta' && !claims.email.startsWith('presa-');
  return Response.json({ ok }, { status: ok ? 200 : 502 });
});
