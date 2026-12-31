# EmmanFlix para Android

Aplicativo nativo (WebView) que abre o EmmanFlix em tela cheia, com a interface e o player próprios do EmmanFlix — nada de navegador com barra de endereço. Funciona de qualquer lugar pela **URL pública** (túnel https do Cloudflare) ou, na mesma rede Wi-Fi, pelo IP local do PC.

- **APK pronto:** `EmmanFlix.apk` (também em `C:\Users\emmanuel\Desktop\EmmanFlix.apk` e `C:\Users\emmanuel\cinelivre\EmmanFlix.apk`)
- **Pacote:** `com.emmanflix.app` · versão `1.1.0` (versionCode 2)
- **Requisitos:** Android 7.0+ (API 24); o PC precisa estar ligado, com internet e com o EmmanFlix rodando
- **Endereço padrão embutido no app:** atualmente **https://emmanflix.onrender.com** (Render). Para trocar, compile com `build-apk.ps1 -ServerUrl https://...`; para voltar ao túnel local do PC, use `tools\atualizar-url.ps1` (lê `data\public-url.txt`).
- **Assinatura:** chave própria em `keystore/emmanflix.keystore` (PKCS12, alias `emmanflix`, senha `emmanflix`) — guarde-a para publicar atualizações

## Como compartilhar com os amigos

1. Deixe o servidor + túnel rodando (o supervisor cuida disso; veja abaixo).
2. Envie o `EmmanFlix.apk` (Desktop) por WhatsApp/Drive/link. Seus amigos instalam autorizando "apps de fontes desconhecidas".
3. Ao abrir, o app conecta sozinho na URL pública atual e já mostra o EmmanFlix.
4. Amigos com iPhone/PC podem usar a mesma URL pública no navegador.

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
- Botão Voltar do Android: sai da tela cheia do player, fecha o painel de configuração, volta no histórico do WebView ou, com dois toques, sai do app.
- Tela **Conectar ao servidor** embutida (visual EmmanFlix): aparece sozinha se o servidor não responder, com endereço atual, campo editável, **Conectar**, **Tentar novamente** e instruções. Aceita URL pública (`https://...`) ou local (`http://192.168.1.108:3000`).
- Armazenamento local (localStorage) habilitado para Minha Lista, continuar assistindo, volume e preferências; reprodução de mídia liberada sem gesto extra.

## Estrutura

```
android/
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/emmanflix/app/MainActivity.java
  app/src/main/res/...            layout, textos pt-BR (default_server), cores, ícone adaptativo + PNGs
  make-icons.ps1                  gera os PNGs do ícone (mipmap-*)
  build-apk.ps1                   compila e assina o APK sem Gradle; aceita -ServerUrl https://...
  .toolchain/                     JDK 17 + Android SDK (cmdline-tools, android-34, build-tools 34.0.0)
  keystore/                       chave de assinatura
  build/                          artefatos intermediários
```

## Recompilar

```powershell
cd C:\Users\emmanuel\cinelivre\android
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1
# ou com a URL pública atual:
powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 -ServerUrl https://xxxx.trycloudflare.com
```

O script usa o JDK e o Android SDK portáteis de `.toolchain/` (não precisa de Android Studio nem Gradle), gera `android\EmmanFlix.apk` e copia para `cinelivre\EmmanFlix.apk` e `Desktop\EmmanFlix.apk`.

## Solução de problemas

- **App mostra "Não foi possível conectar":** o PC precisa estar ligado, com internet e com o EmmanFlix rodando; confira com `powershell -File tools\status.ps1`. Se a URL mudou, use `tools\atualizar-url.ps1` ou cole a nova URL na tela do app.
- **Na mesma rede Wi-Fi:** dá para usar `http://192.168.1.108:3000` no app; para isso libere a porta 3000 no firewall (exige administrador):
  `New-NetFirewallRule -DisplayName "EmmanFlix (Node.js)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private`
- **Vídeo não inicia:** use o player próprio do EmmanFlix; prefira fontes MP4/H.264 720p/1080p. O tráfego passa pelo túnel Cloudflare (criptografado), então a velocidade de reprodução depende também da sua internet de upload.

## Notas técnicas

- `minSdkVersion 24`, `targetSdkVersion 34`, compilado com Java 8 target contra `android-34`.
- Sem dependências externas: só o `android.jar` da plataforma e as classes do WebView.
- `.toolchain/` ocupa ~681 MB e pode ser apagado depois de compilar; o APK não depende dele em tempo de execução.
