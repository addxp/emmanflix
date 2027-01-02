# EmmanFlix na Square Cloud (Hobby, PIX)

Hospedagem oficial do EmmanFlix desde 31/12/2026, substituindo o Render Free (que tinha limite de 5 GB/mês de saída e dormia após 15 min).

- **URL pública:** https://emmanflix.squareweb.app
- **Subdomínio:** `emmanflix` (definido no `squarecloud.app`)
- **Plano:** Hobby (1 GB de RAM, 1 vCPU, 100 Mbps de banda, tráfego e requisições ilimitados, 10 GB de disco NVMe)
- **Pagamento:** PIX avulso, sem cartão — renovação manual a cada ciclo
- **Repositório:** https://github.com/addxp/emmanflix (branch `main`), com `squarecloud.app` na raiz

## Arquivo de configuração (`squarecloud.app`)

```
MAIN=server.js
MEMORY=1024
VERSION=recommended
DISPLAY_NAME=EmmanFlix
DESCRIPTION=Streaming pessoal: catalogo, torrent e player proprios
SUBDOMAIN=emmanflix
AUTORESTART=true
```

- `MAIN=server.js` — inicia o servidor Node (as dependências do `package.json` são instaladas no build).
- `MEMORY=1024` — 1 GB de RAM, 1 vCPU e 100 Mbps de banda. É **editável no painel depois do deploy**: se o plano comprado for o de 2 GB (2 vCPU, 200 Mbps), basta mudar `MEMORY` para `2048` no dashboard (ou alterar o arquivo e enviar de novo).
- `SUBDOMAIN=emmanflix` — publica o site em `https://emmanflix.squareweb.app`. Só vale no primeiro upload: uma aplicação criada sem `SUBDOMAIN` não pode virar site depois.
- `AUTORESTART=true` — reinicia a aplicação se ela cair.
- O servidor lê `PORT` e `HOST` do ambiente (a Square Cloud define `80` e `0.0.0.0`); localmente continua `0.0.0.0:3000` pelo `config.json`.
- `streamBufferMB` está em `32` no `config.json`: são 32 MB de RAM por torrent ativo (com 1 GB dá para ~10–15 títulos diferentes ao mesmo tempo com folga).
- **ffmpeg:** a imagem Node da Square Cloud já traz ffmpeg; o `server.js` detecta o binário do sistema caso o `ffmpeg-static` não esteja disponível. O log de inicialização mostra a versão e a origem usadas.

## Primeiro deploy (dashboard, via GitHub)

1. Crie a conta em https://squarecloud.app e ative o plano Hobby pagando com PIX (ativa na hora).
2. No dashboard, clique em **New Application / Deploy** → escolha **GitHub** → autorize o acesso ao GitHub e selecione o repositório `addxp/emmanflix`, branch `main`.
3. Confirme que a Square Cloud reconheceu o `squarecloud.app` (aplicação do tipo site, subdomínio `emmanflix`).
4. Aguarde o build (instalação das dependências + `node server.js`).
5. Teste:
   - `https://emmanflix.squareweb.app/api/health` → `{"ok":true,"version":"1.2.0"}` (ou a versão atual do `server.js`)
   - `https://emmanflix.squareweb.app/js/api.js` deve conter `isNativeTorrent` (é o que ativa o método 2 no APK)
   - `https://emmanflix.squareweb.app/js/player.js` deve conter `Motor torrent do celular`
   - Abra um título em 720p/1080p MP4 no navegador e confira o streaming.
6. Instale/atualize o APK 1.2.1 (`Desktop\EmmanFlix.apk`): ele já vem apontando para `https://emmanflix.squareweb.app`.

### Alternativa: enviar por ZIP

Se o deploy pelo GitHub não estiver disponível, compacte a raiz do projeto (com `squarecloud.app`, `server.js`, `stream-engine.js`, `translate.js`, `config.json`, `package.json`, `package-lock.json` e `public/` — sem `node_modules`, `data`, `.git`, `android`) e arraste o `.zip` no dashboard. O `squarecloud.app` precisa ficar na raiz do zip (não dentro de subpasta), senão o deploy falha com `MISSING_CONFIG`.

## Deploys seguintes

- Todo push em `main` dispara deploy automático.
- `MEMORY`, `DISPLAY_NAME`, `DESCRIPTION`, `AUTORESTART` e `START` podem ser alterados no painel; `SUBDOMAIN` pode ser trocado no painel; `MAIN`/`VERSION` exigem novo envio.
- **Cache da CDN (importante):** a Square Cloud serve os arquivos estáticos com `Cache-Control: max-age=2678400` (31 dias). Para uma atualização de JavaScript valer na hora sem esperar o cache expirar, o `index.html` carrega `/js/app.js?v=140` e todos os imports relativos em `public/js/` usam `?v=140`. **Ao alterar qualquer arquivo de `public/js/` ou `public/styles.css`, suba o número (`v=140` → `v=141`) no `index.html` e nos imports** (ou limpe o cache em **Configurações → Rede → Purgar cache** / `squarecloud app network purge-cache`). O `index.html` é servido com `no-cache`, então a troca de versão chega na próxima abertura da página.
- Depois de mudar o servidor, recompile o APK com `powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1 -ServerUrl "https://emmanflix.squareweb.app"` se precisar.

## PIX e renovação

- A Square Cloud aceita **PIX avulso** (sem cartão e sem renovação automática). Eles enviam e-mail com QR Code/copia-e-cola 3 dias antes do vencimento e nas últimas 6 horas.
- Se o PIX vencer, as aplicações são excluídas; existe snapshot por 30 dias para restaurar.
- Vale colocar um lembrete mensal para pagar o PIX.

## Limites do plano Hobby (1 GB) e o que esperar

| Recurso | Limite | Na prática |
| --- | --- | --- |
| Tráfego | Ilimitado (sem franquia mensal) | Não existe mais o teto de 5 GB/mês do Render |
| Banda | 100 Mbps (~12,5 MB/s) | ~12–16 streams 1080p ou ~25–35 streams 720p somados (só quem assiste pelo navegador/PC) |
| RAM | 1.024 MB | Node + WebTorrent (~150–250 MB) + 32 MB por torrent ativo |
| CPU | 1 vCPU | MP4/H.264 direto é leve; remux leve funciona; transcodificação 1080p em tempo real pode engasgar |
| Disco | 10 GB NVMe | Código, caches e logs; o vídeo não é gravado (buffer em RAM) |

- **App Android (método 2):** o vídeo é baixado pelo próprio celular direto dos peers; a Square Cloud só entrega página, arquivos estáticos (em cache na CDN) e API. Vários amigos no app não gastam banda de vídeo nem RAM de torrent do servidor.
- **TV/navegador:** o vídeo passa pelo servidor. Prefira fontes MP4/H.264 720p/1080p; evite 4K e transcodificação simultânea no plano de 1 GB.
- **Rede P2P:** o servidor precisa abrir conexões de saída para peers e trackers (TCP e UDP). Se o UDP/DHT não estiver liberado no PaaS, o WebTorrent usa os trackers HTTP/TCP da lista; teste com um título conhecido (ex.: Sintel 720p).
- **Limites de requisição/WebSocket:** requisições podem durar até ~2 min antes de a plataforma desistir; conexões WebSocket/SSE são encerradas após ~1 h. O player usa HTTP Range e polling (sem WebSocket), então não é afetado.
- **Square Shield:** CPU sustentada em 100% por minutos (`LACK_OF_CPU`), RAM estourando o `MEMORY` (`LACK_OF_RAM`) ou abuso de requisições podem parar/suspender o app temporariamente.
- **Conteúdo:** como qualquer PaaS, a Square Cloud pode suspender a conta por denúncia de direitos autorais/DMCA. Manter o supervisor local (PC) e o APK com motor nativo é o plano B.

## Solução de problemas

- **Site não carrega / aparece offline:** confira se o servidor está escutando em `PORT`/`HOST` (o `server.js` já lê as variáveis; a Square Cloud define `80`/`0.0.0.0`) e se `MEMORY` é pelo menos `512`.
- **`LACK_OF_RAM` / `LACK_OF_CPU`:** o buffer já está em 32 MB; feche torrents ociosos (o servidor remove torrents sem uso após 30 min), prefira MP4 direto ou suba para o plano de 2 GB (`MEMORY=2048`).
- **ffmpeg indisponível:** veja o log de inicialização; a imagem Node da Square Cloud já traz ffmpeg e o projeto usa `ffmpeg-static` como reserva.
- **Vídeo não inicia no navegador/PC:** prefira fontes MP4/H.264 720p/1080p com mais seeds; no servidor o tráfego depende da saída da Square Cloud e dos peers.
- **App antigo ainda abrindo o Render:** instale o APK 1.2.1 (`Desktop\EmmanFlix.apk`), que já aponta para `https://emmanflix.squareweb.app`. Quem ainda tiver o APK anterior pode colar a nova URL na tela **Conectar ao servidor**.
