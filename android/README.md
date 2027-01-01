# EmmanFlix para Android

Aplicativo nativo (WebView) que abre o EmmanFlix em tela cheia, com a interface e o player próprios do EmmanFlix — nada de navegador com barra de endereço. Funciona de qualquer lugar pela **URL pública** (Square Cloud) ou, na mesma rede Wi-Fi, pelo IP local do PC. Desde a **1.2.0** o app tem **motor de torrent embutido (método 2)**: o celular baixa o vídeo direto dos peers e reproduz localmente, sem o vídeo passar pela hospedagem. Desde a **1.4.0** dá para **baixar o vídeo para assistir offline** (viagens, sem internet) pelo botão **Baixar** na lista de fontes e assistir no próprio app, na aba **Baixados**.

- **APK pronto:** `EmmanFlix.apk` (também em `C:\Users\emmanuel\Desktop\EmmanFlix.apk` e `C:\Users\emmanuel\cinelivre\EmmanFlix.apk`)
- **Pacote:** `com.emmanflix.app` · versão `1.4.0` (versionCode 8)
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

- **Dados móveis:** baixa o tamanho do arquivo escolhido (só o vídeo, ~1–2 GB por filme em 1080p) + até ~48 MB de buffer à frente; upload limitado a **64 KB/s** (só enquanto o player está aberto). Em dados móveis o player avisa “Você está usando dados móveis… use Wi-Fi para economizar dados”. Em segundo plano (app minimizado/tela bloqueada) a sessão é **pausada** e não consome rede.
- **Armazenamento:** os arquivos ficam em `Android/data/com.emmanflix.app/files/torrents/<hash>/` (pasta privada do app, sem permissão extra). O arquivo é **apagado ao fechar o player** e sobras são limpas ao abrir o app. O app recusa fontes maiores que o espaço livre (com 48 MB de folga) e avisa na tela. Enquanto assiste, o download para na borda da janela; o arquivo cresce só até onde você assistiu.
- **Bateria / calor:** libtorrent é C++ nativo (bem mais leve que WebTorrent em JS); o celular usa decodificação de vídeo por hardware do WebView; sem transcodificação/ffmpeg no aparelho; a sessão pausa em segundo plano; só um torrent ativo por vez na prática (limites: 2 downloads, 80 conexões).
- **Memória:** cache de peças lidas limitado a 24 MB, sessão do libtorrent enxuta.

### Limitações

- **Sem ffmpeg no celular:** o arquivo é reproduzido como está, tanto no streaming quanto no player offline. MP4/M4V/WebM/MOV/OGV (H.264/AAC etc.) são o caminho garantido; MKV com H.264/AAC costuma funcionar no WebView, mas HEVC/Dolby Vision/AV1 e contêineres exóticos podem falhar (“Erro ao reproduzir” — escolha uma fonte MP4/H.264). Para baixar e assistir em viagem, prefira fontes MP4.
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
- Botão Voltar do Android: fecha o player offline, sai da tela cheia do player, fecha o painel de configuração, volta no histórico do WebView ou, com dois toques, sai do app.
- Tela **Conectar ao servidor** embutida (visual EmmanFlix): aparece sozinha se o servidor não responder, com endereço atual, campo editável, **Conectar**, **Tentar novamente** e instruções. Aceita URL pública (`https://...`) ou local (`http://192.168.1.108:3000`).
- Armazenamento local (localStorage) habilitado para Minha Lista, continuar assistindo, volume e preferências; reprodução de mídia liberada sem gesto extra.
- **Motor de torrent nativo (método 2):** libtorrent4j + servidor HTTP local em `127.0.0.1` + ponte `window.EmmanNative` (detalhes acima). Ciclo de vida do streaming: pausa em segundo plano, remove e apaga os arquivos ao fechar o player, limpa tudo ao recarregar a página/sair e ao abrir o app. Os downloads feitos pela aba **Baixados** ficam em `filesDir/offline/` e **não** são apagados por esse ciclo (só por **Excluir** ou limpeza de dados do app).

## Estrutura

```
android/
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/emmanflix/app/
    MainActivity.java        WebView, abas EmmanFlix/Baixados, player offline, fullscreen, tela do servidor
    TorrentEngine.java       libtorrent4j: sessão, magnet, streaming (janela) e downloads offline (peças completas)
    TorrentJob.java          estado de cada torrent ativo (metadados, janela, cache de peças, offline)
    LocalStreamServer.java   HTTP em 127.0.0.1 (Range 206, legendas SRT→VTT, /offline/..., /health)
    OfflineManager.java      índice offline/index.json, adicionar/pausar/retomar/excluir, progresso, pôster
    DownloadsPanel.java      tela nativa da aba "Baixados" (lista, progresso, botões)
    NativeBridge.java        @JavascriptInterface -> window.EmmanNative (native-torrent-1 + offline-1)
  app/src/main/assets/offline-player.html   player local dos vídeos baixados (video + legendas + retomada)
  app/src/main/res/...       layouts (activity_main, view_downloads, item_download), textos pt-BR, cores, ícones (abas, card)
  fetch-torrent-libs.ps1     baixa os .so do libtorrent4j e recompila as classes Java da mesma versão
  make-icons.ps1             gera os PNGs do ícone (mipmap-*)
  build-apk.ps1              compila e assina o APK sem Gradle; aceita -ServerUrl https://...
  .toolchain/                JDK 17 + Android SDK 34 (aapt2, d8, apksigner, zipalign) + libs/ do libtorrent4j
  keystore/                  chave de assinatura
  build/                     artefatos intermediários
```

## Recompilar

```powershell
cd C:\Users\emmanuel\cinelivre\android
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1
# ou com a URL pública atual:
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 -ServerUrl https://xxxx.trycloudflare.com
```

O script usa o JDK e o Android SDK portáteis de `.toolchain/` (não precisa de Android Studio nem Gradle). Na primeira compilação ele chama `fetch-torrent-libs.ps1`, que baixa do Maven Central os `.so` do libtorrent4j (arm64-v8a e armeabi-v7a, ~11 MB) e as fontes da tag `v2.1.0-39` para compilar as classes Java em `.toolchain\libs\libtorrent4j-classes-2.1.0-39.jar`. (O JAR oficial de classes do Maven faz o `d8` do build-tools 34 quebrar com `NullPointerException`; recompilar das fontes da mesma tag gera o mesmo código e dexar funciona.)

O APK final fica em `android\EmmanFlix.apk` (~12 MB, `classes.dex` com o app + libtorrent4j + `lib/arm64-v8a/libtorrent4j.so` + `lib/armeabi-v7a/libtorrent4j.so`) e é copiado para `cinelivre\EmmanFlix.apk` e `Desktop\EmmanFlix.apk`.

## Solução de problemas

- **App mostra "Não foi possível conectar":** confira sua internet e se o servidor está no ar (`https://emmanflix.squareweb.app/api/health`). No plano B local (túnel do PC), o PC precisa estar ligado e com o EmmanFlix rodando; confira com `powershell -File tools\status.ps1` e, se a URL mudou, use `tools\atualizar-url.ps1` ou cole a nova URL na tela do app.
- **Na mesma rede Wi-Fi:** dá para usar `http://192.168.1.108:3000` no app; para isso libere a porta 3000 no firewall (exige administrador):
  `New-NetFirewallRule -DisplayName "EmmanFlix (Node.js)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private`
- **Vídeo não inicia no celular (método 2):** prefira fontes MP4/H.264 720p/1080p com seeds; o app não transcodifica no aparelho. Em “Escolher outra fonte”, fontes em MKV/HEVC podem falhar. Se aparecer “Erro ao reproduzir”, toque em **Tentar pelo servidor** para o remux/transcode ser feito pelo ffmpeg da Square Cloud.
- **App fechou sozinho ao abrir ou ao assistir (ex.: Xiaomi/MIUI):** instale a **1.3.2** — ela corrige o aborto nativo do libtorrent4j no Android 15 (backend POSIX em vez de mmap, ver “Novidades da 1.3.2”). Se ainda acontecer, abra o app: o aviso “O EmmanFlix fechou na última vez” aparece antes de carregar a página e agora inclui **como o Android encerrou a execução anterior** (motivo, memória e trace do sistema) — toque em **Copiar diagnóstico** e envie o texto junto com o modelo do celular e o que estava fazendo. Se fechar ao escolher um vídeo, teste o botão **Sem motor nativo** e conte se parou de fechar. Sem o aviso (ou se o app nem abrir), os arquivos ficam em `Android/data/com.emmanflix.app/files/`: `emmanflix-diagnostico.log` (últimos eventos antes de fechar, agora com o passo a passo do streaming), `emmanflix-crash.txt` (exceção Java) e `emmanflix-sessao.txt` (sobrou = fechamento sem aviso). Com o celular ligado ao PC e depuração USB ativa: `adb logcat -b crash -d`. Enquanto isso, escolha uma fonte MP4/H.264 ou use **Tentar pelo servidor**.
- **"Espaço insuficiente no celular":** o app precisa do tamanho do arquivo + 48 MB livres para evitar encher o armazenamento; libere espaço ou escolha fonte menor/720p.
- **Download offline (aba Baixados, 1.4.0):** o botão **Baixar** só aparece nas fontes torrent e no app 1.4.0+ (atualize o APK). O download continua com o app aberto e pausa quando o app vai para segundo plano; ao reabrir, ele retoma sozinho (itens pausados manualmente continuam pausados). Se o download falhar (sem peers, espaço, torrent assistindo ao mesmo tempo), o item fica com **Tentar novamente** e o motivo aparece no cartão. Os arquivos ficam em `filesDir/offline/` (pasta interna privada, não em `Android/data/.../files`); para apagar, use **Excluir** no cartão ou limpe os dados do app. Se aparecer “Não foi possível reproduzir (codec/contêiner incompatível)”, o arquivo baixado não é decodificável pelo WebView do aparelho — exclua e baixe uma fonte MP4/H.264. Para acompanhar, o log de diagnóstico (`emmanflix-diagnostico.log`) registra `[offline]` e `[offline-js]` (download iniciado/metadados/concluído/erro, player aberto, falhas).
- **Quer conferir se o motor nativo está ativo:** no player, a linha de estatísticas mostra “X baixado” (em vez de “X no buffer”) e “Motor torrent do celular” no texto de conexão. Sem a ponte (ou no navegador), o player usa o WebTorrent do servidor como antes.
- **Vídeo não inicia no navegador/PC:** prefira fontes MP4/H.264 720p/1080p; no servidor o tráfego passa pelo túnel/Square Cloud, então a velocidade depende também da saída da hospedagem.

## Notas técnicas

- `minSdkVersion 24`, `targetSdkVersion 34`, compilado com Java 8 target contra `android-34`; `android:extractNativeLibs="true"`.
- Dependência única: **libtorrent4j 2.1.0-39** (MIT, https://github.com/aldenml/libtorrent4j) — classes Java/SWIG recompiladas da tag + `.so` oficiais de `arm64-v8a` e `armeabi-v7a` do Maven Central. Sem Gradle, sem AndroidX, sem outras dependências.
- Threads do motor: worker único (libtorrent/remoção/limpeza), ticker de 400 ms (handle/metadados/órfãos), pool do servidor local (conexões HTTP), thread de alertas do próprio SessionManager. Alertas assinados: `CACHE_FLUSHED` (barreira de gravação em disco).
- `torrents/` fica em `getExternalFilesDir(null)` (ou `getFilesDir()` como reserva), sem permissão de armazenamento. No Android 15 essa pasta fica atrás do FUSE do MediaProvider; por isso o libtorrent é iniciado com `SessionParams.setPosixDiskIO()` (sem mmap), evitando o abort nativo ao ler/gravar peças (issue #317 do libtorrent4j).
- O relatório de fechamento sem aviso usa `ActivityManager.getHistoricalProcessExitReasons` (API 30+; `ApplicationExitInfo`, inclusive `getTraceInputStream()`) para mostrar como o Android encerrou a execução anterior.
- `.toolchain/` ocupa ~681 MB (+ ~30 MB de `libs/` do libtorrent4j) e pode ser apagado depois de compilar; o APK não depende dele em tempo de execução.
