// Versão de cache do jogo: o ÚNICO lugar onde ela é definida.
// A cada deploy, mude só esta linha e rode `npm run version:sync`, que repassa a
// versão para o index.html (CSS, scripts e o import map que versiona cada módulo
// interno), para que o navegador não misture arquivos de deploys diferentes.
export const APP_VERSION = "3.10.0";
