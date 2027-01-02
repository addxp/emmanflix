// EmmanFlix TV — Ajustes: servidor, dados locais e informações.
(function (root) {
  'use strict'

  var TV = root.TV = root.TV || {}
  var util = TV.util, UI = TV.UI, Api = TV.Api, Store = TV.store, Nav = TV.Nav
  var esc = util.esc

  function render (container, params, ctx) {
    var server = Api.getServer()
    var boot = TV.App.boot || {}
    var ff = boot.ffmpeg || {}
    var listCount = Store.getList().length
    var progCount = Object.keys(Store.getProgress()).length

    container.innerHTML =
      '<div class="page settings-page">' +
        '<header class="page-head">' +
          '<span class="eyebrow">EmmanFlix na TV</span>' +
          '<h1 class="page-title">Ajustes</h1>' +
          '<p class="page-sub">Servidor, dados locais e informações do aplicativo.</p>' +
        '</header>' +
        '<div class="settings-list">' +
          '<section class="settings-card">' +
            '<h2>Servidor</h2>' +
            '<p class="settings-desc">O app busca catálogo, fontes e vídeos neste endereço. O padrão é o servidor público do EmmanFlix, mas você pode apontar para o seu próprio servidor (por exemplo, na sua rede local).</p>' +
            '<div class="settings-value"><span class="settings-label">Endereço atual</span><b>' + esc(server) + '</b></div>' +
            '<div class="settings-row">' +
              '<button type="button" class="btn btn-primary focusable" id="setServerBtn" data-focus-key="settings:server">' + UI.icon('globe') + '<span>Trocar servidor</span></button>' +
              '<button type="button" class="btn btn-glass focusable" id="testServerBtn" data-focus-key="settings:test">' + UI.icon('refresh') + '<span>Testar conexão</span></button>' +
            '</div>' +
          '</section>' +
          '<section class="settings-card">' +
            '<h2>Dados locais</h2>' +
            '<p class="settings-desc">Minha Lista e o histórico de reprodução ficam guardados somente nesta TV.</p>' +
            '<div class="settings-value"><span class="settings-label">Minha Lista</span><b>' + listCount + (listCount === 1 ? ' título salvo' : ' títulos salvos') + '</b></div>' +
            '<div class="settings-value"><span class="settings-label">Histórico</span><b>' + progCount + (progCount === 1 ? ' registro de progresso' : ' registros de progresso') + '</b></div>' +
            '<div class="settings-row">' +
              '<button type="button" class="btn btn-glass focusable" id="clearDataBtn" data-focus-key="settings:clear">' + UI.icon('trash') + '<span>Limpar dados locais</span></button>' +
            '</div>' +
          '</section>' +
          '<section class="settings-card">' +
            '<h2>Sobre</h2>' +
            '<p class="settings-desc">Aplicativo EmmanFlix para TVs Samsung (Tizen). O catálogo e as fontes vêm do servidor configurado; o player usa o AVPlay da TV (HLS, MP4 e MKV) e funciona com o controle remoto.</p>' +
            '<div class="settings-value"><span class="settings-label">Aplicativo</span><b>EmmanFlix TV ' + esc(TV.APP_VERSION) + '</b></div>' +
            '<div class="settings-value"><span class="settings-label">Servidor</span><b>' + (boot.error ? 'Sem conexão' : esc(boot.version || 'conectado')) + '</b></div>' +
            '<div class="settings-value"><span class="settings-label">Transcodificação</span><b>' + (ff.available ? 'Disponível no servidor' : 'Indisponível — só MP4/WebM diretos') + '</b></div>' +
            (boot.error ? '<p class="settings-warn">Último erro: ' + esc(boot.error) + '</p>' : '') +
          '</section>' +
        '</div>' +
      '</div>'

    Nav.focusByKey('settings:server', container)

    container.querySelector('#setServerBtn').addEventListener('click', function () {
      UI.keyboard({
        eyebrow: 'Servidor do EmmanFlix',
        title: 'Endereço do servidor',
        value: server,
        placeholder: 'https://emmanflix.squareweb.app',
        hint: 'Digite o endereço completo. Use ?123 para símbolos como : e /. Ao terminar, escolha Concluir.',
        allowEmpty: false,
        maxLength: 200,
        onDone: function (value) {
          var norm = Api.normalizeServer(value)
          if (!norm) { UI.toast('Endereço inválido. Use algo como https://emmanflix.squareweb.app', 'err'); return }
          UI.toast('Verificando servidor…')
          Api.checkServer(norm, function (err) {
            if (err) { UI.toast(err.message || 'Não foi possível conectar a esse servidor.', 'err'); return }
            Api.setServer(norm)
            UI.toast('Servidor salvo: ' + norm, 'ok')
            TV.App.reloadBoot(function () { ctx.refresh() })
          })
        }
      })
    })

    container.querySelector('#testServerBtn').addEventListener('click', function () {
      UI.toast('Testando conexão…')
      Api.checkServer(Api.getServer(), function (err, data) {
        if (err) { UI.toast(err.message || 'Servidor não respondeu.', 'err'); return }
        var ffOk = data && data.ffmpeg && data.ffmpeg.available
        UI.toast('Servidor respondeu' + (data && data.version ? ' (v' + data.version + ')' : '') + (ffOk ? ' · transcodificação disponível' : ' · sem transcodificação'), 'ok')
      })
    })

    container.querySelector('#clearDataBtn').addEventListener('click', function () {
      UI.confirm({
        title: 'Limpar dados locais?',
        text: 'Isso apaga a Minha Lista e todo o histórico de reprodução desta TV. Não afeta o servidor nem outros aparelhos.',
        okLabel: 'Limpar tudo',
        cancelLabel: 'Cancelar',
        danger: true,
        onOk: function () {
          Store.clearAll()
          UI.toast('Dados locais apagados.', 'ok')
          ctx.refresh()
        }
      })
    })
  }

  TV.Views = TV.Views || {}
  TV.Views.settings = { render: render }
})(window)
