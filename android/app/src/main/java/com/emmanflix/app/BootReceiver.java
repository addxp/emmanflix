package com.emmanflix.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Reinicia o serviço de avisos (NotifyService) depois de ligar o celular ou
 * de atualizar o app, para que as notificações de prioridade máxima continuem
 * chegando sem precisar abrir o EmmanFlix.
 */
public final class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            String action = intent == null ? null : intent.getAction();
            if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                    || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                    || "android.intent.action.QUICKBOOT_POWERON".equals(action)
                    || "com.htc.intent.action.QUICKBOOT_POWERON".equals(action)) {
                NotifyService.ensureRunning(context);
            }
        } catch (Throwable t) {
            Diag.log("notify", "falha ao reiniciar avisos no boot: " + t);
        }
    }
}
