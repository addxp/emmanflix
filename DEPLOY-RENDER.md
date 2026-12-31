# EmmanFlix no Render (grátis, sem cartão de crédito)

## Status: já implantado

- **URL pública:** https://emmanflix.onrender.com (testada: `/api/health`, catálogo, busca e streaming de MP4 via WebTorrent funcionando — Sintel 720p ficou pronto em ~8 s com 2 peers)
- **Repositório:** https://github.com/addxp/emmanflix (branch `main`)
- **APK:** `Desktop\EmmanFlix.apk` já compilado com essa URL embutida
- **Keep-alive:** `.github/workflows/keepalive.yml` pinga `/api/health` a cada 5 min pelo GitHub Actions (grátis em repositório público) para o Render não dormir após 15 min. Se o GitHub atrasar um agendamento, o primeiro acesso seguinte pode levar ~1 min para acordar. O GitHub desativa workflows agendados após 60 dias sem atividade no repositório — se isso acontecer, faça um commit qualquer ou use um monitor externo (cron-job.org/UptimeRobot) apontando para `https://emmanflix.onrender.com/api/health` a cada 10 min.
- **Redeploy:** todo push em `main` dispara um novo deploy automático no Render. Depois de mudar o servidor, rode `powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1 -ServerUrl "https://emmanflix.onrender.com"` para recompilar o APK.

O Render é a única plataforma de containers que (em dez/2026) roda um serviço web **sem pedir cartão de crédito**. O projeto está preparado para subir lá: `Dockerfile`, `.dockerignore`, `render.yaml` e suporte a `PORT`/`HOST`/`STREAM_BUFFER_MB` por variável de ambiente.

## Antes de começar: o que esperar do plano gratuito

| Item | Limite do Render Free | O que significa para o EmmanFlix |
|---|---|---|
| Cartão | **Não pede** | você só precisa de conta GitHub |
| Horas de instância | 750 h/mês por workspace | cobre 1 serviço ligado 24/7 (720–744 h/mês) |
| Memória / CPU | 512 MB / ~0,1 CPU | o servidor roda com buffer de 32 MB; fontes **MP4** funcionam bem, transcode de MKV fica MUITO lento |
| Tráfego de saída | **5 GB/mês** | cada filme 720p (~0,7–1,2 GB) ou 1080p (~1,5–2,5 GB) assistido consome isso; passou de 5 GB sem cartão, o Render suspende o serviço até o mês seguinte |
| Suspensão por inatividade | dorme após 15 min sem requisição (acorda em ~1 min) | precisa de um ping grátis (cron-job.org/UptimeRobot) a cada 5–14 min se quiser que responda na hora |
| Disco | efêmero | cache de traduções/classificações some a cada reinício (não é problema para assistir) |
| Estabilidade | o Render pode reiniciar serviços grátis a qualquer hora | a URL `*.onrender.com` é fixa, mas a reprodução pode cair no meio |
| Termos de uso | conteúdo/tráfego de torrent pode ser questionado | risco de suspensão da conta; use com moderação e só com conteúdo que você tem direito de acessar |

Resumo honesto: dá para os amigos assistirem **alguns filmes por mês**, em fontes MP4, sem depender do seu PC. Não é uma Netflix ilimitada.

## Passo a passo

### 1. GitHub (sem cartão)

1. Crie uma conta em https://github.com (grátis).
2. Crie um repositório vazio chamado `emmanflix` (pode ser privado).
3. No PC, envie o projeto (o repositório local já está com o commit inicial pronto):

```powershell
cd C:\Users\emmanuel\cinelivre
git remote add origin https://github.com/SEU-USUARIO/emmanflix.git
git push -u origin main
```

Na primeira vez o Git Credential Manager abre o navegador para você entrar no GitHub. Se pedir branch, use `main`.

### 2. Render

1. Entre em https://render.com com **Sign up with GitHub** (não pede cartão; escolha o workspace Hobby/Free).
2. **New + → Blueprint** → selecione o repositório `emmanflix` → o Render lê o `render.yaml` e mostra o serviço `emmanflix` (Docker, plano Free, região Virginia) → **Apply**.
   - Alternativa: **New + → Web Service** → repositório → Runtime **Docker** → plano **Free** → região **Virginia** → Health Check Path `/api/health` → variáveis `HOST=0.0.0.0` e `STREAM_BUFFER_MB=32`.
3. O build leva alguns minutos (instala Node 22, dependências e baixa o binário do ffmpeg). Acompanhe em **Logs**.
4. Quando ficar **Live**, copie a URL pública, algo como `https://emmanflix-xxxx.onrender.com`, e teste no navegador: `.../api/health` deve responder `{"ok":true,"version":"1.2.0"}`.

### 3. Impedir que o serviço durma (ping grátis)

Crie uma conta grátis no https://cron-job.org (ou https://www.cronjob.de, ou UptimeRobot) e agende uma requisição HTTP **GET** a cada **10 minutos** para:

```
https://emmanflix-xxxx.onrender.com/api/health
```

Sem isso, o primeiro acesso depois de 15 min parados demora ~1 min (o Render mostra uma tela de carregamento). Com o ping, o gasto fica perto das 750 h/mês; se estourar, o Render pausa o serviço até o mês seguinte.

### 4. Atualizar o APK para a URL do Render

```powershell
cd C:\Users\emmanuel\cinelivre
powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1 -ServerUrl "https://emmanflix-xxxx.onrender.com"
```

O APK novo fica em `Desktop\EmmanFlix.apk` (e `cinelivre\EmmanFlix.apk`, `android\EmmanFlix.apk`). Envie para os amigos. Se o endereço mudar, basta repetir com `-ServerUrl` novo — ou o amigo cola a nova URL na tela **Conectar ao servidor**.

> O supervisor local (`tools\supervisor.mjs`) e o túnel `trycloudflare.com` continuam funcionando no seu PC como plano B. Quando o Render estiver no ar, você pode desligar o PC sem derrubar o app dos amigos.

## Limitações e solução de problemas

- **"Application failed to respond" / demora no primeiro acesso:** o serviço estava dormindo; aguarde ~1 min ou configure o ping.
- **Build falhou ao baixar o ffmpeg:** o `ffmpeg-static` baixa o binário do GitHub durante o `npm ci`; use **Manual Deploy → Clear build cache & deploy** para tentar de novo.
- **Vídeo trava ou transcodificação não começa:** no seletor de fontes prefira **MP4** (H.264/AAC), 720p; evite MKV/HEVC/4K, que precisariam de CPU que o plano grátis não tem.
- **"Suspenso" no meio do mês:** o workspace passou dos 5 GB de saída ou das 750 h; sem cartão, só volta no mês seguinte (ou migrando para plano pago/outra hospedagem).
- **Caiu no meio do filme:** o Render pode reiniciar instâncias grátis; reabra o app e escolha outra fonte.
- **Não quer os limites do Render:** as alternativas sem cartão são manter o PC ligado (com túnel) ou usar um celular Android antigo com Termux em casa; VPS 24h de verdade (Oracle/Google/AWS/Fly) exige cartão ou outro meio de pagamento.
