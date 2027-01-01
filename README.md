# EmmanFlix

Streaming pessoal, sem anúncios e sem rastreadores: catálogo de filmes e séries (Cinemeta), fontes via Torrentio e reprodução no navegador com WebTorrent + ffmpeg embutido. Interface cinematográfica com identidade própria, fonte Manrope local e nenhuma dependência de CDN.

## Como rodar

Requisitos: Node.js 18+ (testado com Node 26) e as dependências já instaladas em `node_modules`.

```powershell
cd C:\Users\emmanuel\cinelivre
npm.cmd start        # ou: node server.js
```

Se o PowerShell bloquear o `npm`, use `npm.cmd` ou `node server.js` diretamente.
Depois abra **http://localhost:3000**.

Normalmente **não é preciso rodar manualmente**: o supervisor (`tools\supervisor.mjs`) mantém o servidor e o túnel público ligados sozinhos e sobe no logon do Windows (veja “Sempre ligado” abaixo). Rode `node server.js` na mão só se o supervisor estiver parado.

O servidor já sobe em `0.0.0.0:3000` (configurado em `config.json`), então celular e TV na mesma rede Wi-Fi acessam por `http://<IP do PC>:3000` — no seu caso, `http://192.168.1.108:3000`. Se outro aparelho não conectar, libere a porta 3000 no firewall do Windows para redes privadas (como administrador): `New-NetFirewallRule -DisplayName "EmmanFlix (Node.js)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private`.

## Aplicativo Android

O EmmanFlix também tem app nativo para Android (WebView em tela cheia com o player próprio, fullscreen imersivo, botão Voltar integrado e tela de configuração do servidor):

- **APK pronto:** `Desktop\EmmanFlix.apk` (cópias em `android\EmmanFlix.apk` e `EmmanFlix.apk`) — versão `1.4.0` com **motor de torrent nativo (método 2)**: o celular baixa o vídeo direto dos peers pelo app e reproduz por um servidor local em `127.0.0.1`, sem o vídeo passar pela Square Cloud (a hospedagem só entrega catálogo e API). A **1.4.0** adiciona **download para assistir offline**: no seletor de fontes (no app) cada fonte torrent ganha o botão **Baixar**, e a nova aba nativa **Baixados** (barra inferior **EmmanFlix | Baixados**, disponível até sem internet) lista os downloads com progresso, pausar/retomar, excluir e **Assistir** — o player abre em tela cheia no próprio app, com legendas, retomada de onde parou e reprodução 100% do arquivo salvo no celular (sem rede). O download continua com o app aberto, retoma ao reabrir e só sai do celular com **Excluir**/limpeza de dados; em segundo plano pausa como o streaming. Para viagem, prefira fontes **MP4 (H.264/AAC)** — o player offline usa o decodificador do WebView, sem ffmpeg no aparelho. A 1.3.0 trouxe diagnóstico de falhas, recuperação quando o player de vídeo do WebView trava, botão **Tentar pelo servidor** (remux/transcode na nuvem) e ajustes para aparelhos com pouca RAM. A 1.3.1 completou o diagnóstico: detecta também fechamentos **sem aviso**, mostra o relatório **antes** de carregar a página e o motor, oferece **Sem motor nativo** e cria a WebView sob demanda. A **1.3.2** corrige o fechamento sem aviso no Android 15: o motor deixou de usar mmap no arquivo do torrent (que provocava aborto nativo com o FUSE do MediaProvider, issue #317 do libtorrent4j) e passou a usar disco POSIX (`setPosixDiskIO()`); o relatório de diagnóstico agora mostra **como o Android encerrou a execução anterior** (motivo, memória e trace do sistema via `ApplicationExitInfo`) e o log registra cada etapa do streaming. No streaming, o arquivo baixado fica em pasta privada do app e é apagado ao fechar o player; em segundo plano o torrent pausa; upload limitado a 64 KB/s; só o arquivo escolhido é baixado, com janela de 96 MB à frente no Wi-Fi (48 MB em dados móveis). Em navegador/PC/TV nada muda: continua usando o WebTorrent do servidor e o botão Baixar não aparece. Detalhes em [`android/README.md`](android/README.md).
- **Compartilhar com amigos:** mande o APK; ele já vem apontando para **https://emmanflix.squareweb.app** (EmmanFlix hospedado na Square Cloud, funciona com o seu PC desligado). Amigos sem Android podem usar a mesma URL no navegador (nesse caso o vídeo ainda passa pela Square Cloud).
- **Atualizar a URL no APK** (se um dia mudar de servidor): `powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1 -ServerUrl "https://..."` — o mesmo script também atualiza `tools\atualizar-url.ps1` para a URL do túnel local.
- **Recompilar:** `cd android; powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 -ServerUrl https://...` (usa o JDK 17 e o Android SDK portáteis em `android\.toolchain`, sem Gradle/Android Studio).
- Detalhes, estrutura e solução de problemas: [`android/README.md`](android/README.md).

## Aplicativo para TV LG webOS

O EmmanFlix também tem app próprio para TVs LG (webOS 3.0 ou mais nova), feito para o controle remoto (D-pad + OK + Voltar, com suporte opcional ao ponteiro do Magic Remote):

- **IPK pronto:** `Desktop\EmmanFlix-TV.ipk` (cópia em `EmmanFlix-TV.ipk` e `com.emmanflix.tv_1.0.0_all.ipk` na raiz do projeto) — pacote `com.emmanflix.tv` versão `1.0.0`, ~660 KB, arquitetura `all`. Já vem apontando para **https://emmanflix.squareweb.app**; o servidor pode ser trocado em **Ajustes → Trocar servidor** (ex.: `http://192.168.1.108:3000` na rede local ou um túnel próprio).
- **Telas:** Início (hero + fileiras + Continuar assistindo), Filmes, Séries (Populares/Lançamentos/Melhores, filtro por gênero/ano, Carregar mais), Pesquisa com teclado virtual, Minha Lista, Detalhes com temporadas/episódios, Ajustes (testar conexão, limpar dados) e player em tela cheia.
- **Player na TV:** toca links diretos e torrents pelo servidor (MP4 direto com Range; MKV/outros via remux do ffmpeg; botões Tentar transcodificar / Forçar transcodificação), legendas `.srt/.vtt` do torrent via WebVTT em Blob (pt-BR ligada sozinha), pausa/seek de 10 s, troca de legenda no ▲, próximo episódio no ▼, retomada de onde parou no modo direto, progresso salvo na TV, contagem regressiva de 6 s para o próximo episódio e remoção do torrent do servidor ao fechar.
- **Instalação:** modo desenvolvedor da LG (app **Developer Mode** na TV + `npm.cmd install -g @webos-tools/cli` no PC) e depois `ares-install --device tv "C:\Users\emmanuel\Desktop\EmmanFlix-TV.ipk"` e `ares-launch --device tv com.emmanflix.tv`. Passo a passo, controles, limitações e solução de problemas em [`TV-WEBOS.md`](TV-WEBOS.md).
- **Recompilar o IPK:** `cd C:\Users\emmanuel\cinelivre; node webos\package-tv.mjs` (Node puro, sem dependências; gera, verifica e copia o pacote). O app fica em `webos/app/` (HTML/CSS/JS ES5 + fontes locais, sem CDN), compatível com o Chromium 38 do webOS 3.x. O `server.js` responde CORS em `/api/*` para o app poder rodar na TV.
- **Observação:** o app não foi testado em uma TV física (não havia aparelho webOS disponível); a validação foi feita no Edge headless em 1920×1080 e 1280×720 com servidor e torrent locais. Torrents e ffmpeg rodam no servidor, não na TV; a TV precisa de internet.

## Aplicativo para PC (Windows)

O EmmanFlix também tem um app para Windows que abre em **janela própria** (sem barra de endereço, como um programa), com ícone na barra de tarefas:

- **Executável pronto:** `Desktop\EmmanFlix.exe` (cópia em `EmmanFlix.exe` na raiz do projeto) — `EmmanFlix.exe` 1.0.0, ~125 KB, .NET Framework 4.x (já vem no Windows 10/11).
- **Como funciona:** o app usa o Microsoft Edge (ou Google Chrome, se for o único instalado) em modo aplicativo (`--app`), com um perfil separado em `%LOCALAPPDATA%\EmmanFlix\Browser`. Por padrão aponta para o servidor local **http://127.0.0.1:3000**: se ele já estiver rodando (pelo supervisor), só abre a janela; se estiver parado, inicia `node server.js` sozinho e **encerra esse servidor quando a janela é fechada**. Nada de `server.js` é alterado.
- **Usar o servidor online:** edite `%APPDATA%\EmmanFlix\config.txt` e troque para `url=https://emmanflix.squareweb.app` (ou rode `EmmanFlix.exe --url=https://emmanflix.squareweb.app`). Também aceita `--url=http://192.168.1.108:3000` ou a variável `EMMANFLIX_URL`.
- **Requisitos:** Windows 10/11 com Microsoft Edge (ou Chrome) e, para o modo local, Node.js instalado (`node.exe` no PATH ou em `Program Files\nodejs`). Se o servidor local não responder, o app pergunta se quer abrir a versão online.
- **Logs:** `%LOCALAPPDATA%\EmmanFlix\app.log` (abertura/fechamento da janela e do servidor) e `server.log` (saída do `node server.js` quando iniciado pelo app).
- **Recompilar:** `powershell -NoProfile -ExecutionPolicy Bypass -File pc\build-pc.ps1` (compila `pc\EmmanFlix.cs` com o `csc.exe` do .NET Framework, gera `pc\EmmanFlix.ico` se faltar, e copia o `.exe` para a raiz e para a Área de Trabalho).
- **Observação:** o executável não tem assinatura digital, então o Windows SmartScreen pode pedir “Mais informações → Executar assim mesmo” na primeira vez. O app foi testado neste PC (abertura com servidor local próprio, carregamento da página, fechamento da janela e encerramento do servidor); não foi testado em outros computadores.

## Sempre ligado: Square Cloud (nuvem) + supervisor local

- **Produção (amigos):** **https://emmanflix.squareweb.app** — servidor EmmanFlix rodando na Square Cloud (plano Hobby: 1 GB de RAM, 1 vCPU, 100 Mbps, tráfego e requisições ilimitados, pago com PIX), sem dormir e sem limite mensal de GB. O APK em `Desktop\EmmanFlix.apk` já aponta para lá. O deploy é automático a cada push em `main` (configuração em `squarecloud.app`); passo a passo, limites e renovação do PIX em [`DEPLOY-SQUARECLOUD.md`](DEPLOY-SQUARECLOUD.md).
- **Plano B / uso local (seu PC):** o supervisor continua rodando no PC. `tools\supervisor.mjs` mantém duas coisas rodando e reinicia qualquer uma que caia (com backoff):

- **Servidor EmmanFlix** (`node server.js`), logs em `data\supervisor-server.log`
- **Túnel público** (`tools\cloudflared.exe tunnel --url http://127.0.0.1:3000`), que dá uma URL `https://<aleatória>.trycloudflare.com` gravada em `data\public-url.txt` e registrada em `data\supervisor.log`

Ver o estado atual (URL pública, processos, saúde local e pública):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\status.ps1
```

- **Início automático no logon (sem administrador):** `tools\instalar-autostart.ps1` cria o atalho `EmmanFlixSupervisor.vbs` na pasta Inicializar do usuário. Já instalado e testado.
- **Início no boot, antes do login (requer administrador):** rode `tools\instalar-autostart-admin.ps1` em um PowerShell como administrador; ele cria a tarefa agendada `EmmanFlix` (SYSTEM, ONSTART), libera a porta 3000 no firewall privado e inicia a tarefa.
- **Sono/hibernação:** os timeouts de suspensão, hibernação e desligamento do disco foram zerados no plano de energia (a tela ainda pode desligar em 15 min). O PC precisa ficar ligado e com internet para o túnel funcionar.
- **Nuvem (produção):** a produção fica na **Square Cloud** — **https://emmanflix.squareweb.app** (PIX, tráfego ilimitado, sem dormir; detalhes em [`DEPLOY-SQUARECLOUD.md`](DEPLOY-SQUARECLOUD.md)). O Render Free (`https://emmanflix.onrender.com`, 5 GB/mês e sono após 15 min) virou legado e não é mais usado pelo APK; a documentação antiga continua em [`DEPLOY-RENDER.md`](DEPLOY-RENDER.md).
- **Segurança:** o túnel expõe o EmmanFlix publicamente para quem tiver a URL (aleatória, sem senha). Compartilhe só com amigos; um login/domínio próprio pode ser adicionado depois.

## O que mudou na versão 1.2 (EmmanFlix)

- **Nova identidade visual:** marca EmmanFlix em tipografia condensada (“Emman” branco + “Flix” vermelho), fundo `#0A0A0D`, superfícies grafite, acento vermelho, títulos em Barlow Condensed e textos em Manrope — ambas servidas localmente (`public/fonts/`), favicon próprio e visual minimalista inspirado em serviços de streaming premium.
- **Home cinematográfica:** navbar fixa que fica sólida ao rolar, hero com backdrop em tela larga, chip do tipo (Filme), ano, nota, duração e gêneros acima do título, sinopse traduzida e botões “Assistir agora” (branco), “Mais informações” e “Minha lista”. Fileiras com barra vermelha de seção, link “Ver tudo”, indicadores de página clicáveis (dots) e pôsteres limpos com título abaixo; hover revela nota, botão de play e favorito. Fileiras: **Em alta**, **Lançamentos**, **Filmes populares**, **Séries populares**, **Mais bem avaliados**, **Recomendados** (gerados a partir do gênero do título mais recente em Minha Lista/Continuar assistindo) e **Continuar assistindo**.
- **Catálogos de Filmes e Séries:** grid responsivo com ordenação (Populares, Lançamentos, Mais bem avaliados), filtro por gênero — ou por ano quando ordenado por lançamentos —, paginação “Carregar mais”, skeleton de carregamento, estados vazios com ações e parâmetros refletidos no endereço (`#/movies?sort=release&genre=2025`).
- **Página de detalhes:** backdrop amplo, pôster, sinopse traduzida, ano, nota IMDb, gêneros clicáveis (levam ao catálogo filtrado), duração, **classificação indicativa**, elenco, direção, roteiro, país, prêmios, trailer, Minha Lista, conteúdos semelhantes e, para séries, temporadas/episódios com progresso.
- **Classificação indicativa sem invenção:** novo endpoint `GET /api/certification?imdb=tt...` consulta o Wikidata (propriedade P3216, ClassInd) com cache em memória e em `data/certifications.json` (30 dias para respostas positivas, 6 horas para falhas). Quando não há dado, a interface mostra “Não informada”.
- **Minha Lista:** grid de salvos, seção “Continuar assistindo”, remoção direta, estado vazio personalizado e persistência local no navegador.
- **Player redesenhado (mesmo motor WebTorrent + ffmpeg):** controles próprios com play/pause, barra de progresso arrastável com buffer, tempo, volume com slider persistido (`cl.volume.v1`), mudo, tela cheia, episódio anterior/próximo, auto-ocultação dos controles após 3 s, overlay de status e atalhos de teclado: `Espaço`/`K` (play/pause), `←`/`→` (±10 s), `↑`/`↓` (volume), `M` (mudo), `F` (tela cheia), `Esc` (fechar).
- **Animações e responsividade:** transições de rota, microanimações, skeletons com shimmer, modais premium, toasts, scrollbars personalizadas, navegação inferior fixa no celular e suporte a `prefers-reduced-motion`.
- **Seletor de fontes redesenhado:** mesma lógica de score e filtros, agora com pôster do título, chips de filtro (Todas, Dublado/PT, MP4, 1080p), selos e acessibilidade por teclado.

## O que veio da versão 1.1

- **Reprodução estável do início ao fim:** o vídeo não é baixado para o disco. O servidor mantém apenas uma janela deslizante de até 64 MB em memória (RAM), na ordem em que o player precisa, e descarta o que já foi assistido. Isso acaba com o erro de disco cheio (`ENOSPC`) e com o player travando em “Preparando reprodução…”.
- **Arquivos MKV, AVI, TS, MOV etc.** são remuxados/transcodificados ao vivo pelo ffmpeg embutido (`ffmpeg-static`), direto do buffer em memória.
- **Áudio em português primeiro:** o Torrentio é configurado com `sort=seeders|language=portuguese` (fontes com português no topo, ordenadas por seeds).
- **Sinopses e descrições de episódios traduzidas automaticamente** para pt-BR (Google Tradutor público, com cache em `data/translations.json`; o texto original aparece na hora e é trocado pela tradução em seguida). Para desligar, coloque `"translate": false` no `config.json`.
- **Legendas externas do torrent** (`.srt`/`.vtt`) são convertidas para WebVTT; a legenda em português é ligada automaticamente quando a fonte não é dublada. Outras legendas ficam disponíveis no menu do player.
- **Player mais informativo:** continua consultando o servidor depois de começar (mostra peers, velocidade e buffer), avisa quando os peers param de enviar dados e oferece “Escolher outra fonte”, “Tentar novamente” ou “Forçar transcodificação”.

## Dicas para não pegar fonte em inglês ou lenta

1. No seletor de fontes, use o filtro **Dublado / Português** (ou digite `dublado` na busca).
2. Prefira fontes com o selo **MP4** (tocam direto, sem conversão) e com mais **seeds** (número após 👤).
3. Fontes 4K/HEVC/Remux costumam ser pesadas e podem exigir transcodificação (mais lenta); para começar rápido, escolha 720p/1080p H.264.
4. Se a fonte escolhida não for dublada, ligue a legenda em português no menu do player.

## Configuração (`config.json`)

| Chave | Padrão | Descrição |
| --- | --- | --- |
| `port` | `3000` | Porta HTTP |
| `host` | `127.0.0.1` | `0.0.0.0` para liberar na rede local |
| `addons` | Cinemeta + Torrentio (`sort=seeders\|language=portuguese`) | URLs de `manifest.json` no protocolo Stremio |
| `ffmpegPath` | `""` | Caminho de um ffmpeg próprio (vazio = embutido do `ffmpeg-static` ou do sistema) |
| `torrentIdleMinutes` | `30` | Remove torrents sem uso após N minutos |
| `streamBufferMB` | `32` | Buffer em RAM por vídeo em reprodução (32 MB deixa folga no plano de 1 GB; o padrão do código é 64) |
| `translate` | `true` | Traduz sinopses/descrições para pt-BR |
| `translateTarget` | `pt-BR` | Idioma de destino da tradução |

Se o `config.json` tiver o Torrentio antigo (`https://torrentio.strem.fun/manifest.json`), o servidor migra automaticamente para a URL com idioma e ordenação por seeds. Para voltar aos padrões, apague o arquivo e reinicie.

## Rotas da API

- `GET /api/health` — status e versão do servidor.
- `GET /api/manifests` — addons configurados.
- `GET /api/catalog?type=movie|series&catalog=top|year|imdbRating&genre=...&skip=0` — catálogo Cinemeta.
- `GET /api/meta?type=movie|series&id=tt...` — detalhes completos (elenco, direção, episódios, trailers).
- `GET /api/search?q=...` — busca em filmes e séries.
- `GET /api/stream?type=...&id=...&season=...&episode=...` — fontes Torrentio pontuadas.
- `GET /api/certification?imdb=tt...` — classificação indicativa via Wikidata.
- `GET /api/translate?text=...&to=pt-BR` — tradução com cache.
- `GET /stream/:idx`, `GET /subs/:idx.vtt` — vídeo e legendas do torrent ativo.
- `POST /api/torrent` — adiciona um torrent (`infoHash`, `fileIdx`, trackers); `GET /api/torrent/:hash` — estado (pronto, peers, velocidade, arquivos); `GET /api/torrent/:hash/stream/:idx` — vídeo com Range (aceita `?mode=remux` ou `?mode=transcode`); `GET /api/torrent/:hash/subs/:idx.vtt` — legenda convertida; `DELETE /api/torrent/:hash` — remove o torrent.
- Todas as rotas `/api/*` respondem com cabeçalhos CORS (`Access-Control-Allow-Origin: *`) e `OPTIONS` → `204`, necessários para o app da TV webOS.

## Estrutura

- `server.js` — servidor HTTP, API, addons Stremio, WebTorrent, ffmpeg, classificação indicativa e limpeza de torrents ociosos.
- `stream-engine.js` — janela deslizante de peças em memória (sem gravação em disco).
- `translate.js` — tradução com cache em disco.
- `public/` — interface EmmanFlix (HTML/CSS/JS sem framework, fonte e ícone locais).
  - `public/js/app.js` — rotas, Home, catálogos, busca e Minha Lista.
  - `public/js/detail.js` — página de detalhes, temporadas/episódios e semelhantes.
  - `public/js/picker.js` — seletor de fontes.
  - `public/js/player.js` — player e controles próprios.
  - `public/js/api.js` — cliente da API, armazenamento local e ícones.
- `data/` — caches (`translations.json`, `certifications.json`) e logs (`server.out.log`/`server.err.log` quando iniciado em segundo plano).
- `squarecloud.app` — configuração de deploy na Square Cloud (`MAIN=server.js`, `MEMORY=1024`, `SUBDOMAIN=emmanflix`, `AUTORESTART=true`).
- `android/` — app Android: `MainActivity` (WebView), `TorrentEngine` (libtorrent4j), `LocalStreamServer` (HTTP em `127.0.0.1` com Range) e `NativeBridge` (`window.EmmanNative`); o player web (`public/js/api.js` e `player.js`) detecta a ponte e passa a usar o torrent do celular automaticamente.
- `webos/` - app da TV LG: `app/` (app webOS autocontido, ES5, sem CDN), `package-tv.mjs` (empacotador `.ipk` em Node puro com verificação) e `tools/make-icons.ps1` (ícones e splash). Documentação em [`TV-WEBOS.md`](TV-WEBOS.md).
- `pc/` - app para Windows: `EmmanFlix.cs` (launcher em C# 5: janela própria do Edge/Chrome em modo app, inicia/encerra o `server.js` local se preciso e lê `%APPDATA%\EmmanFlix\config.txt`), `make-icon.ps1` (gera `EmmanFlix.ico`) e `build-pc.ps1` (compila com `csc.exe` e copia `EmmanFlix.exe`).

## Solução de problemas

- **“Não foi possível abrir esta fonte” / peers pararam de enviar dados:** a fonte pode estar sem seeds. Escolha outra (de preferência MP4 e com mais seeds) ou tente novamente.
- **Vídeo só com áudio ou tela preta em MKV:** codec incompatível (HEVC, AV1, Dolby Vision). Use “Forçar transcodificação” ou escolha uma fonte MP4/H.264.
- **Classificação indicativa “Não informada”:** o título não tem o dado no Wikidata ou a consulta falhou naquele momento; o valor fica em cache e é tentado de novo depois.
- **ffmpeg indisponível:** rode `npm.cmd install` novamente para baixar o `ffmpeg-static` ou instale o ffmpeg no sistema.
- **Porta ocupada (`EADDRINUSE`):** já existe um EmmanFlix rodando. Feche o outro processo (`Get-NetTCPConnection -LocalPort 3000`) ou mude a `port` no `config.json`.

Uso pessoal. O EmmanFlix não hospeda conteúdo: apenas consulta addons públicos do ecossistema Stremio e conecta o seu navegador à rede P2P.
