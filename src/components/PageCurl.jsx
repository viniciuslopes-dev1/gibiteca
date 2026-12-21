// Folha virando: a página de cima dobra numa linha vertical e o verso
// (espelhado, desbotado como papel visto por trás) passa por cima,
// revelando a página de baixo. p = 0 folha deitada, p = 1 folha virada.
// Em mangá (rtl) tudo é espelhado: a folha vira a partir da borda esquerda.

function Page({ url, className = '' }) {
  return (
    <div className={'mir ' + className}>
      <div className="zoomer">
        {url ? <img src={url} alt="" draggable={false} /> : <div className="spinner" />}
      </div>
    </div>
  );
}

export default function PageCurl({ width: W, fold, under, p, rtl }) {
  const fx = W * (1 - p); // linha da dobra
  const flapW = W - fx;
  const lift = Math.sin(Math.PI * Math.min(1, p * 1.15)); // o quanto a folha está no ar
  const shadowW = Math.min(W * 0.18, 20 + flapW * 0.35);
  return (
    <div className={'curl' + (rtl ? ' rtl' : '')}>
      <Page url={under} />
      {/* sombra que a folha joga na página de baixo */}
      <div className="curl-cast" style={{ left: fx, width: shadowW, opacity: 0.55 * lift }} />
      {/* parte da folha que ainda está deitada */}
      <div className="curl-front" style={{ clipPath: `inset(0 ${flapW}px 0 0)` }}>
        <Page url={fold} />
        <div className="curl-bend" style={{ left: fx - Math.min(60, fx), width: Math.min(60, fx), opacity: lift }} />
      </div>
      {/* verso da folha, dobrado por cima */}
      {p > 0.001 && p < 0.999 && (
        <div className="curl-flap" style={{ left: 2 * fx - W, width: flapW }}>
          <div className="curl-back" style={{ left: W - 2 * fx, width: W, transformOrigin: `${fx}px 50%` }}>
            <Page url={fold} className="paper" />
          </div>
          <div className="curl-flap-shade" />
        </div>
      )}
    </div>
  );
}
