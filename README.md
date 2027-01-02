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

- **APK pronto:** `Desktop\EmmanFlix.apk` (cópias em `android\EmmanFlix.apk`, `EmmanFlix.apk` e `public\app\EmmanFlix.apk`) — versão **`1.5.2` (versionCode 11)** com **motor de torrent nativo (método 2)**, **download offline** e **avisos de prioridade máxima no celular**. A **1.5.2** acrescenta o **serviço de avisos** (`NotifyService` + `BootReceiver`): um serviço em primeiro plano consulta `GET /api/notify` a cada 30 s (e na hora ao abrir o app) e mostra os avisos enviados pelo servidor com som, vibração, heads-up e `fullScreenIntent`, sem FCM; o servidor lê os avisos de `announcements.json` (e aceita envio administrativo via `POST /api/notify/send` com `NOTIFY_ADMIN_TOKEN`). A **1.5.1** trouxe as **novidades da atualização** (diálogo único por versão com notas embutidas no APK, funciona até sem internet). A **1.5.0** trouxe: **downloads em segundo plano** (serviço em primeiro plano com notificação de progresso — continuam com o app minimizado/tela bloqueada), **player nativo ExoPlayer 2.17.1** para streaming e arquivos baixados (MKV/HEVC, legendas embutidas, troca de áudio e velocidade de 0,5× a 2×), **PiP** e **áudio em segundo plano**, **atualização dentro do app** (consulta `GET /api/app/version`, baixa o APK com progresso e confere o SHA-256 antes de instalar) e **“Preparar viagem”** (botão **Baixar temporada** nas séries: escolhe a melhor fonte de cada episódio, estima o tamanho frente ao espaço livre, ajusta a fila — 1 a 4 downloads simultâneos, só Wi-Fi, só carregando — e adiciona tudo de uma vez). A **1.4.0** trouxe o botão **Baixar** no seletor de fontes e a aba nativa **Baixados** (barra inferior **EmmanFlix | Baixados**, disponível até sem internet) com progresso, pausar/retomar, excluir e **Assistir**; os arquivos ficam em `getFilesDir()/offline/` (pasta interna privada do app, apagada só com **Excluir** ou limpeza de dados). A 1.3.x trouxe diagnóstico de falhas (inclusive fechamento sem aviso, com `ApplicationExitInfo`) e a correção do aborto nativo no Android 15 (backend de disco POSIX em vez de mmap, issue #317 do libtorrent4j). Em navegador/PC/TV nada muda: continua usando o WebTorrent do servidor e os botões de baixar/atualizar/player nativo não aparecem. Detalhes em [`android/README.md`](android/README.md).
- **Compartilhar com amigos:** mande o APK; ele já vem apontando para **https://emmanflix.squareweb.app** (EmmanFlix hospedado na Square Cloud, funciona com o seu PC desligado). Amigos sem Android podem usar a mesma URL no navegador (nesse caso o vídeo ainda passa pela Square Cloud).
- **Atualizar a URL no APK** (se um dia mudar de servidor): `powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1 -ServerUrl "https://..."` — o mesmo script também atualiza `tools\atualizar-url.ps1` para a URL do túnel local.
- **Recompilar:** `cd android; powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 -ServerUrl https://...` (usa o JDK 17 e o Android SDK portáteis em `android\.toolchain`, sem Gradle/Android Studio).
- Detalhes, estrutura e solução de problemas: [`android/README.md`](android/README.md).

## Aplicativo para TV LG webOS

O EmmanFlix também tem app próprio para TVs LG (webOS 3.0 ou mais nova), feito para o controle remoto (D-pad + OK + Voltar, com suporte opcional ao ponteiro do Magic Remote):

- **IPK pronto:** `Desktop\EmmanFlix-TV.ipk` (cópia em `EmmanFlix-TV.ipk` e `com.emmanflix.tv_1.0.3_all.ipk` na raiz do projeto) — pacote `com.emmanflix.tv` versão `1.0.3`, ~670 KB, arquitetura `all`. Já vem apontando para **https://emmanflix.squareweb.app**; o servidor pode ser trocado em **Ajustes → Trocar servidor** (ex.: `http://192.168.1.108:3000` na rede local ou um túnel próprio). A 1.0.3 melhora a navegação pelo controle: setas andam dentro da fileira/grade mantendo a coluna e sem pular linha, ▲ chega à aba ativa do cabeçalho, Canal ▲/▼ rola uma tela, o foco/rolagem/filtros/busca voltam ao lugar de onde saiu, o teclado abre nas letras e o seletor de fontes navega por fontes → chips → filtro; o player ganhou menu de reprodução no ▲/▼ (pausar, ±10 s, legendas, episódios, trocar fonte, sair), OSD de seek e Back fechando só o menu. Mantém o MKV direto com Range, fallback automático para HLS MPEG-TS (remux/transcode) e validação do fim real do stream.
- **Telas:** Início (hero + **Continuar assistindo em primeiro** + fileiras), Filmes e Séries (**Continuar assistindo no topo** por tipo + Populares/Lançamentos/Melhores, filtro por gênero/ano, Carregar mais), Pesquisa com teclado virtual, Minha Lista, Detalhes com temporadas/episódios, Ajustes (testar conexão, limpar dados) e player em tela cheia.
- **Player na TV:** toca links diretos e torrents pelo servidor — MP4 e **MKV diretos** com Range no pipeline nativo; formatos não suportados (e falhas do direto) vão para **HLS MPEG-TS** gerado pelo ffmpeg (remux com `-c:v copy` ou transcode H.264), com fallback automático direto→HLS e botões **Tentar via HLS (remux)** / **Forçar transcodificação (H.264)**. O fim do vídeo é validado no servidor (`streamFinished`/EOF): `ended` prematuro não marca episódio/filme como concluído e mostra “Reprodução interrompida”. Tem legendas `.srt/.vtt` via WebVTT em Blob (pt-BR ligada sozinha), pausa/seek de 10 s no direto com OSD, menu de reprodução no ▲/▼ (pausar/continuar, ±10 s, legendas, episódios, trocar fonte, sair), Canal ▲/▼ trocando de episódio nas séries, teclas de mídia Play/Pause e Retroceder/Avançar, Back fechando o menu antes do player, retomada no modo direto, progresso salvo na TV, contagem de 6 s para o próximo episódio e remoção do torrent/sessão HLS no servidor ao fechar.
- **Instalação:** modo desenvolvedor da LG (app **Developer Mode** na TV + `npm.cmd install -g @webos-tools/cli` no PC) e depois `ares-install --device tv "C:\Users\emmanuel\Desktop\EmmanFlix-TV.ipk"` e `ares-launch --device tv com.emmanflix.tv`. Passo a passo, controles, limitações e solução de problemas em [`TV-WEBOS.md`](TV-WEBOS.md).
- **Recompilar o IPK:** `cd C:\Users\emmanuel\cinelivre; node webos\package-tv.mjs` (Node puro, sem dependências; gera, verifica e copia o pacote). O app fica em `webos/app/` (HTML/CSS/JS ES5 + fontes locais, sem CDN), compatível com o Chromium 38 do webOS 3.x. O `server.js` responde CORS em `/api/*` para o app poder rodar na TV.
- **Observação:** a versão 1.0.3 foi instalada e aberta na TV LG pelo modo desenvolvedor (`ares-install -F --device tv` confirmou `version : 1.0.3`); a validação automatizada foi feita no Edge headless 1920×1080 com mock de API e MP4 local (79/79 verificações de navegação, zero exceções). Torrents e ffmpeg rodam no servidor, não na TV; a TV precisa de internet.

## Aplicativo para TV Samsung (Tizen)

O EmmanFlix também tem app próprio para TVs Samsung com **Tizen 2.3 ou mais novo (modelos de 2015 em diante)**, no mesmo espírito do app LG, mas com player **AVPlay** (o player nativo da Samsung):

- **Pacote pronto:** `Desktop\EmmanFlix-TV-unsigned.wgt` (cópias em `EmmanFlix-TV-unsigned.wgt`, `EmmanFlix-TV-1.0.0-unsigned.wgt` e `tizen\build\EmmanFlix-TV-1.0.0-unsigned.wgt`) — pacote `EmmanFlix1`, app `EmmanFlix1.EmmanFlix`, versão `1.0.0`, 24 arquivos, 203.212 bytes (199 KB). **Atenção:** é um `.wgt` **não assinado** (estrutural) — a TV Samsung só instala pacotes assinados com certificado Samsung vinculado ao DUID da TV; a pasta `tizen\build\wgt\` também está pronta para assinar pela interface. Já vem apontando para **https://emmanflix.squareweb.app**; o servidor pode ser trocado em **Ajustes → Trocar servidor**.
- **Telas:** as mesmas do app LG — Início (hero + **Continuar assistindo em primeiro** + fileiras), Filmes e Séries (**Continuar assistindo no topo**, Populares/Lançamentos/Melhores, filtro por gênero/ano, Carregar mais), Pesquisa com teclado virtual, Minha Lista, Detalhes com temporadas/episódios, Ajustes e player em tela cheia.
- **Player na TV:** toca **MP4 e MKV diretos** pelo AVPlay (com Range em `/stream`), cai em **HLS MPEG-TS** no servidor (remux/transcode) para `.avi` e outros formatos ou quando o direto falha, e tem botões **Tentar via HLS (remux)** / **Forçar transcodificação (H.264)**. O fim do vídeo é validado no servidor (`streamFinished`/EOF): `onstreamcompleted` prematuro não marca como concluído e mostra “Reprodução interrompida” no HLS. Legendas `.srt/.vtt` são desenhadas em **overlay HTML** por cima do vídeo (o AVPlay não aceita legenda em memória), com faixa `pt-BR` automática. Controles: OK pausa/continua; ◀▶ e 412/417 buscam 10 s; ▲▼ abrem o menu de reprodução (pausar, ±10 s, legendas, episódios, trocar fonte, sair); Back (10009) fecha o menu antes do player; Canal ▲/▼ (427/428) trocam de episódio; Play/Pause (415/19/10252) e Stop (413) funcionam; retomada no modo direto, progresso salvo na TV, contagem de 6 s para o próximo episódio e remoção do torrent/sessão HLS no servidor ao fechar. Saída pelo controle chama `tizen.application.getCurrentApplication().exit()`.
- **Como funciona por dentro:** `index.html` traz um `<object id="emmanflixAvObject" type="application/avplayer">` como primeiro filho do `<body>`; `js/avplay.js` (`TV.Media.create`) adapta o `webapis.avplay` à interface de `<video>` usada pelo player (e devolve o próprio `<video>` quando não há AVPlay, para navegador/PC). Durante a reprodução a classe `av-player-on` deixa html/body/.player transparentes e `#app` invisível, para o plano de vídeo da TV aparecer atrás da camada web (legendas/OSD/menu por cima). Fora do Tizen o `<object>` é escondido. O app é ES5 estrito + CSS conservador (Tizen 2.3+/2015+) e `config.xml` usa perfil `tv-samsung`, privilégios `internet` e `tv.inputdevice` e `<access origin="*">`.
- **Instalação (Tizen SDK atual, sem Tizen Studio):** o Tizen Studio antigo (IDE Eclipse) está obsoleto e não deve ser instalado nem usado; o desenvolvimento atual usa a **extensão Tizen para VS Code** (ou Visual Studio Tools for Tizen), que instala e compartilha o **Baseline SDK** (Package Manager, Certificate Manager, Device Manager, SDB e CLI `tz`). Passos: TV em **Developer mode** (Apps → Configurações de Apps → `1` `2` `3` `4` `5` → On + IP do PC → reiniciar); no Package Manager, instalar o **Samsung TV SDK** e a **Samsung Certificate Extension**; conectar a TV com `sdb connect <IP da TV>` e pegar o DUID com `sdb shell 0 getduid`; criar o perfil **Samsung** no Certificate Manager incluindo o DUID da TV; assinar com `tz pack -t wgt -s <perfil> -b "EmmanFlix-TV-1.0.0-unsigned.wgt" -o "tizen\build\EmmanFlix-TV-1.0.0.wgt"` e instalar com `tz install -e "<IP da TV>:26101" -p "<arquivo>.wgt"` (ou usar o Device Manager / a extensão Tizen TV do VS Code). Por padrão, `sdb.exe` e `tz.exe` ficam em `%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\` (`tz.exe` em `tizen-core\`). Passo a passo, controles, limitações e solução de problemas em [`TV-SAMSUNG.md`](TV-SAMSUNG.md).
- **Recompilar o pacote:** `cd C:\Users\emmanuel\cinelivre; node tizen\package-tv.mjs` (Node puro, sem dependências; valida `config.xml` e o conteúdo, gera zip determinístico, lê de volta e compara os arquivos, cria `tizen/build/wgt/` e copia o `.wgt` para a raiz e a Área de Trabalho). O app fica em `tizen/app/` (HTML/CSS/JS ES5 + fontes locais, sem CDN).
- **Observação:** o app **não foi testado em TV Samsung física** (sem TV, conta Samsung, certificado ou Tizen SDK/CLI neste PC). Validado localmente: varredura ES5/CSS (`issues=0`, 14 arquivos JS), `node --check` nos 14 JS, integridade do `.wgt` (24 arquivos, SHA-256 `55EA8D1F6B7806702B373C0F5175B709E9CC362C29E030CAD8274575F8BE9302`) e E2E no Edge headless 1920×1080 com mock de `webapis.avplay`/`tizen` e API simulada (**71/71 verificações, zero exceções**, incluindo estados do AVPlay, transparência, legenda overlay, HLS remux/transcode, fallbacks, episódios, saída Tizen e modo sem AVPlay). Torrents e ffmpeg rodam no servidor, não na TV.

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

## Títulos em português, Coleções e Lançamentos

- **Títulos em pt-BR no servidor:** filmes, séries, episódios e itens salvos aparecem com o nome em português no site, no app Android (WebView) e na TV. A tradução é feita no servidor (`titles.js`): dicionário curado com mais de mil títulos oficiais em pt-BR, fallback pelo Google Tradutor (timeout de 4 s por lote para não travar o catálogo) e cache em `data/titles.json`. As rotas `/api/catalog`, `/api/meta`, `/api/search`, `/api/collection` e `/api/localize` devolvem `name` em pt-BR e `nameOriginal` quando o nome original é diferente. A página de detalhes mostra “Título original: …”, os títulos dos episódios são traduzidos em segundo plano e a busca entende o nome em português (ex.: “Um Sonho de Liberdade” encontra *The Shawshank Redemption*). Itens salvos em Minha Lista/Continuar assistindo antes da mudança são renomeados sozinhos ao abrir o site.
- **Coleções (`#/collections`):** 21 coleções temáticas em ordem curada — Universo Marvel (MCU), X-Men e Wolverine, DC Comics, Harry Potter e Animais Fantásticos, Star Wars, O Senhor dos Anéis e O Hobbit, Velozes e Furiosos, Missão: Impossível, Piratas do Caribe, Jurassic Park e Jurassic World, Matrix, Alien e Predador, O Exterminador do Futuro, John Wick, Rocky e Creed, Jason Bourne, Indiana Jones, Pixar, Quentin Tarantino, Christopher Nolan e Studio Ghibli. Cada card traz capa, contagem (filmes/séries) e descrição; a página da coleção (`#/collections/:id`) tem hero com backdrop, botão “Começar pelo 1º” e a grade na ordem recomendada com posição, tipo e ano.
- **Lançamentos (`#/releases`):** página própria com abas de tipo (Todos, Filmes, Séries) e de ano (os 8 anos mais recentes do catálogo Cinemeta, começando pelo ano corrente), combinando os catálogos de filmes e séries. A lista é ordenada pela data de estreia (mais recente primeiro; itens sem data ficam no fim), descartando estreias futuras e itens de outro ano, e cada card mostra tipo e data (dd/mm/aaaa, ou só o ano quando não há data). Os filtros ficam no endereço (`#/releases?type=movie&year=2026`). A fileira “Lançamentos” da home usa a mesma ordenação por data e o “Ver tudo” leva para `#/releases`.
- **Navegação:** o menu do desktop e a barra inferior do celular ganharam **Lançamentos** e **Coleções** (6 itens no celular: Início, Filmes, Séries, Lançamentos, Coleções e Minha Lista; a pesquisa continua no campo do topo).

## Redesign visual Nocturne (site)

- **Identidade “Nocturne”:** o site (`public/`) ganhou um visual premium em preto profundo (`#07060b`), branco, vermelho (`#ff2e4d`) e roxo (`#8b5cf6`), com auroras radiais animadas ao fundo, grão de filme sutil, vidro fosco nos painéis e gradiente assinatura vermelho→roxo em botões, selos e títulos em destaque. Títulos em Barlow Condensed e interface em Manrope (fontes locais).
- **Hero em carrossel:** até 4 destaques em rotação automática a cada 9 s (pausa em hover, foco, player ou seletor), com setas, indicadores com preenchimento de progresso, contador `01/04` e botões “Assistir agora”, “Mais informações” e “Minha lista”.
- **Novas fileiras e cartões:** “Em alta” com numeração editorial gigante estilo Top 10; “Continuar assistindo” em cartões widescreen 16:9 com backdrop, barra de progresso e selo `T## · E##`; fileiras com “Ver tudo”, paginação por dots e setas.
- **Navegação e detalhes:** barra de progresso de rolagem no topo, cabeçalho de vidro que fica sólido ao rolar, busca em pílula com atalho `/` (e `Esc` para sair), ícone/favicon próprio em gradiente e menu em pílula com item ativo em gradiente.
- **Mobile:** barra inferior flutuante com 6 itens, detalhe em “ficha compacta” (pôster ao lado do título/metadados, CTA principal e ações acima da dobra), coleções em uma coluna e placeholder de busca reduzido em telas muito estreitas (≤380 px).
- **Detalhes de acabamento:** fundos que se dissolvem na aurora sem emendas, capas das coleções com altura mínima (não cortam textos longos), skeletons com shimmer, `prefers-reduced-motion` respeitado e assets versionados em `?v=140`.

## O que mudou na versão 1.2 (EmmanFlix)

- **Nova identidade visual:** marca EmmanFlix em tipografia condensada (“Emman” branco + “Flix” vermelho), fundo `#0A0A0D`, superfícies grafite, acento vermelho, títulos em Barlow Condensed e textos em Manrope — ambas servidas localmente (`public/fonts/`), favicon próprio e visual minimalista inspirado em serviços de streaming premium.
- **Home cinematográfica:** navbar fixa que fica sólida ao rolar, hero com backdrop em tela larga, chip do tipo (Filme), ano, nota, duração e gêneros acima do título, sinopse traduzida e botões “Assistir agora” (branco), “Mais informações” e “Minha lista”. Fileiras com barra vermelha de seção, link “Ver tudo”, indicadores de página clicáveis (dots) e pôsteres limpos com título abaixo; hover revela nota, botão de play e favorito. Fileiras: **Continuar assistindo em primeiro** (logo após o hero, para aparecer assim que entra), **Em alta**, **Lançamentos**, **Filmes populares**, **Séries populares**, **Mais bem avaliados** e **Recomendados** (gerados a partir do gênero do título mais recente em Minha Lista/Continuar assistindo).
- **Catálogos de Filmes e Séries:** **Continuar assistindo no topo** (filmes na tela Filmes, séries na tela Séries), grid responsivo com ordenação (Populares, Lançamentos, Mais bem avaliados), filtro por gênero — ou por ano quando ordenado por lançamentos —, paginação “Carregar mais”, skeleton de carregamento, estados vazios com ações e parâmetros refletidos no endereço (`#/movies?sort=release&genre=2025`).
- **Página de detalhes:** backdrop amplo, pôster, sinopse traduzida, ano, nota IMDb, gêneros clicáveis (levam ao catálogo filtrado), duração, **classificação indicativa**, elenco, direção, roteiro, país, prêmios, trailer, Minha Lista, conteúdos semelhantes e, para séries, temporadas/episódios com progresso.
- **Classificação indicativa sem invenção:** novo endpoint `GET /api/certification?imdb=tt...` consulta o Wikidata (propriedade P3216, ClassInd) com cache em memória e em `data/certifications.json` (30 dias para respostas positivas, 6 horas para falhas). Quando não há dado, a interface mostra “Não informada”.
- **Minha Lista:** grid de salvos, seção “Continuar assistindo”, remoção direta, estado vazio personalizado e persistência local no navegador.
- **Player redesenhado (mesmo motor WebTorrent + ffmpeg):** controles próprios com play/pause, barra de progresso arrastável com buffer, tempo, volume com slider persistido (`cl.volume.v1`), mudo, tela cheia, episódio anterior/próximo, auto-ocultação dos controles após 3 s, overlay de status e atalhos de teclado: `Espaço`/`K` (play/pause), `←`/`→` (±10 s), `↑`/`↓` (volume), `M` (mudo), `F` (tela cheia), `Esc` (fechar).
- **Animações e responsividade:** transições de rota, microanimações, skeletons com shimmer, modais premium, toasts, scrollbars personalizadas, navegação inferior fixa no celular e suporte a `prefers-reduced-motion`.
- **Seletor de fontes redesenhado:** mesma lógica de score e filtros, agora com pôster do título, chips de filtro (Todas, Dublado/PT, MP4, 1080p), selos e acessibilidade por teclado.

## O que veio da versão 1.1

- **Reprodução estável do início ao fim:** o vídeo não é baixado para o disco. O servidor mantém apenas uma janela deslizante de até 64 MB em memória (RAM), na ordem em que o player precisa, e descarta o que já foi assistido. Isso acaba com o erro de disco cheio (`ENOSPC`) e com o player travando em “Preparando reprodução…”.
- **Arquivos MKV, AVI, TS, MOV etc.:** no site e no Android WebView são remuxados/transcodificados ao vivo pelo ffmpeg embutido (`ffmpeg-static`) em MP4 fragmentado; no app da TV webOS o MKV (e MP4/MOV/WebM) é servido direto com Range para o player nativo, e os demais formatos — ou falhas do direto — usam **HLS com segmentos MPEG-TS** (`/api/torrent/:hash/hls/:idx/index.m3u8`, remux/transcode com janela deslizante e limpeza automática).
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
| `translate` | `true` | Traduz sinopses/descrições e títulos sem dicionário (via Google Tradutor) para pt-BR |
| `translateTarget` | `pt-BR` | Idioma de destino da tradução |

Se o `config.json` tiver o Torrentio antigo (`https://torrentio.strem.fun/manifest.json`), o servidor migra automaticamente para a URL com idioma e ordenação por seeds. Para voltar aos padrões, apague o arquivo e reinicie.

## Rotas da API

- `GET /api/health` — status e versão do servidor.
- `GET /api/app/version` — manifesto da atualização do app Android (`version`, `versionCode`, `path`, `sha256`, `size`, `publishedAt`, `notes`), lido de `public/app/version.json` com `Cache-Control: no-store` (outros métodos → 405 JSON). O APK publicado fica em `GET /app/EmmanFlix.apk` (MIME `application/vnd.android.package-archive`, `Cache-Control: no-cache`, `GET`/`HEAD`).
- `GET /api/notify?device=<id>&after=<id>&app=<versao>&model=<aparelho>` — avisos para o app Android (`{ ok, serverTime, latest, pending: [{ id, title, body, priority, createdAt, expiresAt }] }`, `Cache-Control: no-store`); devolve os itens de `announcements.json` com `id > after`, ignorando expirados/inativos; `device` aceita 8–64 caracteres `[A-Za-z0-9._-]` e é registrado em memória para as estatísticas. `POST /api/notify/ack` (`{ device, id }`) confirma a exibição.
- `GET /api/notify/stats` e `POST /api/notify/send` (`{ title, body, priority?, ttlMinutes? }`) — administrativos: exigem `NOTIFY_ADMIN_TOKEN` (8+ caracteres) no ambiente e `Authorization: Bearer <token>` (ou `X-Admin-Token`/`?token=`); sem o token configurado → 403 `admin_desativado`. O envio grava em `announcements.json` (até 50 itens); o jeito permanente é editar o arquivo e fazer push (o deploy publica).
- `GET /api/manifests` — addons configurados.
- `GET /api/catalog?type=movie|series&catalog=top|year|imdbRating&genre=...&skip=0` — catálogo Cinemeta com títulos localizados em pt-BR.
- `GET /api/meta?type=movie|series&id=tt...` — detalhes completos (elenco, direção, episódios, trailers) com `name` em pt-BR e `nameOriginal`.
- `GET /api/search?q=...` — busca em filmes e séries; aceita título em português (expande para o original) e devolve os resultados localizados.
- `POST /api/localize` — corpo `{ "texts": [...] }` (até 200 textos); resposta `{ "translations": [...] }` com os títulos em pt-BR (dicionário + tradutor, cache em `data/titles.json`).
- `GET /api/collections` — lista das 21 coleções temáticas (nome, descrição, contagem de filmes/séries e capa localizada).
- `GET /api/collection?id=marvel` — itens da coleção na ordem curada, com metadados completos localizados; `404` para coleção inexistente.
- `GET /api/stream?type=...&id=...&season=...&episode=...` — fontes Torrentio pontuadas.
- `GET /api/certification?imdb=tt...` — classificação indicativa via Wikidata.
- `GET /api/translate?text=...&to=pt-BR` — tradução com cache.
- `GET /stream/:idx`, `GET /subs/:idx.vtt` — vídeo e legendas do torrent ativo.
- `POST /api/torrent` — adiciona um torrent (`infoHash`, `fileIdx`, trackers); `GET /api/torrent/:hash` — estado (pronto, peers, velocidade, arquivos); `GET /api/torrent/:hash/stream/:idx` — vídeo com Range (aceita `?mode=remux` ou `?mode=transcode`); `GET /api/torrent/:hash/subs/:idx.vtt` — legenda convertida; `DELETE /api/torrent/:hash` — remove o torrent.
- Todas as rotas `/api/*` respondem com cabeçalhos CORS (`Access-Control-Allow-Origin: *`) e `OPTIONS` → `204`, necessários para os apps de TV (webOS e Tizen).

## Estrutura

- `server.js` — servidor HTTP, API, addons Stremio, WebTorrent, ffmpeg, classificação indicativa, avisos do app (`/api/notify*`) e limpeza de torrents ociosos.
- `announcements.json` — avisos do app Android (`seq`, `items` com `id`, `title`, `body`, `priority`, `createdAt`, `expiresAt`, `active`); lido por `GET /api/notify` e pelo app 1.5.2.
- `stream-engine.js` — janela deslizante de peças em memória (sem gravação em disco).
- `translate.js` — tradução com cache em disco.
- `titles.js` — dicionário curado de títulos em pt-BR, normalização, índice reverso (busca em português) e localizador com cache em `data/titles.json` e fallback pelo tradutor.
- `collections.js` — definições das 21 coleções temáticas (ordem curada, capa e descrição).
- `public/` — interface EmmanFlix (HTML/CSS/JS sem framework, fonte e ícone locais).
  - `public/js/app.js` — rotas, Home, catálogos, Lançamentos, Coleções, busca e Minha Lista.
  - `public/js/detail.js` — página de detalhes, temporadas/episódios e semelhantes.
  - `public/js/picker.js` — seletor de fontes.
  - `public/js/player.js` — player e controles próprios (com botão “Player nativo” no app).
  - `public/js/travel.js` — planejador “Preparar viagem” (baixar temporada: fontes, estimativa, fila).
  - `public/js/api.js` — cliente da API, armazenamento local, ícones e ponte `window.EmmanNative`.
  - `public/app/` — `EmmanFlix.apk` (APK publicado para download/atualização) e `version.json` (manifesto do auto-update gerado pelo build).
- `data/` — caches (`translations.json`, `titles.json`, `certifications.json`) e logs (`server.out.log`/`server.err.log` quando iniciado em segundo plano).
- `squarecloud.app` — configuração de deploy na Square Cloud (`MAIN=server.js`, `MEMORY=1024`, `SUBDOMAIN=emmanflix`, `AUTORESTART=true`).
- `android/` — app Android: `MainActivity` (WebView + abas), `TorrentEngine` (libtorrent4j), `LocalStreamServer` (HTTP em `127.0.0.1` com Range), `NativeBridge` (`window.EmmanNative`), `OfflineManager`/`OfflineDownloadService` (downloads em segundo plano), `NativePlayerActivity`/`PlaybackService` (player ExoPlayer 2.17.1 com PiP e áudio em segundo plano) , `UpdateManager`/`UpdateService` (atualização no app com SHA-256) e `NotifyService`/`BootReceiver` (avisos de prioridade máxima via `GET /api/notify`, sem FCM); o player web detecta a ponte e passa a usar o torrent do celular automaticamente.
- `webos/` - app da TV LG: `app/` (app webOS autocontido, ES5, sem CDN), `package-tv.mjs` (empacotador `.ipk` em Node puro com verificação) e `tools/make-icons.ps1` (ícones e splash). Documentação em [`TV-WEBOS.md`](TV-WEBOS.md).
- `tizen/` - app da TV Samsung (Tizen 2.3+): `app/` (app Tizen autocontido, ES5, com `config.xml` e `js/avplay.js`), `package-tv.mjs` (empacotador `.wgt` em zip determinístico no Node puro, com validação e verificação) e `tools/make-icons.ps1` (ícone 117×117). Documentação em [`TV-SAMSUNG.md`](TV-SAMSUNG.md).
- `pc/` - app para Windows: `EmmanFlix.cs` (launcher em C# 5: janela própria do Edge/Chrome em modo app, inicia/encerra o `server.js` local se preciso e lê `%APPDATA%\EmmanFlix\config.txt`), `make-icon.ps1` (gera `EmmanFlix.ico`) e `build-pc.ps1` (compila com `csc.exe` e copia `EmmanFlix.exe`).

## Solução de problemas

- **“Não foi possível abrir esta fonte” / peers pararam de enviar dados:** a fonte pode estar sem seeds. Escolha outra (de preferência MP4 e com mais seeds) ou tente novamente.
- **Vídeo só com áudio ou tela preta em MKV:** codec incompatível (HEVC, AV1, Dolby Vision). No app Android 1.5.0 use o **Player nativo** (ExoPlayer) ou “Tentar pelo servidor”; no navegador, use “Forçar transcodificação” ou escolha uma fonte MP4/H.264.
- **App Android: avisos/notificações (1.5.2):** o app só recebe avisos com a **1.5.2** instalada e a permissão de notificações concedida (quem está na 1.5.1 vê a oferta de atualização ao abrir o app). O canal **Avisos importantes** precisa estar ligado; para pop-up com a tela bloqueada, permita **Tela cheia** (Android 14+) e deixe o EmmanFlix **sem restrição de bateria** (o modo Doze pode atrasar as consultas de rede com o aparelho parado). Sem FCM, a entrega depende do serviço em primeiro plano ativo; abrir o app força uma consulta imediata. Para disparar um aviso, edite `announcements.json` e faça push ou use `POST /api/notify/send` com `NOTIFY_ADMIN_TOKEN`; `GET /api/notify/stats` mostra aparelhos e confirmações.
- **App Android: atualização e player nativo (1.5.0/1.5.1/1.5.2):** na primeira abertura após instalar/atualizar aparece o aviso **Novidades do EmmanFlix** (uma vez por versão); depois o app verifica `GET /api/app/version` ao abrir e pelo botão **Atualizar app** na aba **Baixados**; o APK é baixado com progresso e só é instalado se tamanho e SHA-256 baterem com o manifesto (autorize “Instalar apps desconhecidos” para o EmmanFlix quando o Android pedir). Para MKV/HEVC, legendas embutidas e troca de áudio/velocidade, toque em **Player nativo** no player; se o aparelho não tiver decodificador para o codec, use **Tentar pelo servidor** ou uma fonte MP4/H.264.
- **Classificação indicativa “Não informada”:** o título não tem o dado no Wikidata ou a consulta falhou naquele momento; o valor fica em cache e é tentado de novo depois.
- **ffmpeg indisponível:** rode `npm.cmd install` novamente para baixar o `ffmpeg-static` ou instale o ffmpeg no sistema.
- **Porta ocupada (`EADDRINUSE`):** já existe um EmmanFlix rodando. Feche o outro processo (`Get-NetTCPConnection -LocalPort 3000`) ou mude a `port` no `config.json`.

Uso pessoal. O EmmanFlix não hospeda conteúdo: apenas consulta addons públicos do ecossistema Stremio e conecta o seu navegador à rede P2P.
