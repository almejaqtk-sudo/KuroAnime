package com.mistream.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter

/**
 * Guarda el error que cierra la app y lo muestra la próxima vez que se abra.
 * Solo aparece si hubo un error real (no en salidas normales del reproductor).
 */
object CrashLog {
    private const val CRASH = "ultimo_crash.txt"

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

    fun mostrarSiHay(act: Activity) {
        val f = File(act.filesDir, CRASH)
        if (!f.exists()) return
        val texto = try { f.readText() } catch (_: Throwable) { "" }
        f.delete()
        if (texto.isEmpty() || act.isFinishing) return
        val tv = TextView(act)
        tv.text = texto
        tv.textSize = 11f
        tv.setTextColor(Color.WHITE)
        tv.setTextIsSelectable(true)
        tv.setPadding(40, 30, 40, 30)
        val sv = ScrollView(act)
        sv.addView(tv)
        AlertDialog.Builder(act, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("La app se cerró por un error")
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
