// O mesmo código vira dois apps: "venda" (HQverso) e "copia" (uso pessoal do dono, VITE_APP=copia).
// Os dois ficam no mesmo endereço, então cada um guarda o que é seu com nome próprio no aparelho.
export const APP = import.meta.env?.VITE_APP === 'copia' ? 'copia' : 'venda';
export const IS_COPY = APP === 'copia';
export const NS = IS_COPY ? 'hqcopia' : 'gibiteca'; // "gibiteca" é o nome antigo, mantido para não deslogar ninguém
