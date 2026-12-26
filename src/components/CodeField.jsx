// Código recebido por e-mail (de 6 a 10 números, conforme a configuração do Supabase)
export default function CodeField({ value, onChange, label = 'Código do e-mail' }) {
  return (
    <input className="field code" aria-label={label} placeholder={label} inputMode="numeric" autoComplete="one-time-code"
      pattern="[0-9]{6,10}" title="Só os números do código" maxLength={10} required
      value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
  );
}
