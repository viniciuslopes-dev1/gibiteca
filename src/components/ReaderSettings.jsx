import { IconClose } from './icons.jsx';
import { resetReaderSettings } from '../lib/settings.js';
import { sharpSupported } from '../lib/sharp.js';

function Seg({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <button key={v} type="button" className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}
function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="toggle">
      <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  );
}

export function ReaderSettingsBody({ settings: s, set, direction, onDirection, onShowGuide }) {
  return (
    <>
      <h4>Forma de ler</h4>
      <Seg value={s.mode} onChange={(v) => set({ mode: v })} options={[['paged', 'Página a página'], ['scroll', 'Rolagem vertical']]} />
      {s.mode === 'paged' && (
        <>
          <Toggle label="Tocar nas laterais vira a página" hint="Toque no meio (ou segure o dedo) mostra os menus" checked={s.tapTurn} onChange={(v) => set({ tapTurn: v })} />
          <Toggle label="Arrastar a folha" hint="Deslize para o lado para virar" checked={s.swipeTurn} onChange={(v) => set({ swipeTurn: v })} />
          <Toggle label="Toque duplo para dar zoom" hint="Também dá para usar pinça com dois dedos" checked={s.doubleTapZoom} onChange={(v) => set({ doubleTapZoom: v })} />
          <Toggle label="Tocar no balão amplia" hint="Fora do modo balão: toque num balão para ver ele grande, no formato dele. Toque de novo para fechar." checked={s.tapBubbleZoom} onChange={(v) => set({ tapBubbleZoom: v })} />
          <Toggle label="Inverter as laterais" checked={s.invertTap} onChange={(v) => set({ invertTap: v })} />
          <h4>Animação ao virar</h4>
          <Seg value={s.animation} onChange={(v) => set({ animation: v })} options={[['curl', 'Folha'], ['slide', 'Deslizar'], ['fade', 'Esmaecer'], ['none', 'Nenhuma']]} />
        </>
      )}
      <h4>Sentido de leitura{onDirection ? ' (desta HQ)' : ''}</h4>
      <Seg value={direction} onChange={(v) => (onDirection ? onDirection(v) : set({ direction: v }))} options={[['ltr', 'Ocidental →'], ['rtl', '← Mangá']]} />
      <h4>Ajuste da página</h4>
      <Seg value={s.fit} onChange={(v) => set({ fit: v })} options={[['contain', 'Tela inteira'], ['width', 'Largura'], ['height', 'Altura']]} />
      <h4>Fundo</h4>
      <Seg value={s.background} onChange={(v) => set({ background: v })} options={[['black', 'Preto'], ['gray', 'Cinza'], ['white', 'Branco']]} />
      <h4>Tela</h4>
      <label className="range-row">
        <span>Brilho da página <b>{Math.round(s.brightness * 100)}%</b></span>
        <input type="range" min={0.2} max={1} step={0.05} value={s.brightness} onChange={(e) => set({ brightness: Number(e.target.value) })} />
      </label>
      <label className="range-row">
        <span>Luz quente (noite) <b>{Math.round(s.warm * 100)}%</b></span>
        <input type="range" min={0} max={0.8} step={0.05} value={s.warm} onChange={(e) => set({ warm: Number(e.target.value) })} />
      </label>
      <Toggle label="Mostrar número da página" checked={s.showPageNumber} onChange={(v) => set({ showPageNumber: v })} />
      <Toggle label="Manter a tela ligada" checked={s.keepAwake} onChange={(v) => set({ keepAwake: v })} />

      <h4>Leitura guiada</h4>
      <Toggle label="Ler quadro a quadro" hint="Cada toque leva ao próximo quadro, na ordem de leitura. Lateral de trás volta. Depois do último quadro, vira a página." checked={s.panelMode && !s.bubbleMode} onChange={(v) => set({ panelMode: v, bubbleMode: v ? false : s.bubbleMode })} />
      <Toggle label="Ler balão a balão" hint="Cada toque amplia o próximo balão. Lateral de trás volta. Para abrir os menus, toque no topo da tela ou segure o dedo." checked={s.bubbleMode} onChange={(v) => set({ bubbleMode: v, panelMode: v ? false : s.panelMode })} />
      <Toggle label="Juntar balões da mesma fala" hint="Balões colados ou encadeados (a mesma conversa em 2 ou 3 balões) aparecem juntos, num toque só" checked={s.bubbleTogether} onChange={(v) => set({ bubbleTogether: v })} />
      <Toggle
        label="Balões mais nítidos"
        hint={!sharpSupported() ? 'Precisa do iOS 26 ou mais novo.'
          : s.sharpCrashed && !s.bubbleSharp ? 'Desligou sozinho porque o leitor fechou de repente. Pode ligar de novo para tentar.'
          : 'Uma IA no próprio aparelho melhora o balão ampliado e já prepara os próximos. Gasta mais bateria.'}
        checked={s.bubbleSharp && sharpSupported()}
        onChange={(v) => sharpSupported() && set({ bubbleSharp: v, sharpCrashed: false })}
      />
      <Toggle label="Ver a página inteira antes" hint="O primeiro toque em cada página mostra a arte; depois vêm os balões ou os quadros" checked={s.bubbleShowPageFirst} onChange={(v) => set({ bubbleShowPageFirst: v })} />
      <label className="range-row">
        <span>Tamanho do balão ampliado <b>{s.bubbleZoom.toFixed(1)}×</b></span>
        <input type="range" min={1.3} max={3.5} step={0.1} value={s.bubbleZoom} onChange={(e) => set({ bubbleZoom: Number(e.target.value) })} />
      </label>
      <label className="range-row">
        <span>Escurecer o fundo <b>{Math.round(s.bubbleDim * 100)}%</b></span>
        <input type="range" min={0} max={0.95} step={0.05} value={s.bubbleDim} onChange={(e) => set({ bubbleDim: Number(e.target.value) })} />
      </label>
      {onShowGuide && <button className="btn block" onClick={onShowGuide}>Mostrar as áreas de toque</button>}
      <button className="btn ghost block" onClick={resetReaderSettings}>Restaurar padrão</button>
    </>
  );
}

export default function ReaderSettings({ onClose, ...props }) {
  return (
    <div className="sheet-backdrop light" onClick={onClose}>
      <div className="sheet settings-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>Ajustes de leitura</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><IconClose /></button>
        </div>
        <ReaderSettingsBody {...props} />
      </div>
    </div>
  );
}
