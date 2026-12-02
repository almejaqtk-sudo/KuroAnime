package com.mistream.app

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.ApplicationExitInfo
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter

/**
 * Diagnóstico de cierres sin necesitar adb:
 *  - guarda el error Java que cierra la app,
 *  - apunta en qué paso del reproductor estaba (paso()),
 *  - y en Android 11+ pregunta al sistema POR QUÉ murió el proceso (crash nativo, poca memoria, ANR...).
 * Todo se muestra la próxima vez que abras la app, con botón para copiar.
 */
object CrashLog {
    private const val CRASH = "ultimo_crash.txt"
    private const val PASO = "ultimo_paso.txt"

    fun instalar(ctx: Context) {
        val anterior = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { hilo, error ->
            try {
                val sw = StringWriter()
                error.printStackTrace(PrintWriter(sw))
                File(ctx.filesDir, CRASH).writeText(("Hilo: " + hilo.name + "\n" + sw.toString()).take(6000))
            } catch (_: Throwable) {
            }
            anterior?.uncaughtException(hilo, error)
        }
    }

    /** Marca el último paso alcanzado; si la app muere, se sabe dónde. */
    fun paso(ctx: Context, texto: String) {
        try {
            File(ctx.filesDir, PASO).writeText(System.currentTimeMillis().toString() + " | " + texto.take(300))
        } catch (_: Throwable) {
        }
    }

    /** Salida normal del reproductor: se borra la marca. */
    fun pasoLimpio(ctx: Context) {
        try {
            File(ctx.filesDir, PASO).delete()
        } catch (_: Throwable) {
        }
    }

    private fun motivo(r: Int): String = when (r) {
        ApplicationExitInfo.REASON_CRASH -> "CRASH (excepción Java)"
        ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH_NATIVE (fallo nativo, p. ej. WebView/códec)"
        ApplicationExitInfo.REASON_ANR -> "ANR (app colgada)"
        ApplicationExitInfo.REASON_LOW_MEMORY -> "LOW_MEMORY (el sistema la mató por poca RAM)"
        ApplicationExitInfo.REASON_SIGNALED -> "SIGNALED (matada por señal del sistema)"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "EXCESSIVE_RESOURCE_USAGE"
        ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "DEPENDENCY_DIED"
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "INITIALIZATION_FAILURE"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "USER_REQUESTED"
        ApplicationExitInfo.REASON_USER_STOPPED -> "USER_STOPPED"
        ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "PERMISSION_CHANGE"
        ApplicationExitInfo.REASON_EXIT_SELF -> "EXIT_SELF"
        else -> "OTRO ($r)"
    }

    private fun infoSalida(act: Activity): String? {
        if (Build.VERSION.SDK_INT < 30) return null
        return try {
            val am = act.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val i = am.getHistoricalProcessExitReasons(act.packageName, 0, 1).firstOrNull() ?: return null
            if (System.currentTimeMillis() - i.timestamp > 15 * 60 * 1000) return null
            val grave = i.reason in setOf(
                ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE,
                ApplicationExitInfo.REASON_ANR, ApplicationExitInfo.REASON_LOW_MEMORY,
                ApplicationExitInfo.REASON_SIGNALED, ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE,
                ApplicationExitInfo.REASON_DEPENDENCY_DIED, ApplicationExitInfo.REASON_INITIALIZATION_FAILURE,
                ApplicationExitInfo.REASON_OTHER
            )
            if (!grave) return null
            "Motivo del sistema: " + motivo(i.reason) + "\nDetalle: " + (i.description ?: "-") +
                "\nStatus: " + i.status + "  Importancia: " + i.importance +
                "\nRAM (PSS KB): " + i.pss + "  RSS KB: " + i.rss
        } catch (_: Throwable) {
            null
        }
    }

    fun mostrarSiHay(act: Activity) {
        val partes = ArrayList<String>()
        val fc = File(act.filesDir, CRASH)
        if (fc.exists()) {
            try { partes.add("== Error Java ==\n" + fc.readText()) } catch (_: Throwable) {}
            fc.delete()
        }
        val fp = File(act.filesDir, PASO)
        if (fp.exists()) {
            try { partes.add("== Último paso del reproductor ==\n" + fp.readText()) } catch (_: Throwable) {}
            fp.delete()
        }
        // Solo se consulta el motivo del sistema si quedó un rastro (error o paso sin cerrar)
        if (partes.isNotEmpty()) infoSalida(act)?.let { partes.add(0, "== Sistema ==\n$it") }
        if (partes.isEmpty() || act.isFinishing) return
        val texto = partes.joinToString("\n\n")

        val tv = TextView(act)
        tv.text = texto
        tv.textSize = 11f
        tv.setTextColor(Color.WHITE)
        tv.setTextIsSelectable(true)
        tv.setPadding(40, 30, 40, 30)
        val sv = ScrollView(act)
        sv.addView(tv)
        AlertDialog.Builder(act, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("La app se cerró inesperadamente")
            .setView(sv)
            .setPositiveButton("Copiar") { _, _ ->
                val cm = act.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("crash", texto))
                Toast.makeText(act, "Copiado", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }
}
