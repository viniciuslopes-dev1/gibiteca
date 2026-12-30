// Monta a landing depois do app. A cópia pessoal (VITE_APP=copia) não tem landing.
import { build } from 'vite';

if (process.env.VITE_APP !== 'copia') await build({ configFile: new URL('./vite.config.js', import.meta.url).pathname });
