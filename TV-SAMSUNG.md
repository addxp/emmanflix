# EmmanFlix TV — aplicativo para TVs Samsung (Tizen)

App próprio para TV (pacote `EmmanFlix1`, app `EmmanFlix1.EmmanFlix`, versão `1.0.0`), feito para TVs Samsung com **Tizen 2.3 ou mais novo (modelos de 2015 em diante)** e instalado como `.wgt` assinado via modo desenvolvedor. Mesma interface 100% local do app LG (sem CDN): Início, Filmes, Séries, Pesquisa com teclado virtual, Minha Lista, Detalhes com temporadas/episódios, Ajustes e player em tela cheia com navegação espacial pelo controle remoto. A diferença principal está no player: no Tizen o vídeo é tocado pelo **AVPlay** (o player nativo da TV, `webapis.avplay`), com legendas desenhadas por cima em HTML e transparência da camada web durante a reprodução.

## Arquivo pronto

| Onde | Arquivo |
| --- | --- |
| Saída do empacotador | `C:\Users\emmanuel\cinelivre\tizen\build\EmmanFlix-TV-1.0.0-unsigned.wgt` |
| Pasta pronta para assinar | `C:\Users\emmanuel\cinelivre\tizen\build\wgt\` |
| Cópias na raiz do projeto | `C:\Users\emmanuel\cinelivre\EmmanFlix-TV-1.0.0-unsigned.wgt` e `C:\Users\emmanuel\cinelivre\EmmanFlix-TV-unsigned.wgt` |
| Área de Trabalho | `C:\Users\emmanuel\Desktop\EmmanFlix-TV-unsigned.wgt` |

O `.wgt` tem 24 arquivos, **203.212 bytes (199 KB)** (fontes e ícone incluídos) e SHA-256 `55EA8D1F6B7806702B373C0F5175B709E9CC362C29E030CAD8274575F8BE9302`.

> **Importante:** esse `.wgt` é **estrutural (não assinado)**. A TV Samsung só instala pacotes `.wgt` assinados com um certificado Samsung criado no **Certificate Manager do Tizen SDK atual** (extensão de IDE + Baseline SDK) e vinculado ao **DUID da TV** (veja “Como instalar na TV”). O arquivo serve para conferir o conteúdo, para guardar como cópia de referência e como entrada do comando de assinatura (`tz pack`); a pasta `tizen\build\wgt\` também está pronta para quem preferir assinar pela interface da extensão Tizen TV do VS Code.

## O que o app faz

- **Início:** destaque (hero) com sinopse traduzida, nota, duração e gêneros; **Continuar assistindo em primeiro** (logo abaixo do hero, com foco inicial no primeiro título em andamento, quando existe) e depois as fileiras Em alta, Lançamentos, Filmes populares, Séries populares, Mais bem avaliados e Recomendados.
- **Filmes / Séries:** **Continuar assistindo no topo** (filtrando filmes ou séries em andamento daquele tipo) e grade de 7 colunas em 1080p com Populares, Lançamentos e Mais bem avaliados; filtro por gênero ou por ano; **Carregar mais**.
- **Pesquisa:** campo de busca + teclado virtual próprio (letras, números, `?123` para símbolos, Espaço, Apagar, Limpar, Cancelar, Concluir) e abas Todos / Filmes / Séries.
- **Minha Lista:** Continuar assistindo (com barra de progresso, Assistir e Remover) e títulos salvos.
- **Detalhes:** backdrop, pôster, título, ano, nota IMDb, duração, classificação indicativa (ClassInd), gêneros clicáveis, sinopse em pt-BR, créditos, Minha Lista, temporadas e episódios com progresso/visto e semelhantes.
- **Seletor de fontes:** mesmos dados do site (parse, pontuação e filtros Todas / Dublado-PT / MP4 direto / 1080p), busca por teclado, selos (PT, direto, MKV, seeds, tamanho) e legenda por arquivo.
- **Ajustes:** trocar o servidor (com teclado e teste de conexão), testar conexão, limpar dados locais, versão do app e do servidor, disponibilidade de transcodificação.
- **Player em tela cheia (AVPlay):**
  - **MP4 e MKV diretos** pelo AVPlay (`/api/torrent/:hash/stream/:idx`, com Range); **HLS MPEG-TS** da TV (`/api/torrent/:hash/hls/:idx/index.m3u8?mode=remux|transcode`) para formatos que o direto não abre (ex.: `.avi`) e como fallback automático quando o direto falha. Se o HLS remux cair, o botão primário é **Forçar transcodificação (H.264)**.
  - **Legendas `.srt/.vtt` externas do torrent** são baixadas por XHR (`/api/torrent/:hash/subs/:idx.vtt`) e desenhadas como **overlay HTML** em cima do vídeo (o AVPlay não aceita legenda em memória/Blob); a faixa `pt`/`pt-BR` é ligada sozinha quando existe. O overlay some quando o menu/OSD com botões está aberto e volta ao tempo atual.
  - **Controles:** OK/Espaço pausa e continua; ◀ ▶ (e Retroceder/Avançar 412/417) voltam/avançam 10 s com OSD (“+10 s · 0:42”); no HLS o seek avisa que não está disponível; ▲/▼ abrem o **menu de reprodução** (Pausar/Continuar, Voltar 10 s, Avançar 10 s, Legendas, Episódio anterior/Próximo episódio nas séries, Trocar fonte, Sair do player); Back com o menu aberto fecha só o menu; **Canal ▲/▼** (427/428) vão para o próximo/episódio anterior; teclas de mídia Play/Pause (415/19/10252) controlam a reprodução; Stop (413) fecha o player; Back com o menu fechado fecha o player salvando o progresso e removendo o torrent do servidor.
  - **Fim validado:** o `onstreamcompleted` do AVPlay só conclui quando o servidor confirma o fim real (`streamFinished`/EOF). Fim prematuro no HLS mostra **“Reprodução interrompida”** (com transcode/retry/outra fonte) e não marca como concluído; no direto cai sozinho para HLS remux. Fim confirmado mostra “Fim do filme” ou, na série, “Episódio concluído” com contagem de 6 s para o próximo episódio; no último, “Você terminou esta série!”.
  - **Retomada e progresso:** retomada automática no modo direto (o seek é feito após o `onbufferingcomplete`), progresso salvo a cada 5 s, ao pausar, ao fechar e ao terminar; no HLS só o término confirmado salva `finished: true` (com `duration: 0`).
  - **Sem AVPlay** (navegador/PC, útil para depurar): o player usa o `<video>` nativo com `<track>`/Blob e o `<object type="application/avplayer">` fica oculto; no Tizen real o objeto fica visível (é o plano de vídeo do AVPlay).
- **Minha Lista e progresso** ficam guardados apenas na TV (`localStorage`), nas mesmas chaves do site, do app Android e do app LG: `cl.list.v1`, `cl.progress.v1` e `cl.tv.server.v1`.
- **Sair:** Back na tela inicial pergunta **“Sair do EmmanFlix?”**; confirmar chama `tizen.application.getCurrentApplication().exit()`.

## Como instalar na TV (modo desenvolvedor Samsung)

Não é necessário root. O caminho oficial atual é o **Developer Mode** da Samsung + uma das extensões de IDE do **Tizen SDK** em um PC na mesma rede Wi-Fi da TV:

- **Visual Studio Code Extension for Tizen** (recomendada): no VS Code, abra as Extensões, procure **Tizen** e instale a extensão oficial. Na primeira abertura ela pede o caminho do SDK e baixa/instala sozinha o **Baseline SDK** (padrão no Windows: `C:\Users\<usuário>\.tizen-extension-platform`).
- **Visual Studio Tools for Tizen** (alternativa, para quem usa o Visual Studio completo no Windows): instala o mesmo Baseline SDK.

> **Tizen Studio (o IDE antigo baseado em Eclipse) está obsoleto e não é mais suportado — não o instale nem o use.** As extensões de IDE acima instalam e compartilham o **Baseline SDK**, que já traz o Package Manager, o Certificate Manager, o Device Manager, o SDB (`sdb.exe`) e o CLI Tizen-Core (`tz.exe`).

O pacote precisa ser **assinado** com um certificado Samsung que inclua o **DUID da TV**.

### 1. Preparar a TV

1. Na TV, abra **Smart Hub → Apps**.
2. Role até **Configurações de Apps** (*App Settings*) e, com o painel aberto, digite **`1` `2` `3` `4` `5`** no controle remoto (um dígito após o outro). Abre a janela de configuração do **Developer mode**.
3. Ligue a chave **Developer mode** (On).
4. Informe o **IP do PC** onde o Tizen SDK está instalado (não o IP da TV) e clique em **OK**. O PC e a TV precisam estar na mesma rede.
5. Reinicie a TV. Ao abrir os Apps de novo, aparece o aviso **Develop Mode** no topo da tela.
6. Anote o **IP da TV**: Configurações → Geral → Rede → Status da rede (ex.: `192.168.1.50`).

> O app instalado em modo desenvolvedor não vai para a loja Samsung. Se a TV for restaurada ou atualizada e o app sumir/parar de abrir, reative o modo desenvolvedor e reinstale o `.wgt` assinado.

### 2. Preparar o PC (uma vez só)

1. Instale o **Visual Studio Code** e a extensão **Tizen** (Marketplace; a extensão baixa e instala o **Baseline SDK** no primeiro uso — aceite o caminho padrão ou anote o caminho escolhido).
2. No painel **Tizen** (barra lateral) → **Baseline Tools → Package Manager**:
   - em **Repository**, confira o **TV repository** e, em **Advanced SDK Installation**, instale o **Samsung TV SDK** (Samsung Smart TV Extension) — escolha a versão de TV mais adequada ao modelo (o app é compatível com Tizen 2.3+);
   - confirme que a **Samsung Certificate Extension** está instalada (ela aparece no Package Manager como repositório de extensão já ativo; sem ela não dá para criar o perfil Samsung).
3. Conecte o PC à TV e pegue o **DUID**. As ferramentas do Baseline SDK ficam, por padrão, em `%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\` (`sdb.exe`, `tizen-core\tz.exe`); se você escolheu outro caminho para o SDK na extensão, ajuste os comandos:

```cmd
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" connect 192.168.1.50
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" devices
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" shell 0 getduid
```

   - `sdb devices` deve listar a TV como `192.168.1.50:26101    device    <nome/modelo da TV>`. O **serial** (`<IP>:26101`, primeira coluna) é o que você usa no `tz install`; o nome/modelo aparece na terceira coluna.
   - `sdb shell 0 getduid` devolve o **DUID** da TV (em versões mais novas do SDB, `sdb shell getduid`).
   - Na primeira conexão o `sdb` pode pedir para aceitar a depuração na TV; aceite pelo controle remoto.
4. Crie o perfil de certificado **Samsung**:
   - No VS Code, abra o painel **Tizen → Active Targets → Certificate** (ou **Baseline Tools → Certificate Manager**) e escolha **Create a new Certificate**; ou use **ACTIONS → Create Certificate**.
   - Dê um nome ao perfil (ex.: `emmanflix`) e escolha o tipo **Samsung** (*Create Samsung Certificate*).
   - Preencha o **Author Certificate** (seus dados de autor).
   - Em **Distributor Details**, escolha o nível/versão e marque o **DUID da TV** na lista de dispositivos (ele aparece depois do `sdb connect`).
   - Faça login com a **conta Samsung Developers** (gratuita) quando pedido e salve o perfil. Deixe-o como perfil ativo para assinatura.

### 3. Assinar o pacote `.wgt`

O `.wgt` entregue é estrutural (não assinado). Com o perfil Samsung criado (ex.: `emmanflix`), assine-o com o CLI Tizen-Core (`tz.exe`) do Baseline SDK, que re-assina o pacote existente:

```cmd
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\tizen-core\tz.exe" pack -t wgt -s emmanflix -b "C:\Users\emmanuel\cinelivre\EmmanFlix-TV-1.0.0-unsigned.wgt" -o "C:\Users\emmanuel\cinelivre\tizen\build\EmmanFlix-TV-1.0.0.wgt"
```

- Troque `emmanflix` pelo nome do perfil criado. O comando gera o `.wgt` **assinado** em `tizen\build\EmmanFlix-TV-1.0.0.wgt` (o `-unsigned` continua igual).
- Se o `tz` não achar o perfil (erro de `profiles.xml`), informe o caminho do `profiles.xml` com `-p "<caminho>"` ou deixe o perfil como ativo no Certificate Manager.
- **Alternativa pela interface:** instale no VS Code a extensão **Tizen TV** (`tizensdk.tizentv`; procure `tizentv` no Marketplace), abra a pasta `C:\Users\emmanuel\cinelivre\tizen\build\wgt` e rode na paleta de comandos **Tizen TV: Build Signed Package** — o `.wgt` assinado sai na raiz da pasta aberta. A mesma extensão tem **Tizen TV: Run Certificate Manager** e **Tizen TV: Launch Application** (configurando `tizentv.targetDeviceAddress` com o IP da TV e `tizentv.hostPCAddress` com o IP do PC).

### 4. Instalar e abrir

Com o `.wgt` assinado e a TV conectada, instale pelo `tz install` (ou, pela interface, no painel Tizen → Baseline Tools → **Device Manager**, botão direito na TV → **Install app** → escolha o `.wgt`):

```cmd
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" connect 192.168.1.50
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" devices
"%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\tizen-core\tz.exe" install -e "192.168.1.50:26101" -p "C:\Users\emmanuel\cinelivre\tizen\build\EmmanFlix-TV-1.0.0.wgt"
```

- `-e` é o **serial** da TV mostrado em `sdb devices` (normalmente `<IP da TV>:26101`); `-p` é o caminho do `.wgt` assinado.
- O comando devolve `install completed` / `cmd_ret:0` quando a TV aceita o pacote.
- Se a instalação der certo, o **EmmanFlix** aparece na lista de Apps da TV (ícone com o “E” vermelho). Nas próximas vezes, basta abrir por lá — não precisa do PC.
- Se você recompilar o app ou mudar o certificado/perfil, assine o `.wgt` de novo antes de reinstalar.

### Erros comuns de assinatura/instalação

| Mensagem | Causa e solução |
| --- | --- |
| `install failed[118, -11] Author certificate not match` | Já existe um EmmanFlix instalado na TV assinado com outro certificado de autor. Desinstale o app na TV (Apps → EmmanFlix → Desinstalar/Excluir) e instale de novo. |
| `install failed[118, -12] Invalid certificate chain` / `Check certificate error [-12]` | O certificado de distribuidor não inclui o DUID desta TV, ou o `.wgt` não foi assinado com o perfil certo. Confira o DUID (`sdb shell 0 getduid`), adicione-o ao perfil Samsung no Certificate Manager, assine de novo (`tz pack ...`) e instale. |
| `Device is not registered` / `Non trusted certificate is used` | Mesma causa: o DUID da TV não está no certificado de distribuidor. Refaça o perfil Samsung com o DUID correto e re-assine. |
| `sdb` ou `tz` não reconhecido | Chame pelo caminho completo (padrão `%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe` e `...\tizen-core\tz.exe`) ou acrescente essas pastas ao `PATH`. Se escolheu outro caminho de SDK na extensão (ou a versão instalada usar outra pasta), localize com `where /r "%USERPROFILE%" sdb.exe` e `where /r "%USERPROFILE%" tz.exe`. |
| TV não aparece em `sdb devices` / instalação não conecta | TV e PC na mesma rede; Developer mode On com o IP do PC; TV reiniciada depois de ativar; aceite o pedido de depuração na TV; rode `sdb connect <IP da TV>:26101`. |
| `tz pack` não encontra o perfil / `profiles.xml` | Confira o perfil no Certificate Manager (deixe-o ativo) ou informe o caminho do `profiles.xml` com `-p "<caminho>"`. |
| Erro de permissão para instalar apps | No painel Tizen → Baseline Tools → **Device Manager**, com a TV conectada, use **Permit to install applications** (menu de contexto; necessário principalmente em certificados com DUID antigo `1.0#`). |
| App instala mas fecha na hora / não abre | Confirme que instalou o `.wgt` assinado (não o `-unsigned`), que a TV é Tizen 2.3+ (2015+) e que o DUID do certificado é o da própria TV. |

## Primeiro uso

- O app já vem apontando para **https://emmanflix.squareweb.app** (o mesmo servidor do APK, do site e do app LG). Se o servidor estiver no ar, o catálogo carrega direto.
- Para apontar para outro servidor (por exemplo, o PC na rede local: `http://192.168.1.108:3000`): **Ajustes → Trocar servidor**, digite o endereço com o controle (use `?123` para `:` e `/`) e escolha **Concluir**. O app testa a conexão antes de salvar.
- **Ajustes → Testar conexão** mostra a versão do servidor e se a transcodificação está disponível.
- **Ajustes → Limpar dados locais** apaga Minha Lista e histórico da TV (não mexe no servidor).

## Controles do controle remoto

| Onde | Botão | Ação |
| --- | --- | --- |
| Em qualquer tela | Setas ◀ ▶ | Andam dentro da mesma fileira/grade (não pulam para outra linha nem para o cabeçalho); no fim da fileira, ▶ foca **Ver tudo** da seção |
| Em qualquer tela | Setas ▲ ▼ | Escolhem a fileira mais próxima mantendo a coluna; rolam a página quando preciso. Do topo do conteúdo, ▲ foca a aba ativa do cabeçalho e ▼ devolve ao item de onde veio |
| Em qualquer tela | OK | Ativa o botão/card focado (ignora repetição por segurar o botão) |
| Em qualquer tela | Canal ▲ / ▼ (427/428) | Rola uma tela para cima/baixo (em listas, fileiras e na grade) mantendo a coluna |
| Em qualquer tela | Voltar (10009) | Volta para a tela anterior restaurando rolagem, foco, ordenação, filtro e resultados da busca; na tela inicial (histórico vazio) abre **Sair do EmmanFlix?** |
| Teclado virtual | Setas + OK | O foco inicial já fica nas letras (`q`); **OK** digita; **?123** mostra símbolos e **ABC** volta às letras mantendo o foco no próprio botão; **Concluir** confirma, **Cancelar**/Voltar fecha sem alterar |
| Seletor de fontes | Setas + OK | Abre em **Fechar**, passa para a 1ª fonte ao carregar; ▲ sobe para os chips (Todas/Dublado/MP4/1080p), depois barra de filtro e **Fechar**; ▼ faz o caminho de volta |
| Player | **OK** (ou Espaço) | Pausa / continua |
| Player | **◀ / ▶** e Retroceder/Avançar (412/417) | Retrocede / avança 10 segundos, com OSD no topo (“−10 s · 0:42” / “+10 s · 0:42”); no HLS avisa que o seek não está disponível |
| Player | **▲ / ▼** | Abre o menu de reprodução focado em **Pausar/Continuar**; as setas navegam pelos botões e **OK** aciona |
| Player (com o menu aberto) | **Voltar** (10009) | Fecha só o menu, sem sair do player |
| Player | **Canal ▲ / ▼** (427/428) | Próximo / episódio anterior nas séries (com o menu aberto, fecha o menu e troca o episódio) |
| Player | Play (415) / Pause (19) / Play/Pause (10252) | Continua / pausa a reprodução |
| Player | Stop (413) | Fecha o player (salva o progresso e remove o torrent do servidor) |
| Player | **Voltar** (menu fechado) | Fecha o player (salva o progresso e remove o torrent do servidor) |
| Player com aviso/erro | Setas + OK | Navega e aciona os botões do aviso (ex.: Tentar via HLS (remux), Forçar transcodificação, Escolher outra fonte); Voltar ou Stop fecham o player |
| Player no fim do episódio | OK / ◀▶ | **Assistir agora** ou **Cancelar**; sem ação, o próximo episódio começa em 6 s |

As teclas de mídia e Canal do controle Samsung só chegam ao app depois de registradas no `TVInputDevice` (o app registra `MediaPlay`, `MediaPause`, `MediaPlayPause`, `MediaStop`, `MediaRewind`, `MediaFastForward`, `ChannelUp` e `ChannelDown` ao iniciar; setas, OK e Voltar funcionam sempre). O ponteiro de controle tipo mouse também funciona: o elemento sob o cursor recebe o foco e o clique ativa.

## Como funciona por dentro

- **App autocontido** em `tizen/app/` (`config.xml`, `index.html`, `icon.png`, `css/tv.css`, `js/*.js`, fontes Manrope e Barlow Condensed em `fonts/`). JavaScript em **ES5 estrito** (sem `let/const`, arrow functions, template literals, `async`, `fetch`, `?.`/`??` nem `class`) e CSS sem variáveis, grid, `gap`, `inset`, `aspect-ratio`, `clamp()` ou `position: sticky`, compatível com o Chromium antigo do Tizen 2.3 (TVs de 2015) até os modelos atuais.
- **`config.xml`:** perfil `tv-samsung`, `required_version="2.3"`, `id="EmmanFlix1.EmmanFlix"`, `package="EmmanFlix1"`, `widget id="http://emmanflix.squareweb.app/tv"`, `<access origin="*" subdomains="true"/>`, privilégios `internet` e `tv.inputdevice`, features `screen.size.all` e `network.internet`, `screen-orientation="landscape"`, `hwkey-event="enable"`, ícone `icon.png` 117×117.
- **AVPlay (`js/avplay.js`):**
  - O `<object id="emmanflixAvObject" type="application/avplayer">` é o **primeiro filho do `<body>`** (posicionado em tela cheia, transparente, sem capturar eventos), necessário para o AVPlay criar o plano de vídeo. Fora do Tizen (sem `webapis.avplay`) ele é escondido para não mostrar ícone de plugin.
  - `TV.Media.create(videoEl)` devolve o **adaptador AVPlay** com a mesma interface do `<video>` usada pelo player (`load/play/pause/currentTime/duration/paused/ended/readyState/buffered/error/volume/muted/addEventListener/removeEventListener/removeAttribute/appendChild/querySelectorAll/destroy`). Se `window.webapis.avplay` não existir, devolve o próprio `<video>` (modo navegador).
  - Sequência de abertura: `open(src)` → `setDisplayRect(0, 0, 1920, 1080)` → `setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX')` → `setListener` (os 9 callbacks: `onbufferingstart`, `onbufferingprogress`, `onbufferingcomplete`, `onstreamcompleted`, `oncurrentplaytime`, `onerror`, `onevent`, `onsubtitlechange`, `ondrmevent`) → `prepareAsync` → `play`. O adaptador controla a máquina de estados (NONE → IDLE → READY → PLAYING → PAUSED) e só chama `stop()`/`close()` quando há sessão aberta; cada sessão tem geração própria para ignorar callbacks atrasados.
  - **Seek:** `seekTo(ms)` é serializado (um por vez, adiado 30 ms, timeout de 10 s); falha de seek não é fatal — o player volta a ler `getCurrentTime()` real. `duration` fica `NaN` em `.m3u8` (HLS ao vivo/janela deslizante) e no direto é lida do container.
  - **Fim/erro:** `onstreamcompleted` e `onerror` fecham a sessão AVPlay (stop + close + gerações + `setTransparent(false)`) antes de avisar o player, preservando tempo/duração para o player decidir entre concluir, cair para HLS ou mostrar “Reprodução interrompida”.
  - **Transparência:** com o AVPlay ativo, `<html>` recebe a classe `av-player-on`; `html/body/.player` ficam transparentes, `#app` fica invisível e o `<video>` fica oculto. O plano de vídeo da TV aparece atrás da camada web, e só o overlay de legendas e o OSD/menu ficam visíveis por cima. Ao fechar o player, a classe é removida e a interface volta ao normal.
- **Player (`js/player.js`):** mesma lógica do app LG (fontes, torrent, retomada, progresso, episódios, picker), adaptada para o adaptador AVPlay e para as teclas Samsung. O arquivo `direct` só é usado para contêineres que o AVPlay toca (MP4/MKV); `.avi`/`.ts`/`.wmv` etc. vão direto para HLS remux. Legendas no modo AVPlay são um overlay DOM (`.player-subs`/`#playerSubs`) com parser WebVTT próprio (`parseVtt`, remoção de tags como `<i>`, decodificação de entidades e escape antes de inserir), e não `<track>`/Blob.
- **Navegação espacial (`js/nav.js`):** foco por classe `.focused`, geometria `getBoundingClientRect()`, pilha de camadas (app → overlays → teclado → picker → player), rolagem suave; teclas `37/38/39/40` (setas), `13` (OK), `10009` (Voltar), `427/428` (Canal ▲/▼), `415/19/10252/413` (mídia) e `412/417` (Retroceder/Avançar). Toasts, diálogos, teclado virtual, hero, fileiras, grade de 7 colunas, filtros, “Carregar mais” e restauração de estado ao voltar são os mesmos do app LG.
- **Comunicação por XHR + CORS** com o servidor EmmanFlix (`/api/manifests`, `/api/catalog`, `/api/meta`, `/api/search`, `/api/stream`, `/api/certification`, `/api/translate`, `/api/torrent`, `/api/torrent/:hash/stream/:idx`, `/api/torrent/:hash/hls/:idx/...`, `/api/torrent/:hash/subs/:idx.vtt`). O `server.js` responde `Access-Control-Allow-Origin: *` em `/api/*` e trata `OPTIONS` com `204`.
- **Torrents e ffmpeg rodam no servidor**, não na TV: o app envia `POST /api/torrent` com `infoHash`, `fileIdx` e trackers, consulta `GET /api/torrent/:hash` durante a preparação e depois periodicamente; no HLS o player avisa `control` pause/resume (estendendo o timeout de sessão ociosa do servidor de 2 min para 20 min) e usa o token `t=` gerado pelo servidor em cada requisição de playlist/segmento/legenda. Ao fechar o player (ou trocar de episódio/fonte), chama `DELETE /api/torrent/:hash`.
- **Legendas:** o app lista os `.srt/.vtt` do torrent, ordena por prioridade (pt-BR, pt, en…), baixa só a faixa escolhida via XHR (`/api/torrent/:hash/subs/:idx.vtt`, convertida para WebVTT pelo servidor) e a desenha no overlay; a primeira faixa é ligada automaticamente se for `pt`/`pt-BR`. Trocar a legenda pelo menu (“Legendas”) cicla entre as faixas e “desligada”, atualizando o rótulo.
- **Progresso:** salvo a cada 5 s, ao pausar, ao fechar o player e ao terminar, nas chaves `movie:tt...` / `series:tt...:T:E` de `cl.progress.v1`. A retomada automática só acontece no modo direto (no HLS a duração é a da janela, não a do arquivo). No HLS, progresso parcial não é gravado; apenas o término confirmado pelo servidor salva `finished: true` com `duration: 0`.

## Limitações e recomendações

- **Ferramentas atuais:** o app foi feito para o **Tizen SDK atual** (extensões de IDE — VS Code Extension for Tizen ou Visual Studio Tools for Tizen — que instalam e compartilham o **Baseline SDK**); o **Tizen Studio antigo (Eclipse) está obsoleto e não deve ser instalado nem usado**.
- **Validação sem TV física:** o app **não foi testado em uma TV Samsung real** (não havia TV, conta Samsung, certificado nem Tizen SDK/CLI neste PC). O que foi validado localmente: sintaxe/ES5 e CSS (varredura automática), integridade do pacote `.wgt` (o empacotador lê o zip de volta e compara todos os arquivos) e uma suíte E2E no Edge headless 1920×1080 com **mock do `webapis.avplay`/`tizen`** e API simulada (71/71 verificações, zero exceções). O comportamento real do AVPlay, a transparência da camada de vídeo, o HLS e as teclas do controle na TV precisam ser confirmados na instalação — por isso esta documentação traz o passo a passo de assinatura/instalação e a solução de problemas.
- **Pacote não assinado:** o `.wgt` entregue **não instala sozinho**; é obrigatório assinar com certificado Samsung vinculado ao DUID da TV (seção “Como instalar na TV”). Sem isso, a TV recusa o pacote.
- **Tizen 2.3+ (TVs Samsung 2015 em diante):** o app usa ES5 estrito e CSS conservador para rodar do Tizen 2.3 aos modelos atuais. TVs muito antigas (Orsay/Smart Hub, anteriores ao Tizen) não são suportadas.
- **A TV precisa de internet** e de acesso ao servidor configurado; o app não baixa vídeos para assistir offline.
- **Codecs:** o AVPlay toca MP4 e **MKV H.264/HEVC/AAC/AC3** com boa compatibilidade; codecs exóticos (AV1, VC-1, áudio DTS/TrueHD em TVs antigas) ou contêineres como AVI/WMV caem no HLS remux; se ainda assim falhar, a transcodificação H.264/AAC no servidor resolve. A Square Cloud tem 1 vCPU: transcode ao vivo funciona, mas fontes 4K pesadas podem engasgar — prefira 720p/1080p H.264 com bastante seeds.
- **Busca de tempo (setas ◀ ▶) no HLS:** a playlist é ao vivo/janela deslizante, então seek arbitrário não está disponível nesse modo (o app avisa com um toast). No modo direto (incluindo MKV) o seek pelo AVPlay funciona normalmente.
- **Legendas:** só as faixas `.srt/.vtt` **externas** do torrent aparecem; legendas embutidas em MKV não são extraídas. No Tizen a legenda é um overlay HTML (não usa o renderizador de legendas do AVPlay), então o estilo é o do app (branco com sombra/contorno, parte inferior central, oculta quando o menu/OSD está aberto).
- **Tela sensível ao toque/ponteiro:** o app foi desenhado para o controle remoto (D-pad); o ponteiro tipo mouse funciona como bônus.
- O app não faz login; quem tiver acesso à TV usa a mesma Minha Lista/progresso da TV.
- O WGT **não** inclui o servidor nem ffmpeg; é só o cliente para TV.

## Solução de problemas

| Sintoma | O que verificar |
| --- | --- |
| “Sem conexão com o servidor do EmmanFlix” na abertura | Internet da TV; servidor em Ajustes (o padrão é `https://emmanflix.squareweb.app`); se apontou para o PC, use o IP da rede (`http://192.168.1.108:3000`) e libere a porta 3000 no firewall do Windows. |
| TV não aceita o `.wgt` / erro de certificado | O arquivo precisa estar assinado (`[118, -11]` = desinstale o app antigo e reinstale; `[118, -12]` = DUID da TV fora do certificado de distribuidor ou perfil errado). Refaça o perfil/assinatura com o Certificate Manager + `tz pack` e reinstale. |
| `sdb connect` não conecta | TV e PC na mesma rede? Developer mode ativo com o **IP do PC** correto? TV reiniciada depois de ativar? Aceitou o pedido de permissão de depuração na TV? Use `sdb connect <IP da TV>:26101`. |
| `tz install` não acha o dispositivo | Confira o serial em `sdb devices` e use-o em `-e` (formato `<IP>:26101`); rode `sdb connect <IP da TV>:26101` de novo; se a TV recusar permissão, use **Permit to install applications** no Device Manager. |
| App aparece na lista mas não abre | Confirme que instalou o `.wgt` assinado (não o `-unsigned`) e que a TV é Tizen 2.3+; se persistir, desinstale e reinstale o `.wgt` assinado. |
| Tela preta com áudio ou só aparece o OSD | Codec incompatível com o AVPlay: use **Forçar transcodificação (H.264)** ou escolha fonte MP4/H.264 com mais seeds. Se o vídeo aparece mas a interface não some, relate o modelo da TV e o firmware. |
| MKV não carrega / “Reprodução interrompida” cedo | O fim prematuro não é marcado como concluído: no direto o app cai sozinho para HLS remux; no HLS use **Forçar transcodificação (H.264)**, **Tentar novamente** ou outra fonte. |
| “Formato … não suportado” / HLS não inicia | O servidor está sem ffmpeg. Rode `npm.cmd install` no projeto (baixa o `ffmpeg-static`) ou use uma fonte MP4/MKV direta. |
| Teclas de mídia/Canal não fazem nada | O registro no `TVInputDevice` falhou ou o modelo não entrega a tecla; setas, OK, Voltar e o menu (▲/▼) continuam funcionando. |
| Player fecha sozinho ou fonte some | O torrent foi removido do servidor por inatividade (30 min sem uso) ou erro de peers; escolha a fonte novamente. |
| “Legenda: indisponível” | O `.srt` não pôde ser baixado (arquivo muito grande, peers lentos); tente outra faixa ou fonte. |
| Continuar assistindo não retoma | Retomada só no modo direto; no HLS (remux/transcode) o episódio começa do início, e o progresso parcial desse modo não é gravado. |
| Dados da TV sumiram | “Limpar dados locais” em Ajustes ou limpeza de dados do app pela TV — Minha Lista/progresso são locais. |

## Recompilar o pacote

```powershell
cd C:\Users\emmanuel\cinelivre
node tizen\package-tv.mjs
```

O script `tizen/package-tv.mjs` (Node puro, sem dependências) lê `tizen/app/config.xml`, valida pacote/app ID (`EmmanFlix1` / `EmmanFlix1.EmmanFlix`), versão, perfil `tv-samsung`, `<content>`/`<icon>`, ícone 117×117, privilégios e `<access origin="*">`, exige o `<object>`/`$WEBAPIS/webapis/webapis.js` e `js/avplay.js` no `index.html`, proíbe scripts remotos, monta um **zip determinístico** (`config.xml` e `index.html` primeiro, deflate/store, CRC32, UTF-8), **lê o zip de volta e compara byte a byte com `tizen/app/`**, gera `tizen/build/EmmanFlix-TV-<versao>-unsigned.wgt`, monta `tizen/build/wgt/` para assinar e copia o `.wgt` para a raiz do projeto (`EmmanFlix-TV-<versao>-unsigned.wgt` e `EmmanFlix-TV-unsigned.wgt`) e para a Área de Trabalho. Use `--no-copy` para não copiar.

- Para mudar a versão, altere `version="x.y.z"` no `<widget>` de `tizen/app/config.xml` (e `TV.APP_VERSION` em `tizen/app/js/util.js`, se quiser o mesmo número na tela de Ajustes) e rode o script de novo; o nome do arquivo acompanha a versão.
- O ícone `tizen/app/icon.png` (117×117) pode ser regerado com `powershell -NoProfile -ExecutionPolicy Bypass -File tizen\tools\make-icons.ps1` (System.Drawing).
- Depois de recompilar, assine o `.wgt` de novo (com `tz pack -t wgt -s <perfil> -b "C:\Users\emmanuel\cinelivre\EmmanFlix-TV-<versao>-unsigned.wgt" -o "C:\Users\emmanuel\cinelivre\tizen\build\EmmanFlix-TV-<versao>.wgt"` ou pela interface, com **Tizen TV: Build Signed Package** na pasta `tizen\build\wgt`) antes de instalar na TV.

## Estrutura do app

```
tizen/
  package-tv.mjs            empacotador .wgt (zip determinístico) com validação e verificação
  tools/make-icons.ps1      gera o icon.png 117x117 (e ícones auxiliares)
  app/
    config.xml              metadados Tizen (EmmanFlix1.EmmanFlix, perfil tv-samsung)
    index.html              casca do app + <object type="application/avplayer"> + ordem dos scripts
    icon.png                ícone 117x117
    css/tv.css              visual do app + regras av-player-on e .player-subs
    fonts/                  Manrope 400/600/700/800 (.woff) e Barlow Condensed 700/800 (.woff2)
    js/
      util.js               utilidades ES5 (escape, DOM, extend variádico, tempo, bytes)
      avplay.js             adaptador AVPlay (webapis.avplay) + fallback <video> + TV.Media
      api.js                XHR, CORS, validação de servidor, Minha Lista/progresso, streams e legendas
      nav.js                navegação espacial, camadas, foco, rolagem e teclas Samsung/Tizen
      ui.js                 ícones SVG, toasts, cards, estados vazios/erro, confirmação e teclado virtual
      player.js             player em tela cheia (AVPlay, HLS/direto, fallback, validação de fim, legenda overlay, episódios)
      picker.js             seletor de fontes com score, chips e filtro por teclado
      views-home.js         Início
      views-catalog.js      Filmes e Séries
      views-detail.js       Detalhes, temporadas/episódios e semelhantes
      views-search.js       Pesquisa
      views-library.js      Minha Lista
      views-settings.js     Ajustes
      app.js                boot, rotas, histórico, cabeçalho, delegação de cliques e saída Tizen
```

## Testes realizados nesta entrega

- **Sintaxe e compatibilidade:** `node --check` nos 14 arquivos JS (todos OK) e varredura automática `scan-es5-tizen.mjs` em `tizen/app` → `issues=0 jsFiles=14 cssBytes=47099` (sem sintaxe ES6+, sem CSS moderno incompatível com o Chromium antigo do Tizen 2.3).
- **Pacote:** `node tizen/package-tv.mjs` → `tizen/build/EmmanFlix-TV-1.0.0-unsigned.wgt`, 24 arquivos, 203.212 bytes, SHA-256 `55EA8D1F6B7806702B373C0F5175B709E9CC362C29E030CAD8274575F8BE9302`; validação do `config.xml`, leitura de volta do zip e comparação de todos os arquivos com `tizen/app/` aprovadas; cópias geradas na raiz e na Área de Trabalho.
- **E2E Tizen (Edge headless 1920×1080, CDP): 71/71 verificações, zero exceções.** Ambiente: servidor estático na porta 3987 com stub de `$WEBAPIS/webapis/webapis.js` e API simulada na porta 3988 (CORS, catálogo, metadados, torrent, HLS, legendas VTT, `control`/status), mock de `webapis.avplay` e `tizen` injetado antes do app com **validação estrita da máquina de estados do AVPlay** (nenhuma chamada em estado inválido em toda a suíte). Cobertura:
  - **Boot/shell:** stub `webapis` carregado, `TV.Media.available()` verdadeiro, versão 1.0.0, home com cards do catálogo, `<object type="application/avplayer">` primeiro filho do `<body>` e visível no Tizen, fundo normal do body antes do player.
  - **Teclas Tizen:** registro em lote (`registerKeyBatch`) das 8 teclas de mídia/Canal; códigos `KEYS` (Voltar 10009, Canal 427/428, Play 415, Pause 19, Play/Pause 10252, Stop 413); tecla 427 chega ao app e é tratada; abrir card → detalhes; 10009 volta à home.
  - **MKV direto no AVPlay:** abertura de `/api/torrent/<hash>/stream/0`; sequência `open → setDisplayRect(0,0,1920,1080) → setDisplayMethod(LETTER_BOX) → setListener → prepareAsync → play`; os 9 callbacks registrados; zero chamadas inválidas; `html.av-player-on` com html/body/.player transparentes, `#app` invisível e `<video>` oculto; badge “Direto” e duração 30:00; `oncurrentplaytime` dispara `playing` e some o status; legenda pt-BR baixada de `/subs/1.vtt` e desenhada no overlay HTML sem criar `<track>`; legenda some entre cues; cue com `<i>` e `&`/entidades é limpo/escapado; pausa e retomada com OK; ◀/▶ e 412/417 buscam ∓10 s com OSD e tempo; `seekTo` rejeitado não é fatal (volta ao tempo real, sem erro); 10252/19/415 controlam pausa/play.
  - **Menu e OSD:** ▼ abre o menu focado em Pausar/Continuar; Legendas desliga/religa a faixa atualizando o badge; 10009 com o menu aberto fecha só o menu sem stop/close; overlay de legenda oculta com menu aberto e volta ao tempo atual ao fechar; buffering “soft” (`onbufferingstart` → “Carregando…” após 900 ms; `onbufferingcomplete` + playtime recuperam).
  - **Fim do filme (direto):** `onstreamcompleted` com EOF confirmado fecha o AVPlay (stop+close) antes do fim; tela “Fim do filme” com botão Voltar e camada web restaurada (classe removida, `#app` visível, fundo do player de volta); progresso `finished: true` com `currentTime/duration` 1800; tecla Stop (413) fecha o player e remove o torrent no servidor.
  - **HLS remux (`.avi`):** cai direto em `/hls/0/index.m3u8?mode=remux&t=tv...` com badge “HLS (remux)” e duração `--:--`; ◀/▶ não chamam `seekTo` e mostram o aviso de busca indisponível; `/control` recebe `resume` inicial, `pause` e `resume` com token/modo corretos via POST; `onstreamcompleted` sem EOF do servidor para o AVPlay e mostra “Reprodução interrompida” (não conclui) com ações **Forçar transcodificação (H.264) / Tentar novamente / Escolher outra fonte**; a ação primária abre `mode=transcode` no AVPlay; fim confirmado mostra “Fim do filme” e salva `finished: true` com `duration: 0`; a sessão encerra o AVPlay exatamente uma vez (stop+close); 10009 na tela de fim fecha o player sem stop/close extra.
  - **Fallbacks:** erro do AVPlay no direto fecha a sessão (stop+close antes do novo play) e reabre sozinho em HLS remux com toast; falha no `prepareAsync` também cai no HLS remux sem tela de erro; Stop fecha o player em HLS.
  - **Série e episódios:** título “Serie Teste · T01 E01 · Piloto”; Canal ▼ no primeiro episódio só avisa (não fecha); Canal ▲ fecha o player e abre o picker do próximo episódio (T01 E02) com foco na fonte; o picker pede `/api/stream` do episódio 2; torrent antigo é removido ao trocar; OK no picker toca o episódio 2 no AVPlay; fim do último episódio mostra “Você terminou esta série!” e salva `finished`; volta à home sem overlays.
  - **Saída:** 10009 na raiz abre “Sair do EmmanFlix?” com foco em Cancelar; Cancelar não encerra; seta direita + OK em Sair chama `tizen.application.getCurrentApplication().exit()`.
  - **Sem AVPlay (`?noav=1`):** `TV.Media.available()` falso, `create()` devolve o próprio `<video>`, `<object>` fica com `display: none`; o player usa `<video>` visível, sem `av-player-on` e com body escuro normal; fecha normalmente.
- **Pendente:** assinatura com certificado Samsung, instalação e uso em **TV Samsung física** — não havia TV, conta Samsung, certificado nem Tizen SDK/CLI neste PC. O AVPlay real (decodificação, transparência do plano de vídeo, HLS e teclas do controle) só pode ser confirmado na TV; o código segue as APIs documentadas do Tizen/AVPlay (`webapis.avplay`, `tizen.tvinputdevice`, `tizen.application`) e foi validado com mock fiel à máquina de estados.
