# EmmanFlix TV — aplicativo para TVs LG webOS

App próprio para TV (pacote `com.emmanflix.tv`, versão `1.0.3`), instalado como `.ipk` via modo desenvolvedor da LG. Interface 100% local (sem CDN, sem o site moderno embutido): telas de Início, Filmes, Séries, Pesquisa com teclado virtual, Minha Lista, Detalhes com temporadas/episódios, Ajustes e player em tela cheia com navegação espacial pelo controle remoto. A versão **1.0.3** é dedicada à navegação pelo controle: setas dentro da fileira/grade sem pular linha, cabeçalho fixo alcançável pelo ▲, Canal ▲/▼ como página, restauração de foco/rolagem/filtros ao voltar, teclado com foco nas letras, seletor de fontes navegável (fontes → chips → filtro → Fechar) e player com menu de reprodução no ▲/▼.

## Arquivo pronto

| Onde | Arquivo |
| --- | --- |
| Área de Trabalho | `C:\Users\emmanuel\Desktop\EmmanFlix-TV.ipk` |
| Raiz do projeto (cópia) | `C:\Users\emmanuel\cinelivre\EmmanFlix-TV.ipk` |
| Nome original do pacote | `C:\Users\emmanuel\cinelivre\com.emmanflix.tv_1.0.3_all.ipk` |
| Saída do empacotador | `C:\Users\emmanuel\cinelivre\webos\build\com.emmanflix.tv_1.0.3_all.ipk` |

O `.ipk` tem cerca de 670 KB (fontes e imagens incluídas), arquitetura `all` (serve para qualquer TV LG webOS 3.0 ou mais nova) e não depende de nenhum outro arquivo além do servidor EmmanFlix acessível pela internet. SHA-256 da 1.0.3: `98CD9602A9DAB43CE8FC96CF25E56A1875C28F01EA23DBC1AF39A40C7A28A03F`.

## O que o app faz

- **Início:** destaque (hero) com sinopse traduzida, nota, duração e gêneros; **Continuar assistindo em primeiro** (logo abaixo do hero, com foco inicial no primeiro título em andamento, quando existe) e depois as fileiras Em alta, Lançamentos, Filmes populares, Séries populares, Mais bem avaliados e Recomendados.
- **Filmes / Séries:** **Continuar assistindo no topo** (filtrando filmes ou séries em andamento daquele tipo) e grade de 7 colunas em 1080p com Populares, Lançamentos e Mais bem avaliados; filtro por gênero ou por ano; **Carregar mais**.
- **Pesquisa:** campo de busca + teclado virtual próprio (letras, números, `?123` para símbolos, Espaço, Apagar, Limpar, Cancelar, Concluir) e abas Todos / Filmes / Séries.
- **Minha Lista:** Continuar assistindo (com barra de progresso, Assistir e Remover) e títulos salvos.
- **Detalhes:** backdrop, pôster, título, ano, nota IMDb, duração, classificação indicativa (ClassInd), gêneros clicáveis, sinopse em pt-BR, créditos, Minha Lista, temporadas e episódios com progresso/visto e semelhantes.
- **Seletor de fontes:** mesmos dados do site (parse, pontuação e filtros Todas / Dublado-PT / MP4 direto / 1080p), busca por teclado, selos (PT, direto, MKV, seeds, tamanho) e legenda por arquivo.
- **Ajustes:** trocar o servidor (com teclado e teste de conexão), testar conexão, limpar dados locais, versão do app e do servidor, disponibilidade de transcodificação.
- **Player em tela cheia:** reprodução de links diretos e de torrents pelo servidor; legendas `.srt/.vtt` externas do torrent carregadas por XHR e exibidas como WebVTT via `Blob`; legenda em português ligada automaticamente quando o torrent tem uma faixa `pt`/`pt-BR`; **menu de reprodução no ▲/▼** (Pausar/Continuar, Voltar 10 s, Avançar 10 s, Legendas — alterna e atualiza o rótulo, Episódio anterior/Próximo episódio nas séries, Trocar fonte, Sair do player); Back fecha só o menu quando ele está aberto; Canal ▲/▼ vai para o próximo/episódio anterior; teclas de mídia Play/Pause (19/415) e Retroceder/Avançar (412/417); OSD rápido (“+10 s · 0:42”); retomada de onde parou (no modo direto), salvamento de progresso e contagem regressiva de 6 s para o próximo episódio.
- **Minha Lista e progresso** ficam guardados apenas na TV (`localStorage`), nas mesmas chaves do site e do app Android: `cl.list.v1`, `cl.progress.v1` e `cl.tv.server.v1`.

## Como instalar na TV (modo desenvolvedor LG)

Não é necessário root nem Homebrew. O caminho oficial é o **Developer Mode** da LG + a CLI webOS em um PC na mesma rede Wi-Fi da TV.

### 1. Preparar a TV

1. Crie uma conta gratuita de desenvolvedor em <https://developer.lge.com> (ou use a que já tiver).
2. Na TV, abra a **LG Content Store** e instale o aplicativo **Developer Mode**.
3. Abra o **Developer Mode**, faça login com a conta de desenvolvedor, ligue a chave **Developer Mode** e defina uma **passphrase** (anote; ex.: `emmanflix`).
4. Aceite a reinicialização da TV (ela pede para reiniciar ao ativar).
5. Anote o **IP da TV**: Configurações → Rede → Wi-Fi (ou Cabo) → Avançado → endereço IP (ex.: `192.168.1.50`). O PC e a TV precisam estar na mesma rede.

> O modo desenvolvedor tem prazo (a própria TV mostra o tempo restante no app Developer Mode). Se expirar, reabra o app, reative o modo e, se o app sumir da lista, reinstale o `.ipk`. Não desligue o modo enquanto quiser usar o app.

### 2. Preparar o PC (uma vez só)

Requisitos: Node.js 18 ou mais novo e acesso à internet. No PowerShell:

```powershell
npm.cmd install -g @webos-tools/cli
```

Isso instala os comandos `ares-setup-device`, `ares-novacom`, `ares-install`, `ares-launch` e `ares-inspect`. Em alguns PCs é preciso acrescentar a pasta global do npm ao `PATH` (o instalador mostra o aviso); se o comando `ares-install` não for reconhecido, feche e abra o PowerShell de novo.

### 3. Parear o PC com a TV

```powershell
ares-setup-device
```

No menu interativo: escolha **add**, nome `tv`, informe o IP da TV, porta `9922` e a passphrase definida no Developer Mode. (Ou, direto: `ares-setup-device -a tv -i "host=192.168.1.50" -i "port=9922" -i "passphrase=emmanflix"`, trocando IP e passphrase.)

Depois pegue a chave SSH da TV (aceite o pedido de confirmação; ele pode pedir a passphrase):

```powershell
ares-novacom --device tv --getkey
```

### 4. Instalar e abrir

```powershell
ares-install --device tv "C:\Users\emmanuel\Desktop\EmmanFlix-TV.ipk"
ares-launch --device tv com.emmanflix.tv
```

Se a instalação der certo, o **EmmanFlix** aparece na lista de apps da TV (seção de apps instalados/desenvolvedor ou "Recentes") com o ícone vermelho com o "E". Nas próximas vezes, basta abrir por lá — não precisa do PC.

Se `ares-install` reclamar de conexão, confira: IP da TV mudou? TV e PC na mesma rede? Developer Mode ativo e com o mesmo passphrase? Firewall do Windows permitindo a rede privada? Refaça o `ares-setup-device` (remova o dispositivo e adicione de novo) e o `--getkey`.

### Alternativa por USB (após instalar)

Com a CLI instalada, `ares-install --device tv "EmmanFlix-TV.ipk"` também funciona com o arquivo em qualquer pasta; copiar o `.ipk` para um pendrive não instala sozinho (a TV não abre `.ipk` pelo gerenciador de arquivos). Para instalar direto do pendrive seria preciso o Homebrew Channel (root); não é necessário para o uso normal.

## Primeiro uso

- O app já vem apontando para **https://emmanflix.squareweb.app** (o mesmo servidor do APK e do site). Se o servidor já estiver atualizado (versão 1.2.0 com o CORS desta entrega), o catálogo carrega direto.
- Para apontar para outro servidor (por exemplo, o seu PC na rede local: `http://192.168.1.108:3000`): **Ajustes → Trocar servidor**, digite o endereço com o controle (use `?123` para `:` e `/`) e escolha **Concluir**. O app testa a conexão antes de salvar.
- **Ajustes → Testar conexão** mostra a versão do servidor e se a transcodificação está disponível.
- **Ajustes → Limpar dados locais** apaga Minha Lista e histórico da TV (não mexe no servidor).

## Controles do controle remoto

| Onde | Botão | Ação |
| --- | --- | --- |
| Em qualquer tela | Setas ◀ ▶ | Andam dentro da mesma fileira/grade (não pulam para outra linha nem para o cabeçalho); no fim da fileira, ▶ foca **Ver tudo** da seção |
| Em qualquer tela | Setas ▲ ▼ | Escolhem a fileira mais próxima mantendo a coluna; rolam a página quando preciso. Do topo do conteúdo, ▲ foca a aba ativa do cabeçalho e ▼ devolve ao item de onde veio |
| Em qualquer tela | OK | Ativa o botão/card focado (ignora repetição por segurar o botão) |
| Em qualquer tela | Canal ▲ / ▼ | Rola uma tela para cima/baixo (em listas, fileiras e na grade) mantendo a coluna |
| Em qualquer tela | Voltar | Volta para a tela anterior restaurando rolagem, foco, ordenação, filtro e resultados da busca; na tela inicial (histórico vazio) abre **Sair do EmmanFlix?** |
| Teclado virtual | Setas + OK | O foco inicial já fica nas letras (`q`); **OK** digita; **?123** mostra símbolos e **ABC** volta às letras mantendo o foco no próprio botão; **Concluir** confirma, **Cancelar**/Voltar fecha sem alterar |
| Seletor de fontes | Setas + OK | Abre em **Fechar**, passa para a 1ª fonte ao carregar; ▲ sobe para os chips (Todas/Dublado/MP4/1080p), depois barra de filtro e **Fechar**; ▼ faz o caminho de volta |
| Player | **OK** (ou Espaço) | Pausa / continua |
| Player | **◀ / ▶** e teclas Retroceder/Avançar (412/417) | Retrocede / avança 10 segundos, com OSD no topo (“−10 s · 0:42” / “+10 s · 0:42”); no HLS avisa que o seek não está disponível |
| Player | **▲ / ▼** | Abre o menu de reprodução focado em **Pausar/Continuar**; as setas navegam pelos botões e **OK** aciona |
| Player (com o menu aberto) | **Voltar** | Fecha só o menu, sem sair do player |
| Player | **Canal ▲ / ▼** | Próximo / episódio anterior nas séries (com o menu aberto, fecha o menu e troca o episódio) |
| Player | Teclas Play/Pause (19/415) | Continua / pausa a reprodução |
| Player | **Voltar** (menu fechado) | Fecha o player (salva o progresso e remove o torrent do servidor) |
| Player com aviso/erro | Setas + OK | Navega e aciona os botões do aviso (ex.: Tentar via HLS (remux), Forçar transcodificação, Escolher outra fonte); Voltar fecha o player |
| Player no fim do episódio | OK / ◀▶ | **Assistir agora** ou **Cancelar**; sem ação, o próximo episódio começa em 6 s |

O ponteiro do Magic Remote (mouse) também funciona: o elemento sob o cursor recebe o foco e o clique ativa.

## Como funciona por dentro

- **App autocontido** em `webos/app/` (`index.html`, `css/tv.css`, `js/*.js`, fontes Manrope e Barlow Condensed em `fonts/`, ícones e splash em PNG). JavaScript em ES5 (sem `let/const`, arrow functions, template literals, `async`, `fetch`, `?.`/`??` nem `class`) e CSS sem variáveis, grid, `gap`, `inset`, `aspect-ratio`, `clamp()` ou `position: sticky` — compatível com webOS 3.x (Chromium 38) até as versões atuais.
- **Navegação espacial própria** (`js/nav.js`): foco por classe `.focused`, geometria `getBoundingClientRect()`, pilha de camadas (app → overlays → teclado → player), rolagem suave e teclas 37/38/39/40 (setas), 13 (OK), 461 (Voltar), 27 (Esc), 33/34 (Canal ▲/▼). ◀▶ só andam dentro da mesma fileira (sobreposição vertical ≥ 50%) e nunca cruzam cabeçalho ↔ conteúdo; ▲▼ usam coordenadas de documento (o cabeçalho fixo não rouba o foco), primeiro a fileira mais próxima e depois o item mais alinhado à coluna; o “Ver tudo” da seção é alcançável pelo ▶ no último cartão; camadas fixas (overlay/player/teclado) não rolam a página; a roda do Magic Remote rola fileiras horizontais até o limite e depois devolve a rolagem à página. Início, Filmes/Séries, Pesquisa, Minha Lista e Detalhes guardam estado em memória ao sair e o restauram quando o `Voltar` retorna (rolagem, foco, ordenação, filtro, itens já carregados e resultados da busca, sem refazer chamadas).
- **Comunicação por XHR + CORS** com o servidor EmmanFlix (`/api/manifests`, `/api/catalog`, `/api/meta`, `/api/search`, `/api/stream`, `/api/certification`, `/api/translate`, `/api/torrent`, `/api/torrent/:hash/stream/:idx` e `/api/torrent/:hash/hls/:idx/...`). O `server.js` desta entrega responde `Access-Control-Allow-Origin: *` em `/api/*` e trata `OPTIONS` com `204`, então o app pode rodar em qualquer origem (na TV o app é servido de um esquema local, por isso o CORS é obrigatório).
- **Torrents e ffmpeg rodam no servidor**, não na TV: o app envia `POST /api/torrent` com `infoHash`, `fileIdx` e trackers, consulta `GET /api/torrent/:hash` a cada 1,2 s (até os metadados chegarem) e depois a cada 3 s, e reproduz de duas formas:
  - **Modo direto** (`GET /api/torrent/:hash/stream/:idx`, com `Range`/`Content-Length`): `.mp4/.m4v/.webm/.mov/.ogv` e também **`.mkv`** — o pipeline nativo do webOS decodifica Matroska (H.264/HEVC/AAC/AC3) diretamente, sem conversão no servidor, com seek por Range.
  - **HLS nativo da TV** (`GET /api/torrent/:hash/hls/:idx/index.m3u8?mode=remux|transcode&t=<token>`): para formatos que o direto não abre (`.avi`, `.ts`, `.wmv`…) e como fallback automático quando o direto falha. O servidor gera segmentos MPEG-TS (`segNNNNN.ts`, ~2 s) com o ffmpeg: `mode=remux` copia o vídeo (`-c:v copy`) e converte o áudio para AAC; `mode=transcode` converte tudo para H.264/AAC com keyframes a cada 2 s. A playlist é uma janela deslizante (`hls_list_size 6`, `delete_segments`) e o avanço do ffmpeg é limitado por backpressure + um portão de segmentos (no máximo 2 à frente do último segmento pedido pelo player), então a pasta temporária e o buffer ficam pequenos mesmo em filmes longos. Pausar não perde o ponto: o ffmpeg fica retido pelo portão e o player avisa `control` pause/resume, estendendo o timeout de sessão ociosa de 2 min para 20 min.
  - O antigo MP4 fragmentado por pipe (`?mode=remux`/`?mode=transcode` na rota `/stream`) continua existindo para **navegadores e Android WebView**, que o pedem explicitamente; o player da TV não usa mais esse formato porque o webOS travava após alguns segundos.
  - Botões: no erro do direto, **Tentar via HLS (remux)** e **Forçar transcodificação (H.264)**; no erro do HLS remux, **Forçar transcodificação (H.264)**. O fallback direto → HLS remux também é automático e acontece uma única vez por fonte.
- **Fim do vídeo validado (importante para MKV):** o evento `ended` do `<video>` não é mais aceito sozinho. No modo direto ele só conclui quando a posição está perto da duração real **e** o servidor confirma `streamFinished` (o `Range` chegou ao EOF do arquivo); no HLS só quando o servidor confirma que o ffmpeg terminou o arquivo sem erro (playlist com `EXT-X-ENDLIST`). Um `ended` prematuro — o sintoma de “carrega segundos e diz que o filme/episódio terminou” — não marca nada como concluído: no direto tenta HLS automaticamente; no HLS mostra a tela **“Reprodução interrompida”** com nova tentativa/transcode/outra fonte.
- **Legendas:** o app lista os `.srt/.vtt` do torrent, ordena por prioridade (pt-BR, pt, en…), baixa só a faixa escolhida via XHR (`/api/torrent/:hash/subs/:idx.vtt`), injeta `line:80%` para não cobrir a barra de controles e cria um `<track>` com `Blob URL`. A primeira faixa é ligada automaticamente se for `pt`/`pt-BR`.
- **Progresso:** salvo a cada 5 s, ao pausar, ao fechar o player e ao terminar, nas chaves `movie:tt...`, `series:tt...:T:E` de `cl.progress.v1`. A retomada automática só acontece no modo direto (no HLS a duração é a da janela ao vivo, não a do arquivo). No HLS, progresso parcial não é gravado; apenas o término confirmado pelo servidor salva `finished: true` (com `duration: 0`, para não poluir “Continuar assistindo”).
- **Ao fechar o player** (Voltar, erro ou troca de episódio), o app chama `DELETE /api/torrent/:hash`; o servidor encerra as sessões HLS (mata o ffmpeg e remove a pasta temporária) e destrói o torrent.

## Limitações e recomendações

- **TV física:** a versão 1.0.2 foi instalada e aberta na TV LG pelo modo desenvolvedor (CLI `ares`). A 1.0.3 foi validada no Edge headless em 1920×1080 com mock de API e vídeo MP4 local (79 verificações de navegação, zero exceções) e o `.ipk` já está pronto na Área de Trabalho; a instalação na TV ficou pendente porque a TV não respondia na rede (`192.168.1.111:9922` deu timeout/host inacessível) no momento do empacotamento. O código segue as restrições de compatibilidade do webOS 3.x+.
- **A TV precisa de internet** e de acesso ao servidor configurado; o app não baixa vídeos para assistir offline.
- **Codecs:** o player usa o `<video>` nativo da TV. MP4 e **MKV H.264/HEVC/AAC/AC3 costumam tocar direto** no pipeline do webOS; codecs exóticos (AV1, VC-1, áudio DTS/TrueHD em TVs antigas) ou contêineres como AVI/WMV caem no HLS remux; se ainda assim falhar, a transcodificação H.264/AAC no servidor resolve. A Square Cloud tem 1 vCPU: transcode ao vivo funciona, mas fontes 4K pesadas podem engasgar — prefira 720p/1080p H.264 com bastante seeds.
- **Busca de tempo (setas ◀ ▶) no HLS:** a playlist é ao vivo/janela deslizante, então seek arbitrário não está disponível nesse modo (o app avisa com um toast). No modo direto (incluindo MKV) o seek funciona normalmente via Range.
- **Legendas embutidas** em MKV não são extraídas; só as faixas `.srt/.vtt` externas do torrent aparecem.
- **Legendas grandes** (dezenas de faixas) são baixadas sob demanda, uma por vez, o que evita dezenas de requisições simultâneas.
- O app não faz login; quem tiver acesso à TV usa a mesma Minha Lista/progresso da TV.
- No modo desenvolvedor o app não aparece na loja nem é assinado pela LG; ao desligar o Developer Mode ele para de abrir até ser reativado (os dados locais permanecem).
- O IPK **não** inclui o servidor nem ffmpeg; é só o cliente para TV.

## Solução de problemas

| Sintoma | O que verificar |
| --- | --- |
| “Sem conexão com o servidor do EmmanFlix” na abertura | Internet da TV; servidor em Ajustes (o padrão é `https://emmanflix.squareweb.app`); se apontou para o PC, use o IP da rede (`http://192.168.1.108:3000`) e libere a porta 3000 no firewall do Windows. |
| `ares-install` não conecta | IP da TV mudou? Developer Mode ativo? Mesma passphrase? Rode `ares-setup-device` de novo e `ares-novacom --device tv --getkey`. |
| App não aparece na TV | Procure na lista de apps instalados/“Recentes”; reinicie a TV (Modo desenvolvedor precisa estar ativo); `ares-launch --device tv com.emmanflix.tv`. |
| MKV não carrega / para após alguns segundos / aparece “Fim do filme” cedo | Atualize para o app TV **1.0.2** e servidor **1.2.2+**: MKV agora toca direto pelo player nativo (com Range) e, se falhar, cai sozinho no HLS remux; o fim prematuro não é mais marcado como concluído. Se ainda assim falhar, use **Forçar transcodificação (H.264)** ou escolha fonte MP4/H.264 com mais seeds. |
| “Formato … não suportado” / HLS não inicia | O servidor está sem ffmpeg. Rode `npm.cmd install` no projeto (baixa o `ffmpeg-static`) ou use uma fonte MP4/MKV direta. |
| Vídeo só com áudio / tela preta | Codec incompatível: use **Forçar transcodificação (H.264)** ou escolha fonte MP4/H.264 com mais seeds. |
| “Reprodução interrompida” | O stream caiu antes do fim (peers lentos, ffmpeg encerrado). Toque em **Tentar novamente**; se repetir, **Forçar transcodificação** ou outra fonte. O episódio/filme não é marcado como concluído. |
| Player fecha sozinho ou fonte some | O torrent foi removido do servidor por inatividade (30 min sem uso) ou erro de peers; escolha a fonte novamente. |
| “Legenda: indisponível” | O `.srt` não pôde ser baixado (arquivo muito grande, peers lentos); tente outra faixa ou fonte. |
| Continuar assistindo não retoma | Retomada só no modo direto; no HLS (remux/transcode) o episódio começa do início, e o progresso parcial desse modo não é gravado. |
| Dados da TV sumiram | “Limpar dados locais” em Ajustes ou limpeza de dados do app pela TV — Minha Lista/progresso são locais. |

## Recompilar o pacote

```powershell
cd C:\Users\emmanuel\cinelivre
node webos\package-tv.mjs
```

O script `webos/package-tv.mjs` (Node puro, sem dependências) lê `webos/app/appinfo.json`, valida os arquivos declarados, monta `control.tar.gz` (`control` com `Package`, `Version`, `Architecture: all`, `Installed-Size`, `webOS-Package-Format-Version: 2`…) e `data.tar.gz` (`usr/palm/applications/com.emmanflix.tv/...` + `usr/palm/packages/com.emmanflix.tv/packageinfo.json`), gera o `.ipk` no formato `ar` com `debian-binary`, `control.tar.gz` e `data.tar.gz`, **verifica o próprio pacote** (membros, checksum dos tars, mtime das entradas, comparação byte a byte com `webos/app/`) e copia para a raiz do projeto e para a Área de Trabalho. Use `--no-copy` para não copiar.

- Para mudar a versão, altere `version` em `webos/app/appinfo.json` (formato `x.y.z`) e rode o script de novo; o nome do arquivo acompanha a versão.
- Ícones e splash podem ser regerados com `powershell -NoProfile -ExecutionPolicy Bypass -File webos\tools\make-icons.ps1` (System.Drawing; saem `icon.png` 80×80, `largeIcon.png` 130×130, `bgImage.png` e `splash.png` 1920×1080).

## Estrutura do app

```
webos/
  package-tv.mjs            empacotador .ipk (ar + tar USTAR + gzip) com verificação
  tools/make-icons.ps1      gera ícones e imagens de fundo/splash
  app/
    appinfo.json            metadados webOS (id com.emmanflix.tv, versão, ícones)
    index.html              casca do app + ordem dos scripts
    css/tv.css              visual "Cinestream" (preto, vermelho, Barlow + Manrope)
    fonts/                  Manrope 400/600/700/800 (.woff) e Barlow Condensed 700/800 (.woff2)
    icon.png largeIcon.png bgImage.png splash.png
    js/
      util.js               utilidades ES5 (escape, DOM, extend variádico, tempo, bytes)
      api.js                XHR, CORS, validação de servidor, Minha Lista/progresso, streams e legendas
      nav.js                navegação espacial, camadas, foco e rolagem
      ui.js                 ícones SVG, toasts, cards, estados vazios/erro, confirmação e teclado virtual
      player.js             player em tela cheia (URL direta, torrent direto/HLS, fallback, validação de fim, legendas, episódios)
      picker.js             seletor de fontes com score, chips e filtro por teclado
      views-home.js         Início
      views-catalog.js      Filmes e Séries
      views-detail.js       Detalhes, temporadas/episódios e semelhantes
      views-search.js       Pesquisa
      views-library.js      Minha Lista
      views-settings.js     Ajustes
      app.js                boot, rotas, histórico, cabeçalho e delegação de cliques
```

## Testes realizados nesta entrega

- **Sintaxe e compatibilidade:** `node --check` nos 13 arquivos JS; varredura (ignorando comentários, strings e regex literais) sem ocorrências de sintaxe ES6+ (inclusive `Object.assign`, `Array.from`, `.includes`, `.startsWith`, `new Promise`, `let/const`, arrow, template literal, spread, destructuring, optional chaining) ou de CSS moderno (variáveis, grid, gap, inset, aspect-ratio, clamp/min/max, sticky, backdrop-filter) em `webos/app`; chaves, parênteses e colchetes balanceados em todos os arquivos.
- **Pacote:** `ar`/tar validados pelo próprio empacotador e por listagem independente (`tar -tf`); `control`, `appinfo.json` e `packageinfo.json` conferidos.
- **Servidor local (porta alternativa):** `OPTIONS /api/*` → 204 com cabeçalhos CORS; `GET /api/manifests` com `Access-Control-Allow-Origin: *`; `POST /api/torrent` com JSON; `Range` em `/api/torrent/:hash/stream/:idx` → 206; legenda `.vtt` convertida; `?mode=transcode` em MP4 → `X-Transcode-Mode: transcode` (577 KB de MP4 gerado); `?mode=remux` em MKV → `X-Transcode-Mode: remux` (994 KB); `?mode=transcode` em MKV (577 KB). Testado também com um MP4 público de 129 MB com `moov` no fim (Sintel): transcodificação produziu 17 MB em 70 s via leitura por Range em `127.0.0.1`.
- **Produção (Square Cloud, após o deploy):** `/api/health` ok; `OPTIONS /api/torrent` → 204 com todos os cabeçalhos CORS; `GET /api/manifests` → 200 + `Access-Control-Allow-Origin: *`; `POST` com JSON inválido → 400 com CORS; torrent público “Sintel” ficou `ready` com 51 peers; `Range` direto → 206 (`Content-Range: bytes 100-1099/129241752`, CORS); legenda pt do torrent → `WEBVTT` com CORS; `?mode=transcode` no MP4 com `moov` no fim → 200 com `X-Transcode-Mode: transcode` e 8,6 MB de MP4 gerados em 50 s (antes do ajuste de leitura por Range, falhava com 502); torrent removido com `DELETE` ao final (404 confirmado).
- **Edge headless 1920×1080 (e 1280×720):** 34 verificações de interface — home, fileiras, detalhe, Minha Lista, seletor de fontes (176 fontes reais), busca com teclado virtual (“bat” → 40 resultados), catálogo com grade de 7 colunas, D-pad, Ajustes com teste de conexão, diálogo de saída, player com URL direta (pausa, +10 s, erro com ações, progresso salvo). Em sonda separada: catálogo com ordenação “Lançamentos”, filtro por ano (50 títulos em 2026), “Carregar mais” (50 → 99 cards, sem duplicar itens), grade de Séries (50 títulos), play do hero abrindo o seletor de fontes, teclado de servidor em Ajustes e confirmação de limpar dados (cancelada).
- **Player com torrent:** torrent semeado localmente (tracker HTTP + WebTorrent) com MP4, MKV, MP4 HEVC e legendas `.srt` pt-BR/en — 13 verificações: MP4 direto tocando, legenda pt-BR automática via Blob exibindo o texto do cue, troca para inglês sob demanda, desligar/religar legenda, seek, progresso salvo, `DELETE` do torrent ao fechar (404 no servidor) e MKV via remux tocando.
- **Séries e episódios:** 16 verificações — dica de próximo episódio, ▼ abrindo o seletor do T01 E02, fim de episódio com contagem regressiva e avanço automático para o T01 E03, episódio marcado como concluído, último episódio (“Você terminou esta série!”), fim de filme e cancelamento da contagem.
- **Relatos de falha:** sem exceções JavaScript nos testes; os únicos erros de console foram o boot inicial contra o servidor público antes de ele receber o CORS (o teste aponta para o servidor local em seguida) e a URL inválida proposital no teste de erro do player.

### Validação da versão 1.0.2 (MKV completo na TV)

- **Servidor (porta 3998 + torrent semeado):** suíte `test-hls-local.mjs` com 20 verificações — MKV direto responde `206` com `video/x-matroska`, `Content-Range` e bytes corretos (início e fim do arquivo); `?mode=remux` explícito continua forçando fMP4 (não cai no direto); HLS remux e transcode geram `index.m3u8` (`EXTM3U`/`EXTINF`, TARGETDURATION 10 no remux por GOP do arquivo de teste e 2 no transcode), segmentos `.ts` com pacotes de 188 bytes e byte de sincronismo `0x47`, playlist legível pelo ffmpeg via HTTP, janela deslizante limitada (≤8 segmentos), `control` pause/resume, token inválido → 400, sessão inexistente → 404, `streamError`/`streamFinished` no status e `DELETE` removendo torrent e sessões (sem pastas `emmanflix-hls-*` órfãs no temporário).
- **Player da TV (Edge CDP com `<video>` virtual simulando o webOS):** suíte `tv-e2e-mkv.mjs` com **25/25** verificações e zero exceções — MKV abre primeiro em `/stream/1` sem `?mode` (badge “Direto”); erro no direto faz fallback automático para `/hls/1/index.m3u8?mode=remux&t=...` (badge “HLS (remux)”); a URL HLS do player entrega playlist e segmento TS válidos; `ended` prematuro no HLS com `streamFinished=false` mostra “Reprodução interrompida” (sem salvar progresso falso); botão primário troca para HLS transcode (badge “HLS (H.264)”, playlist com segmentos de 2 s); transcode prematuro oferece apenas “Tentar novamente” + “Escolher outra fonte”; retry recria o token; fim confirmado pelo servidor mostra “Fim do filme” e salva `finished:true`; MP4 direto no fim real (posição ≈ duração + EOF do servidor) conclui e salva `currentTime/duration`; MP4 com `ended` cedo (3 s/30 s) ou com duração enganosa perto do fim mas sem EOF do servidor cai no HLS e não conclui; em **série**, fim prematuro não mostra “Você terminou esta série!” e não marca episódio, enquanto fim confirmado mostra “Episódio concluído” com contagem para T01 E02 e grava `finished`.
- **Regressão de reprodução real no Edge:** suíte `tv-e2e-torrent.mjs` — MP4 direto toca (`readyState 4`, tempo correndo), legenda pt-BR automática e troca para inglês, seek +10 s, progresso salvo no Back e `DELETE` 404; o MKV de teste (H.264/AAC em Matroska) agora toca **direto** no Chromium (`mode: Direto`, `readyState 4`) — antes caía no remux fMP4; HEVC MP4 tocou direto no Edge com decodificador HEVC. A asserção antiga que esperava o badge “Remux (ffmpeg)” para MKV ficou obsoleta de propósito.
- **Produção (Square Cloud, servidor 1.2.1/1.2.2):** com o torrent real “Matrix” (MKV de 2,18 GB, 4 peers) — `POST /api/torrent` pronto em ~2 s; **MKV direto** `Range: bytes=0-2047` → `206`, `video/x-matroska`, `Content-Range: bytes 0-2047/2186791908` e magic EBML `1a45dfa3`; **HLS remux** `index.m3u8` → `200` com `#EXTM3U`/`EXTINF` (TARGETDURATION 10, ~24 s até o primeiro segmento por causa do GOP de 10 s + download) e segmento `.ts` de 6,1 MB com `Content-Type: video/mp2t` e sync `0x47`; status com `streamError`/`streamFinished`; `DELETE` → 200 e 404 na consulta seguinte. O servidor 1.2.2 apenas reduz a janela HLS para 6 segmentos/2 à frente e mantém o relay de pause/resume do player.
- **Pendente (1.0.2):** confirmação do comportamento nativo em TV LG webOS física (MKV direto e HLS MPEG-TS), que não estava acessível ao agente; os caminhos do servidor e a lógica do player estão validados localmente e em produção.

### Validação da versão 1.0.3 (navegação pelo controle)

- **Sintaxe e compatibilidade:** `node scan-es5.mjs webos/app` → `issues=0 jsFiles=13 cssBytes=45925` (ES5 estrito e CSS compatível com Chromium 38).
- **Navegação pelo controle (Edge headless 1920×1080, CDP, mock de API + MP4 local, suíte `tv-e2e-nav.mjs`): 79/79 verificações, zero exceções JavaScript e zero erros de console.** Cobertura:
  - **Início:** foco inicial determinístico no “Assistir” do destaque (ou em “Continuar assistindo” quando há progresso); ▼ do hero vai ao 1º cartão; ◀▶ andam dentro da fileira; ▼ percorre Em alta → Lançamentos → Filmes populares → Séries populares → Mais bem avaliados → Recomendados mantendo a coluna e sem pular linha; ▲ do 1º cartão não é capturado pelo “Ver tudo”; ▶ no último cartão foca “Ver tudo” da seção e OK abre o catálogo correspondente; ▲ do conteúdo foca a aba ativa do cabeçalho e ▼ devolve o foco ao conteúdo.
  - **Filmes/Séries:** grade de 7 colunas com ▼/▲ mantendo a coluna; ▶ no último cartão da linha não pula de linha; ▲ percorre grade → filtro → ordenação → aba ativa do cabeçalho; ordenar por Lançamentos recarrega a grade e mantém o foco na aba; filtro de gênero aplica e mantém o foco; Canal ▼ salta uma tela mantendo a coluna; “Carregar mais” anexa 20 títulos e foca o primeiro novo; Back dos detalhes restaura foco (card 35), ordenação, filtro, 60 itens e rolagem sem refazer chamada de catálogo, e o filtro Drama também é restaurado.
  - **Início (restauração):** abrir o detalhe de um cartão no meio da página e voltar restaura rolagem e foco exatamente no cartão de origem; a navegação continua funcionando depois.
  - **Pesquisa e teclado:** teclado abre com foco em `kb:q`; OK digita a letra; **?123** vira **ABC** mantendo o foco no próprio botão e vice-versa; digitação por D-pad; **Concluir** busca e foca o 1º resultado; Back restaura resultados, foco (card 9) e rolagem sem refazer a busca.
  - **Seletor de fontes:** abre em **Fechar**, passa o foco para a 1ª fonte ao carregar; ▲ da fonte vai aos chips, ◀▶ andam entre eles, ▲ dos chips vai à barra de filtro e ▲ de novo ao **Fechar**; ▼ percorre filtro → chips → 1ª fonte.
  - **Player (filme):** toca MP4 direto; legenda pt-BR automática; ▲ abre o menu com Pausar, Voltar 10 s, Avançar 10 s, Legendas, Trocar fonte e Sair do player; OK em Pausar fecha o menu e pausa; teclas Play/Pause (415/19) controlam a reprodução; ◀▶/417 mostram OSD (“+10 s · 0:11” etc.) e voltam 10 s; OSD some sozinho em ~1,4 s; Legendas cicla English → desligada → Português (BR) mantendo foco/menu; D-pad navega pelas duas linhas do menu; Back com menu aberto fecha só o menu; “Voltar 10 s” do menu busca e mostra OSD; “Sair do player” volta à home com foco em `home:play`.
  - **Série e episódios:** com progresso salvo a home foca “Continuar assistindo” em primeiro; detalhe mostra temporadas/episódios; menu do player no E1 tem “Próximo episódio” e não “Episódio anterior”; Canal ▲ abre o picker do T01 E02 e Canal ▼ volta ao T01 E01; Back no picker retorna ao detalhe com foco no episódio de origem; ▲ sobe temporada → botões → gêneros → Voltar → aba ativa do cabeçalho.
  - **Minha Lista:** mostra “Continuar assistindo” e o título salvo; Back do detalhe restaura foco e rolagem.
- **Pacote 1.0.3:** `webos/package-tv.mjs` gerou `com.emmanflix.tv_1.0.3_all.ipk` (27 arquivos, 684.526 bytes, SHA-256 `98CD9602A9DAB43CE8FC96CF25E56A1875C28F01EA23DBC1AF39A40C7A28A03F`) com cópias na raiz, em `EmmanFlix-TV.ipk` e na Área de Trabalho. A instalação via `ares-install --device tv` não pôde ser feita nesta rodada porque a TV não estava acessível na rede (timeout em `192.168.1.111:9922`; ping retornou host inacessível).
