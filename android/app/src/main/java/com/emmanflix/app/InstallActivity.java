package com.emmanflix.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import java.io.File;

/**
 * Atividade transparente que abre o instalador do Android para o APK baixado
 * pelo UpdateService. Existe porque a partir do Android 10 um serviço em
 * segundo plano não pode abrir atividades livremente; a notificação (ou o
 * próprio serviço, com o app visível) chama esta atividade, que é do app e
 * repassa a permissão temporária de leitura do arquivo ao instalador.
 */
public class InstallActivity extends Activity {
    static final String EXTRA_PATH = "apk_path";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean started = false;
        try {
            Intent src = getIntent();
            Uri uri = src != null ? src.getData() : null;
            String path = src != null ? src.getStringExtra(EXTRA_PATH) : null;
            if (uri == null && path != null && !path.isEmpty()) {
                File f = new File(path);
                if (f.isFile()) uri = UpdateFileProvider.uriForFile(f);
            }
            if (uri != null) {
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    startActivity(install);
                    started = true;
                } catch (ActivityNotFoundException e) {
                    Diag.log("update", "nenhum instalador de APK disponível: " + e);
                }
            }
        } catch (Throwable t) {
            Diag.log("update", "falha ao abrir o instalador: " + t);
        }
        if (!started) {
            Toast.makeText(this, "Não foi possível abrir o instalador. Baixe o APK em Configurações ou tente novamente.", Toast.LENGTH_LONG).show();
        }
        finish();
        try {
            overridePendingTransition(0, 0);
        } catch (Throwable ignore) { }
    }
}
