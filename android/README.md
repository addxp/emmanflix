# EmmanFlix para Android

Aplicativo nativo (WebView) que abre o EmmanFlix em tela cheia, com a interface e o player próprios do EmmanFlix — nada de navegador com barra de endereço. Funciona de qualquer lugar pela **URL pública** (Square Cloud) ou, na mesma rede Wi-Fi, pelo IP local do PC. Desde a **1.2.0** o app tem **motor de torrent embutido (método 2)**: o celular baixa o vídeo direto dos peers e reproduz localmente, sem o vídeo passar pela hospedagem. Desde a **1.4.0** dá para **baixar o vídeo para assistir offline** (viagens, sem internet) pelo botão **Baixar** na lista de fontes e assistir no próprio app, na aba **Baixados**. A **1.5.0** acrescenta **downloads em segundo plano** (serviço em primeiro plano com notificação), **player nativo ExoPlayer 2.17.1** (MKV/HEVC, legendas embutidas, áudio e velocidade), **PiP** e **áudio em segundo plano**, **atualização dentro do app** com verificação de SHA-256 e o planejador **“Preparar viagem”** para baixar temporadas inteiras com fila e estimativa de espaço.

- **APK pronto:** `EmmanFlix.apk` (também em `C:\Users\emmanuel\Desktop\EmmanFlix.apk`, `C:\Users\emmanuel\cinelivre\EmmanFlix.apk` e `C:\Users\emmanuel\cinelivre\public\app\EmmanFlix.apk`, o publicado para o auto-update; o manifesto fica em `public\app\version.json`)
- **Pacote:** `com.emmanflix.app` · versão `1.5.0` (versionCode 9) · 13.895.976 bytes · SHA-256 `ebef377d6677d9a7fc15492d6e2c3eeddce7f4f2267fadf9212581e84af2077b`
- **Requisitos:** Android 7.0+ (API 24), aparelho com ARM (arm64-v8a ou armeabi-v7a — praticamente todos os celulares; emuladores x86_64 não têm o `.so` incluído)
- **Endereço padrão embutido no app:** atualmente **https://emmanflix.squareweb.app** (Square Cloud). Para trocar, compile com `build-apk.ps1 -ServerUrl https://...`; para voltar ao túnel local do PC, use `tools\atualizar-url.ps1` (lê `data\public-url.txt`).
- **Assinatura:** chave própria em `keystore/emmanflix.keystore` (PKCS12, alias `emmanflix`, senha `emmanflix`) — guarde-a para publicar atualizações

> **Importante:** o método 2 depende da página web atualizada (em `public/js/api.js` e `public/js/player.js`) servida pela Square Cloud. Se o servidor estiver com uma versão antiga dos arquivos, o app continua funcionando pelo motor do servidor (WebTorrent), sem o download no celular.

## Método 2 — torrent no próprio celular

Quando o player escolhe uma fonte torrent, em vez de pedir `/api/torrent` ao servidor:

1. A página detecta `window.EmmanNative` (ponte injetada pelo app, versão `native-torrent-1`) e chama `addTorrent` / `torrentStatus` / `removeTorrent` no motor nativo.
2. O `TorrentEngine` (libtorrent4j 2.1.0-39) inicia o magnet com os mesmos trackers do servidor, recebe os metadados, escolhe o arquivo (índice pedido pelo addon ou o maior vídeo) e marca **todos os outros arquivos como ignorados** — só o vídeo escolhido (e legendas `.srt`/`.vtt`, quando pedidas) é baixado.
3. O download é **sequencial com janela limitada**: as peças vão da posição atual até ~**96 MB à frente no Wi-Fi** (48 MB em dados móveis), no máximo 160 peças. Ao pausar o vídeo, o celular para de baixar ao encher a janela; ao fechar o player, o torrent é removido e a pasta é apagada.
4. O `LocalStreamServer` sobe em `127.0.0.1:<porta aleatória>` e entrega `/torrent/<hash>/stream/<idx>` com `Range` (206), lendo as peças do disco — com barreira `flushCache()` + alerta `CACHE_FLUSHED` para o arquivo já estar gravado — e `/torrent/<hash>/subs/<idx>.vtt` (converte SRT para WebVTT na hora). Desde a 1.3.2 o motor usa o backend de disco **POSIX** (`SessionParams.setPosixDiskIO()`), sem mmap (ver “Novidades da 1.3.2”).
5. O player web usa `http://127.0.0.1:...` como `src` do `<video>` (o WebView tem `MIXED_CONTENT_ALWAYS_ALLOW` e `usesCleartextTraffic`). O vídeo inteiro vai do peer → celular → player, sem subir para a Square Cloud.

### Consumo no celular e o que o app faz para reduzir

- **Dados móveis:** baixa o tamanho do arquivo escolhido (só o vídeo, ~1–2 GB por filme em 1080p) + até ~48 MB de buffer à frente; upload limitado a **64 KB/s** (só enquanto o player está aberto). Em dados móveis o player avisa “Você está usando dados móveis… use Wi-Fi para economizar dados”. No streaming pelo player web, em segundo plano (app minimizado/tela bloqueada) a sessão é **pausada**; no **player nativo (1.5.0)** o áudio continua em segundo plano (serviço `mediaPlayback`). Os **downloads offline (1.5.0)** continuam em segundo plano pelo `OfflineDownloadService` (serviço `dataSync` com notificação), respeitando a fila e as opções **Só no Wi-Fi** / **Só carregando**.
- **Armazenamento:** no streaming os arquivos ficam em `Android/data/com.emmanflix.app/files/torrents/<hash>/` e são **apagados ao fechar o player** (sobras são limpas ao abrir o app); os downloads offline ficam em `filesDir/offline/<id>/` (pasta interna privada, sem permissão extra) e só saem com **Excluir** ou limpeza de dados. O app recusa fontes maiores que o espaço livre (com 48 MB de folga) e avisa na tela. Enquanto assiste, o download para na borda da janela; o arquivo cresce só até onde você assistiu.
- **Bateria / calor:** libtorrent é C++ nativo (bem mais leve que WebTorrent em JS); a decodificação de vídeo é por hardware (WebView ou ExoPlayer, conforme o player); sem transcodificação/ffmpeg no aparelho; o streaming pelo player web pausa em segundo plano (o player nativo mantém o áudio); os downloads offline rodam em segundo plano com fila configurável (1 a 4 simultâneos, padrão 2; limites de sessão: 80 conexões).
- **Memória:** cache de peças lidas limitado a 24 MB, sessão do libtorrent enxuta.

### Limitações

- **Sem ffmpeg no celular:** o arquivo é reproduzido como está, tanto no streaming quanto no player offline — não há transcodificação no aparelho. Com o **player nativo ExoPlayer 2.17.1 (1.5.0)** entram MKV, HEVC (H.265), legendas embutidas e faixas de áudio, com seleção de áudio/legenda e velocidade de 0,5× a 2×; o que o aparelho não decodificar por hardware/software (ex.: Dolby Vision, AV1 sem suporte, alguns perfis de HEVC 10-bit) ainda pode falhar — nesse caso use **Tentar pelo servidor** (ffmpeg da nuvem) ou uma fonte MP4/H.264. No player web/WebView (fallback), MP4/M4V/WebM/MOV/OGV continuam sendo o caminho garantido.
- Se o motor nativo não subir (aparelho sem ABI compatível, falha inesperada), a ponte não é exposta e o player volta sozinho ao WebTorrent do servidor.
- A interface (catálogo, addons, API) continua vindo do servidor configurado; o método 2 só muda o caminho do vídeo do torrent.

### Novidades da 1.3.0 (estabilidade em Xiaomi/MIUI e outros aparelhos)

- **Botão “Tentar pelo servidor”** nas telas de erro do modo nativo: encerra o torrent no celular e reproduz a mesma fonte pelo WebTorrent + ffmpeg da Square Cloud (remux; se precisar, “Forçar transcodificação”). Serve para aparelhos cujo player de vídeo não abre certo codec/contêiner (ex.: MKV com HEVC/AC-3) sem trocar de fonte.
- **WebView à prova de crash (`onRenderProcessGone`):** se o processo de renderização do sistema (o mesmo que decodifica o vídeo) morrer, o app não fecha: a WebView é recriada e aparece a tela “Tentar novamente”.
- **Tela cheia (HTML5) protegida:** a view entregue pelo WebView é solta do pai antes de ser anexada (evita `IllegalStateException` em versões diferentes do WebView) e qualquer falha vira log em vez de crash.
- **Diagnóstico local:** exceções não tratadas em Java são gravadas em `emmanflix-crash.txt` e os eventos (motor, página, console JS, tela cheia, WebView) em `emmanflix-diagnostico.log`, na pasta `Android/data/com.emmanflix.app/files/`. Na abertura seguinte, o app mostra um aviso com o relatório e o botão **Copiar diagnóstico**.
- **Aparelhos com pouca RAM** (`isLowRamDevice` ou memória ≤ 192 MB): cache de peças de 8 MB (em vez de 24 MB), janela de download de 64/32 MB (Wi-Fi/móvel), 50 conexões e 2 torrents ativos.
- **Remoção segura de torrent:** o `remove()` espera os leitores HTTP em andamento (até 1,5 s) antes de soltar o handle nativo, reduzindo o risco de uso concorrente do handle.
- O botão “Tentar pelo servidor” depende da página nova (`public/js/api.js` e `player.js`) já publicada pela Square Cloud — o push em `main` dispara o deploy automático.

### Novidades da 1.3.1 (quando o app fecha sem mostrar o aviso)

O aviso da 1.3.0 só aparecia quando a morte do app era uma **exceção Java** — e, pior, era chamado no fim do `onCreate`: se o app fechasse de novo durante a abertura, o diálogo nunca chegava a aparecer. Quando o processo morre por **falha nativa** (libtorrent4j/WebView/GPU, ex.: SIGSEGV) ou o sistema **encerra o app por falta de memória**, não existe exceção Java e nenhum arquivo era gravado — o app simplesmente sumia. A 1.3.1 cobre esses casos:

- **Marcador de sessão (`emmanflix-sessao.txt`):** criado ao abrir e a cada volta ao primeiro plano; apagado em `onStop`/`onDestroy` normais. Se o processo morrer em primeiro plano (crash nativo, memória, encerramento pelo sistema), o marcador sobra e a abertura seguinte mostra o aviso “O EmmanFlix fechou na última vez” mesmo sem `emmanflix-crash.txt`.
- **Relatório antes de qualquer coisa pesada:** o diálogo é exibido **antes** de criar a WebView, subir o motor nativo e carregar a página; o app só começa depois que o usuário toca em um botão. Assim, mesmo um app que fecha sempre na abertura dá tempo de ler/copiar o relatório.
- **Sinal nativo do logcat:** em falha sem exceção Java, o relatório inclui as linhas do buffer de falhas do Android (`logcat -b crash`, filtradas para o EmmanFlix — ex.: `Fatal signal 11 (SIGSEGV) … in tid (emman-torrent-wo)`), além da linha do aparelho/WebView e dos últimos eventos do `emmanflix-diagnostico.log`.
- **Botão “Sem motor nativo”:** inicia o app nessa execução sem o libtorrent4j e sem a ponte `window.EmmanNative` — o player passa a usar o WebTorrent do servidor. Serve para confirmar se o fechamento tem relação com o motor nativo; na próxima abertura normal o motor volta. Os botões do diálogo são **Sem motor nativo** | **Continuar** | **Copiar diagnóstico**.
- **WebView criada em código (`ensureWebView`):** o layout não infla mais um `<WebView>`; se o Android System WebView estiver ausente/corrompido ou lançar exceção, o app mostra a tela de configuração com um aviso (“Atualize o Android System WebView…”) em vez de fechar. O mesmo vale ao recriar a WebView depois de um crash de renderização.
- **Mais eventos no log:** pedidos HTTP ao servidor local (`[stream] GET … [range]`), `onStop`/`onDestroy`, início da interface e modo compatível.

### Novidades da 1.3.2 (correção do fechamento ao começar a reproduzir)

O relatório da 1.3.1 em um **Xiaomi 23021RAAEG (Android 15, API 35)** mostrou o padrão exato: o app fechava sozinho **cerca de 3–4 segundos depois de o player pedir o vídeo ao motor nativo** (`[stream] GET /torrent/<hash>/stream/0 [bytes=0-]`), sempre com o mesmo torrent MKV de 1,38 GB. A causa é um problema conhecido do libtorrent4j 2.1.0-39 no Android 15: o backend de disco padrão do libtorrent usa **mmap** (arquivo mapeado em memória) e, como a pasta `Android/data/...` fica atrás do **FUSE do MediaProvider**, a gravação/leitura das primeiras peças provoca um **abort nativo** do processo (SIGABRT/SIGBUS) — sem exceção Java e sem chance de o app mostrar erro. É o mesmo caso da issue [#317 do libtorrent4j](https://github.com/aldenml/libtorrent4j/issues/317) (Android 15 + FUSE + mmap), resolvido trocando o backend de disco para POSIX.

- **Backend de disco POSIX (`SessionParams.setPosixDiskIO()`):** o motor nativo deixou de usar mmap e passou a usar `read`/`write` comuns no arquivo do torrent — a correção recomendada para Android e a que resolveu o abort no Android 15. O log de inicialização agora mostra `diskIO=posix`.
- **Diagnóstico do encerramento pelo Android (`ApplicationExitInfo`):** na abertura seguinte a um fechamento sem aviso, o relatório passa a trazer a seção **“como o Android encerrou a execução anterior”** com o motivo registrado pelo sistema (`CRASH_NATIVE`, `CRASH`, `ANR`, `LOW_MEMORY`, `SIGNALED`, `USER_REQUESTED`…), horário, status, importância, memória (PSS/RSS) e o início do trace do sistema (tombstone de falha nativa/ANR), quando disponível. É o que diferencia falha nativa do libtorrent, crash do WebView, falta de memória ou encerramento pelo sistema.
- **Mais rastro no streaming:** o log agora registra `[stream] resposta 206/200 …`, `[stream] 1ª leitura do torrent ok (N bytes; peça P…)`, `[stream] envio encerrado; N bytes entregues` e erros de conexão — dá para saber se o fechamento aconteceu antes ou depois de a primeira peça sair do motor/disco.
- **Aviso mais específico:** quando o último evento foi um pedido de vídeo ao motor nativo, o texto do aviso diz isso (“o último evento foi o player pedindo o vídeo ao motor nativo”) e o relatório exibido no diálogo passou a mostrar até 7.000 caracteres (o botão **Copiar diagnóstico** continua copiando o texto completo).

### Novidades da 1.4.0 (baixar para assistir offline — aba “Baixados”)

> Nota: os pontos abaixo descrevem a 1.4.0; na 1.5.0 os downloads passaram a rodar em segundo plano (serviço em primeiro plano) e o player offline passou a ter o player nativo ExoPlayer (além do player em WebView) — veja “Novidades da 1.5.0”.

Pedido: um botão de baixar para assistir em viagem, com reprodução no próprio app e uma aba separada. Como funciona:

- **Botão “Baixar” na lista de fontes:** só aparece no app Android 1.4.0+ (o front checa `EmmanNative.offlineVersion() === "offline-1"`); em navegador, PC e TV nada muda. Cada fonte torrent ganha um botão ao lado com estado: **Baixar** → **Baixando** → **Baixado** (verde) ou **Pausado** / **Tentar** (falha). Fontes que não são torrent (link direto) não têm o botão. O seletor avisa que o download foi iniciado e manda acompanhar na aba **Baixados**.
- **Aba nativa “Baixados”:** barra de abas embaixo da tela (**EmmanFlix** | **Baixados**), sempre disponível inclusive offline e na tela de configuração do servidor. A aba lista os downloads com pôster (baixado em segundo plano), título, episódio/qualidade, tamanho, progresso, velocidade e peers, e botões **Assistir/Continuar** (quando pronto), **Pausar/Retomar/Tentar novamente** e **Excluir** (com confirmação). Funciona sem internet e sem o motor nativo: no modo sem motor os já baixados continuam aparecendo e tocando.
- **Download persistente:** cada item vira uma entrada em `filesDir/offline/index.json` e uma pasta `filesDir/offline/<id>/` (armazenamento interno privado do app, apagado só ao desinstalar/limpar dados ou tocar em Excluir) com `files/` (torrent), `poster.jpg` e legendas `sub_<n>.srt|vtt`. O id é o começo do infoHash + índice do arquivo (`<hash[0..12]>-<fileIdx>`; `-1` quando o addon não manda índice e o motor escolhe o maior vídeo). Ao contrário do streaming, fechar o player ou recarregar a página **não** apaga o download.
- **Motor (`TorrentEngine`, modo offline):** o magnético entra com `DEFAULT_DONT_DOWNLOAD`; quando os metadados chegam, todas as peças do vídeo escolhido e das legendas `.srt`/`.vtt` (até 6, priorizando pt-BR/pt/en) viram `DEFAULT` e o resto `IGNORE` — sem janela de streaming. O `tick` (400 ms) calcula progresso/velocidade/peers por `havePiece`; quando todas as peças obrigatórias chegaram, chama `flushCache()` + espera o alerta `CACHE_FLUSHED`, copia as legendas para a pasta da entrada, tira o torrent da sessão (`m.remove(h)`) e avisa o `OfflineManager`, que grava `status: completed`. Os arquivos ficam no disco; downloads interrompidos (app fechado, pausa etc.) são retomados por `OfflineManager.loadAndResume()` na abertura seguinte (o libtorrent confere as peças já presentes). Em segundo plano o app pausa a sessão (como no streaming) e retoma ao voltar — o download continua com o app aberto.
- **Conflitos:** o libtorrent só mantém um torrent por infoHash na sessão. Se o título estiver sendo baixado, tentar assistir a mesma fonte mostra um aviso amigável (“Este título está sendo baixado no celular…”); se estiver tocando no player, baixar a mesma fonte pede para fechar o player antes; e outro episódio do mesmo torrent baixando ao mesmo tempo avisa para aguardar/excluir.
- **Player offline no próprio app (`assets/offline-player.html`):** ao tocar em **Assistir**, o app abre uma WebView em tela cheia (paisagem, imersiva) carregando `http://127.0.0.1:<porta>/offline/player.html?id=<id>`. A página lê os dados por `OfflineNative.getItem()` (ponte JS com `saveProgress`/`close`), toca o arquivo em `/offline/<id>/stream` (Range/206 servido pelo `LocalStreamServer` direto do disco, sem rede) e as legendas em `/offline/<id>/subs/<n>.vtt` (SRT convertido para WebVTT na hora; a faixa pt-BR já vem marcada). Retoma de onde parou (se parou depois de 15 s e antes dos 15 s finais), salva progresso a cada 5 s, ao pausar, ao sair e ao terminar (`finished`), e mostra mensagem clara se o aparelho não decodificar o arquivo. O botão Voltar do Android e o botão **Voltar** da página fecham o player e voltam à aba Baixados.
- **Cuidados com o player web:** trocar para a aba Baixados pausa qualquer vídeo/áudio que esteja tocando na página do EmmanFlix, para não tocar junto com o player offline. O `EmmanWebClient` continua removendo só os torrents de streaming ao recarregar a página (`removeAll()` não mexe nos downloads offline).
- **Limitação importante:** o player offline usa o mesmo decodificador do WebView (sem ffmpeg no celular). **MP4 (H.264/AAC) é o caminho garantido**; MKV/HEVC/Dolby/AV1 podem não abrir (a página mostra “O player do aparelho não conseguiu reproduzir este arquivo (codec/contêiner incompatível)…”). Para viagem, prefira fontes **MP4** (o chip “Toca direto (MP4)” no seletor de fontes).
- **Observação:** o recurso foi validado por compilação do APK, inspeção do dex/assets, testes do front em Edge headless com `EmmanNative` simulado (botão Baixar só com suporte offline, estado Baixado/Baixando, payload enviado) e teste da página do player offline em Edge headless com a ponte `OfflineNative` simulada e um MP4 real com Range (retomada em 20 s, início do zero quando perto do fim/terminado, legenda pt-BR, salvamento ao pausar/voltar). **Não foi testado em um aparelho Android físico** — a confirmação final do download e da reprodução offline fica para o celular.

### Novidades da 1.5.0 (downloads em segundo plano, player nativo, PiP, auto-update e “Preparar viagem”)

Cinco inovações no APK 1.5.0 (versionCode 9):

1. **Download offline em segundo plano (`OfflineDownloadService` + `EngineHolder`):** os downloads agora rodam num serviço em primeiro plano (`foregroundServiceType="dataSync"`, canal `emman_downloads`, notificação persistente com progresso, item atual e botão **Pausar tudo**; ao concluir, aviso “download concluído”). O `EngineHolder` mantém o motor de torrent e o servidor local vivos quando a `MainActivity` é destruída com fila ativa, então o download continua com o app minimizado ou a tela bloqueada e é retomado ao reabrir. Fila com **1 a 4 downloads simultâneos** (padrão 2) e estados `waiting` (na fila), `waiting_wifi` e `waiting_charging`; pausar/retomar/excluir continuam na aba **Baixados** e na notificação. O cancelamento remove o item do mapa imediatamente e apaga o handle na worker.
2. **Player nativo ExoPlayer 2.17.1 (`NativePlayerActivity`):** tela própria em paisagem com `SurfaceView`, controles em código (play/pause, barra de progresso arrastável, ±10 s, legenda/áudio, velocidade 0,5×/0,75×/1×/1,25×/1,5×/1,75×/2×, tela cheia, próximo/anterior quando há episódios), legendas via `onCues` (embutidas ou faixas `.srt/.vtt`) e troca de faixa de áudio/legenda pelas `TrackGroup`s. Toca tanto arquivos baixados (aberto pela aba **Baixados** com `NativePlayerActivity.openOffline(id)`, lendo de `filesDir/offline/` e salvando progresso) quanto streaming torrent pelo `LocalStreamServer`. No player web (WebView), o botão **Player nativo** aparece quando a fonte é direta/torrent e a ponte `nativePlayerVersion() === "native-player-1"` existe; nas telas de erro de codec surge a ação **Abrir no player nativo** (`openNativeStream({url,title,subtitle,pos,subs})`). Se o motor/arquivo não estiver disponível, a activity avisa e fecha sem crash. O player web em WebView continua existindo como fallback.
3. **PiP + áudio em segundo plano (`PlaybackService`):** `NativePlayerActivity` declara `supportsPictureInPicture=true` e `resizeableActivity=true` e entra em PiP automático no Android 12+ (`setAutoEnterEnabled`, proporção limitada entre 0,42 e 2,39 e atualizada conforme o vídeo) ou manual no Android 8–11 (`onUserLeaveHint`). O `PlaybackService` é um serviço em primeiro plano `mediaPlayback` com `MediaSession` e notificação (play/pause, −15 s, +30 s, parar), mantendo o áudio tocando com a tela apagada/em outro app; o streaming mantém o motor em foreground enquanto `EngineHolder.playerActive` estiver ativo.
4. **Atualização dentro do app (`UpdateManager` + `UpdateService` + `UpdateFileProvider`):** o app consulta `GET /api/app/version` (`version`, `versionCode`, `path`, `sha256`, `size`, `publishedAt`, `notes`) ao abrir (uma vez por sessão) e pelo botão **Atualizar app** na aba **Baixados**. O manifesto só é aceito com `sha256` de 64 hex e `size > 0`; se não houver versão mais nova, o pendente salvo é limpo, e um pendente com `versionCode <= VERSION_CODE` é ignorado. O `UpdateService` (serviço `dataSync`) baixa o APK em `filesDir/updates/` mostrando progresso na notificação (`emman_updates`), confere **tamanho e SHA-256** antes de instalar e abre o instalador do sistema via `content://com.emmanflix.app.updates/...` (`UpdateFileProvider`, `grantUriPermissions`, sem AndroidX) com `InstallActivity`; se o Android bloquear a tela de instalação em segundo plano, fica a notificação “Toque para instalar”. Requer `REQUEST_INSTALL_PACKAGES` e, no Android 13+, `POST_NOTIFICATIONS`.
5. **“Preparar viagem” (`public/js/travel.js`):** nas séries, o detalhe ganha o botão **Baixar temporada** (só aparece no app com `offlineVersion() === "offline-1"`). O modal lista os episódios da temporada, busca as fontes de cada um (`/api/stream`) e escolhe a melhor fonte torrent com a mesma pontuação do seletor (`rankStreams`/`bestOfflineStream`, exportados por `picker.js`), marca o que já está baixado/na fila e mostra a estimativa total frente ao espaço livre (`freeBytes`), avisando quanto falta se não couber. O usuário desmarca episódios, ajusta a fila (chips 1–4 simultâneos, **Só no Wi-Fi**, **Só carregando**) — enviados por `EmmanNative.offlineConfigure` — e adiciona tudo de uma vez com `offlineAddBatch` (payload com `type`, `mediaId`, `season`, `episode`, `infoHash`, `fileIdx`, `trackers`, `title`, `subtitle`, `name`, `quality`, `ext`, `batch`). Depois o modal fecha e um toast confirma; o download segue em segundo plano. O seletor de fontes também passou a mostrar os novos estados (**Wi-Fi**, **Energia**, **Na fila**).

Servidor e front: nova rota `GET /api/app/version` (lê `public/app/version.json`, `Cache-Control: no-store`, `OPTIONS`/405 para outros métodos), `.apk` no MIME de estáticos com `no-cache`, e os módulos do front subiram para `?v=132`.

- **Observação / testes:** validado por compilação do APK 1.5.0 (badging `versionCode 9`, assinatura v2/v3, dex com as novas classes, ExoPlayer/Guava, permissões e provider), inspeção do dex/manifest, testes HTTP locais (porta 3997) de `/api/app/version`, cache/MIME/`Range`/`HEAD` e download de `/app/EmmanFlix.apk` com SHA-256 igual ao manifesto, e harness em Edge headless (modo web sem os botões novos e modo app com `window.EmmanNative` simulado: “Baixar temporada”, “Preparar viagem” com estimativa/aviso de espaço/fila/lote, novos estados do seletor, botão **Player nativo** e `openNativeStream` no erro de codec). **Não foi testado em aparelho Android físico** — a confirmação real de FGS em segundo plano, PiP, áudio em background, reprodução ExoPlayer (MKV/HEVC), fila no aparelho e instalação do auto-update fica para o celular.

## Como compartilhar com os amigos

1. Deixe o servidor + túnel rodando (o supervisor cuida disso; veja abaixo) ou use a Square Cloud (produção, `https://emmanflix.squareweb.app`, não precisa do PC ligado).
2. Envie o `EmmanFlix.apk` (Desktop) por WhatsApp/Drive/link. Seus amigos instalam autorizando "apps de fontes desconhecidas".
3. Ao abrir, o app conecta sozinho na URL pública atual e já mostra o EmmanFlix.
4. Amigos com iPhone/PC podem usar a mesma URL pública no navegador (nesse caso o vídeo ainda passa pelo servidor).

### Se a URL pública mudar

O túnel gratuito (`trycloudflare.com`) mantém o mesmo endereço enquanto o processo `cloudflared` estiver rodando; se ele reiniciar (queda de internet, reboot etc.), o endereço muda. O supervisor detecta e grava o novo em `data\public-url.txt`. Para atualizar o app:

```powershell
cd C:\Users\emmanuel\cinelivre
powershell -NoProfile -ExecutionPolicy Bypass -File tools\atualizar-url.ps1
```

Isso lê a URL atual, grava em `default_server` (`strings.xml`), recompila e assina o APK (`versionCode`/`versionName` atuais) e atualiza `android\EmmanFlix.apk`, `cinelivre\EmmanFlix.apk` e `Desktop\EmmanFlix.apk`. Envie o novo APK ou apenas diga a nova URL — quem abrir o app com a URL antiga verá a tela **Conectar ao servidor**, onde pode colar o novo endereço (aceita `https://...`, `http://192.168.1.108:3000` ou só o domínio).

> **Nota:** a URL `trycloudflare.com` é aleatória e não indexada, mas quem tiver o link consegue abrir o catálogo (não há senha). Compartilhe só com quem você quer. Para um endereço fixo e/ou login, seria preciso um domínio próprio com Cloudflare Named Tunnel (ou outro túnel com conta) — posso configurar se quiser.

## O que o app faz

- WebView em tela cheia com fundo `#0A0A0D`, barras de status/navegação pretas, indicador de progresso vermelho no topo.
- Links internos do EmmanFlix navegam dentro do app (Home, catálogos, detalhe, busca, Minha Lista, player).
- Links externos (trailers, sites de terceiros, `intent://`) abrem no app/navegador padrão do Android.
- Player: o modo tela cheia do player próprio aciona o fullscreen imersivo nativo (`FLAG_KEEP_SCREEN_ON`, barras ocultas); ao sair, as barras voltam.
- **Abas nativas (1.4.0):** barra inferior com **EmmanFlix** (WebView) e **Baixados** (lista nativa de downloads offline); o botão Voltar na aba Baixados volta para a aba EmmanFlix, e com o player offline aberto fecha o player.
- **Aba Baixados (1.5.0):** além dos downloads, traz os chips de fila (**1–4 simultâneos**, **Só no Wi-Fi**, **Só carregando**) e o botão **Atualizar app** (consulta o manifesto e baixa/instala a nova versão com verificação de SHA-256).
- **Player nativo, PiP e áudio em segundo plano (1.5.0):** o player web do app oferece **Player nativo** (ou **Abrir no player nativo** em erros de codec); a `NativePlayerActivity` usa ExoPlayer 2.17.1, entra em PiP ao sair do app (Android 8+) e mantém o áudio em segundo plano via `PlaybackService` com notificação e controles de mídia.
- **Downloads em segundo plano (1.5.0):** o `OfflineDownloadService` mantém a fila rodando em primeiro plano com notificação de progresso mesmo com o app minimizado/tela bloqueada; o `EngineHolder` preserva o motor e o servidor locais enquanto houver fila ativa ou player nativo em uso.
- Botão Voltar do Android: fecha o player offline, sai da tela cheia do player, fecha o painel de configuração, volta no histórico do WebView ou, com dois toques, sai do app.
- Tela **Conectar ao servidor** embutida (visual EmmanFlix): aparece sozinha se o servidor não responder, com endereço atual, campo editável, **Conectar**, **Tentar novamente** e instruções. Aceita URL pública (`https://...`) ou local (`http://192.168.1.108:3000`).
- Armazenamento local (localStorage) habilitado para Minha Lista, continuar assistindo, volume e preferências; reprodução de mídia liberada sem gesto extra.
- **Motor de torrent nativo (método 2):** libtorrent4j + servidor HTTP local em `127.0.0.1` + ponte `window.EmmanNative` (detalhes acima). Ciclo de vida do streaming: pausa em segundo plano, remove e apaga os arquivos ao fechar o player, limpa tudo ao recarregar a página/sair e ao abrir o app. Os downloads feitos pela aba **Baixados** ficam em `filesDir/offline/` e **não** são apagados por esse ciclo (só por **Excluir** ou limpeza de dados do app).

## Estrutura

```
android/
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/emmanflix/app/
    MainActivity.java            WebView, abas EmmanFlix/Baixados, fullscreen, tela do servidor, ciclo de vida
    TorrentEngine.java           libtorrent4j: sessão, magnet, streaming (janela) e downloads offline (peças completas)
    TorrentJob.java              estado de cada torrent ativo (metadados, janela, cache de peças, offline)
    LocalStreamServer.java       HTTP em 127.0.0.1 (Range 206, legendas SRT→VTT, /offline/..., /health)
    OfflineManager.java          índice offline/index.json, fila (1–4), Wi-Fi/carregando, adicionar/pausar/retomar/excluir, progresso, pôster
    OfflineDownloadService.java  serviço em primeiro plano (dataSync) dos downloads em segundo plano + notificação
    DownloadsPanel.java          tela nativa da aba "Baixados" (lista, progresso, fila, botões, "Atualizar app")
    NativePlayerActivity.java    player nativo ExoPlayer 2.17.1 (streaming e offline), PiP, controles, legendas, áudio, velocidade
    PlaybackService.java         serviço em primeiro plano (mediaPlayback) + MediaSession para áudio em segundo plano
    EngineHolder.java            mantém motor/servidor vivos com a Activity destruída (fila ativa ou player nativo)
    UpdateManager.java           consulta /api/app/version, valida manifesto (sha256/tamanho), instala o APK
    UpdateService.java           serviço em primeiro plano (dataSync) que baixa e confere o APK
    UpdateFileProvider.java      ContentProvider mínimo (content://com.emmanflix.app.updates) para o instalador
    InstallActivity.java         atividade que dispara o instalador do sistema
    Notifications.java           canais (downloads, playback, updates) e IDs de notificação
    NativeBridge.java            @JavascriptInterface -> window.EmmanNative (native-torrent-1, offline-1, native-player-1, appVersion/update)
  app/src/main/assets/offline-player.html   player local antigo (WebView) dos vídeos baixados
  app/src/main/res/...         layouts (activity_main, view_downloads, item_download), textos pt-BR, cores, ícones (abas, card, player, chips)
  fetch-torrent-libs.ps1       baixa os .so do libtorrent4j e recompila as classes Java da mesma versão
  fetch-player-libs.ps1        baixa ExoPlayer 2.17.1 + Guava 31.0.1-android do Maven Central
  make-icons.ps1               gera os PNGs do ícone (mipmap-*)
  build-apk.ps1                compila e assina o APK sem Gradle; aceita -ServerUrl https://...; publica public/app/EmmanFlix.apk + version.json
  .toolchain/                  JDK 17 + Android SDK 34 (aapt2, d8, apksigner, zipalign) + libs/ (libtorrent4j, ExoPlayer, Guava)
  keystore/                    chave de assinatura
  build/                       artefatos intermediários
```

## Recompilar

```powershell
cd C:\Users\emmanuel\cinelivre\android
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1
# ou com a URL pública atual:
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 -ServerUrl https://xxxx.trycloudflare.com
```

O script usa o JDK e o Android SDK portáteis de `.toolchain/` (não precisa de Android Studio nem Gradle). Na primeira compilação ele chama `fetch-torrent-libs.ps1`, que baixa do Maven Central os `.so` do libtorrent4j (arm64-v8a e armeabi-v7a, ~11 MB) e as fontes da tag `v2.1.0-39` para compilar as classes Java em `.toolchain\libs\libtorrent4j-classes-2.1.0-39.jar`, e `fetch-player-libs.ps1`, que baixa o ExoPlayer 2.17.1 (core, common, datasource, decoder, extractor, database), o Guava 31.0.1-android e o failureaccess 1.0.1 para `.toolchain\libs\`. (O JAR oficial de classes do libtorrent4j do Maven faz o `d8` do build-tools 34 quebrar com `NullPointerException`; recompilar das fontes da mesma tag gera o mesmo código e dexar funciona.)

O APK final fica em `android\EmmanFlix.apk` (~13,9 MB, `classes.dex` com o app + libtorrent4j + ExoPlayer/Guava + `lib/arm64-v8a/libtorrent4j.so` + `lib/armeabi-v7a/libtorrent4j.so`) e é copiado para `cinelivre\EmmanFlix.apk` e `Desktop\EmmanFlix.apk`. Desde a 1.5.0 o build também publica o APK em `public\app\EmmanFlix.apk` e gera `public\app\version.json` (versão, versionCode, caminho, SHA-256, tamanho, data e notas) — é esse manifesto que o app consulta em `GET /api/app/version` para se atualizar.

## Solução de problemas

- **App mostra "Não foi possível conectar":** confira sua internet e se o servidor está no ar (`https://emmanflix.squareweb.app/api/health`). No plano B local (túnel do PC), o PC precisa estar ligado e com o EmmanFlix rodando; confira com `powershell -File tools\status.ps1` e, se a URL mudou, use `tools\atualizar-url.ps1` ou cole a nova URL na tela do app.
- **Na mesma rede Wi-Fi:** dá para usar `http://192.168.1.108:3000` no app; para isso libere a porta 3000 no firewall (exige administrador):
  `New-NetFirewallRule -DisplayName "EmmanFlix (Node.js)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private`
- **Vídeo não inicia no celular (método 2):** prefira fontes MP4/H.264 720p/1080p com seeds; o app não transcodifica no aparelho. Na 1.5.0, use o **Player nativo** (ExoPlayer) para MKV/HEVC/legendas embutidas; se o aparelho ainda não decodificar o codec, toque em **Tentar pelo servidor** para o remux/transcode ser feito pelo ffmpeg da Square Cloud ou escolha uma fonte MP4/H.264.
- **App fechou sozinho ao abrir ou ao assistir (ex.: Xiaomi/MIUI):** instale a **1.3.2** — ela corrige o aborto nativo do libtorrent4j no Android 15 (backend POSIX em vez de mmap, ver “Novidades da 1.3.2”). Se ainda acontecer, abra o app: o aviso “O EmmanFlix fechou na última vez” aparece antes de carregar a página e agora inclui **como o Android encerrou a execução anterior** (motivo, memória e trace do sistema) — toque em **Copiar diagnóstico** e envie o texto junto com o modelo do celular e o que estava fazendo. Se fechar ao escolher um vídeo, teste o botão **Sem motor nativo** e conte se parou de fechar. Sem o aviso (ou se o app nem abrir), os arquivos ficam em `Android/data/com.emmanflix.app/files/`: `emmanflix-diagnostico.log` (últimos eventos antes de fechar, agora com o passo a passo do streaming), `emmanflix-crash.txt` (exceção Java) e `emmanflix-sessao.txt` (sobrou = fechamento sem aviso). Com o celular ligado ao PC e depuração USB ativa: `adb logcat -b crash -d`. Enquanto isso, escolha uma fonte MP4/H.264 ou use **Tentar pelo servidor**.
- **"Espaço insuficiente no celular":** o app precisa do tamanho do arquivo + 48 MB livres para evitar encher o armazenamento; libere espaço ou escolha fonte menor/720p.
- **Download offline (aba Baixados, 1.4.0/1.5.0):** o botão **Baixar** só aparece nas fontes torrent e no app 1.4.0+ (atualize o APK). Na 1.5.0 o download roda em **segundo plano** pelo `OfflineDownloadService` (notificação com progresso e botão **Pausar tudo**), respeitando a fila (1–4 simultâneos) e as opções **Só no Wi-Fi** / **Só carregando**; itens pausados manualmente continuam pausados, e o app retoma os demais ao reabrir. Para usar o player nativo, o download concluído abre com **Assistir** em `NativePlayerActivity` (MKV/HEVC/legendas embutidas). Se o download falhar (sem peers, espaço, torrent assistindo ao mesmo tempo), o item fica com **Tentar novamente** e o motivo aparece no cartão. Os arquivos ficam em `filesDir/offline/` (pasta interna privada, não em `Android/data/.../files`); para apagar, use **Excluir** no cartão ou limpe os dados do app. Para acompanhar, o log de diagnóstico (`emmanflix-diagnostico.log`) registra `[offline]`, `[offline-js]`, `[offline-svc]` e `[native-player]`.
- **Atualização pelo app (1.5.0):** o app consulta `GET /api/app/version` ao abrir e pelo botão **Atualizar app** na aba **Baixados**. Se o Android pedir, autorize “Instalar apps desconhecidos” para o EmmanFlix; se a tela de instalação não aparecer sozinha, toque na notificação “Toque para instalar”. O download só é aceito se o tamanho e o SHA-256 baterem com `public\app\version.json`; se falhar, o motivo aparece no cartão/notificação e o botão permite tentar de novo. O manifesto só é publicado pela Square Cloud depois do push + deploy do servidor.
- **Player nativo / PiP / áudio em segundo plano (1.5.0):** toque em **Player nativo** no player web do app ou **Assistir** num download; ao sair do app o vídeo vai para PiP (Android 8+; no Android 12+ entra sozinho, no 8–11 ao pressionar Início) e o áudio continua pela notificação de mídia. Se o aparelho não decodificar o arquivo, o player nativo mostra o erro e permite voltar e escolher outra fonte/player.
- **Quer conferir se o motor nativo está ativo:** no player, a linha de estatísticas mostra “X baixado” (em vez de “X no buffer”) e “Motor torrent do celular” no texto de conexão. Sem a ponte (ou no navegador), o player usa o WebTorrent do servidor como antes.
- **Vídeo não inicia no navegador/PC:** prefira fontes MP4/H.264 720p/1080p; no servidor o tráfego passa pelo túnel/Square Cloud, então a velocidade depende também da saída da hospedagem.

## Notas técnicas

- `minSdkVersion 24`, `targetSdkVersion 34`, compilado com Java 8 target contra `android-34`; `android:extractNativeLibs="true"`.
- Dependências: **libtorrent4j 2.1.0-39** (MIT, https://github.com/aldenml/libtorrent4j) — classes Java/SWIG recompiladas da tag + `.so` oficiais de `arm64-v8a` e `armeabi-v7a` do Maven Central — e, desde a 1.5.0, **ExoPlayer 2.17.1** (`exoplayer-core`, `-common`, `-datasource`, `-decoder`, `-extractor`, `-database`) + **Guava 31.0.1-android** e **failureaccess 1.0.1** (Apache 2.0), baixados por `fetch-player-libs.ps1`. Sem Gradle, sem AndroidX.
- Serviços e permissões (1.5.0): `OfflineDownloadService` e `UpdateService` (`foregroundServiceType="dataSync"`), `PlaybackService` (`mediaPlayback`); permissões `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS` e `REQUEST_INSTALL_PACKAGES`. `NativePlayerActivity` é `singleTop`, `resizeableActivity=true` e `supportsPictureInPicture=true`; `UpdateFileProvider` (`exported=false`, `grantUriPermissions=true`, authority `com.emmanflix.app.updates`) entrega o APK baixado em `filesDir/updates/` ao instalador do sistema. Canais de notificação em `Notifications`: `emman_downloads`, `emman_playback`, `emman_updates`; o app é multidex se o `d8` gerar `classes2.dex` etc. (o build inclui todos os `classes*.dex`).
- Threads do motor: worker único (libtorrent/remoção/limpeza), ticker de 400 ms (handle/metadados/órfãos), pool do servidor local (conexões HTTP), thread de alertas do próprio SessionManager. Alertas assinados: `CACHE_FLUSHED` (barreira de gravação em disco).
- `torrents/` fica em `getExternalFilesDir(null)` (ou `getFilesDir()` como reserva), sem permissão de armazenamento. No Android 15 essa pasta fica atrás do FUSE do MediaProvider; por isso o libtorrent é iniciado com `SessionParams.setPosixDiskIO()` (sem mmap), evitando o abort nativo ao ler/gravar peças (issue #317 do libtorrent4j).
- O relatório de fechamento sem aviso usa `ActivityManager.getHistoricalProcessExitReasons` (API 30+; `ApplicationExitInfo`, inclusive `getTraceInputStream()`) para mostrar como o Android encerrou a execução anterior.
- `.toolchain/` ocupa ~681 MB (+ ~30 MB de `libs/` do libtorrent4j) e pode ser apagado depois de compilar; o APK não depende dele em tempo de execução.
