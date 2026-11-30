package com.mistream.app

import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory

/**
 * Módulos integrados en la app.
 *
 * Todo archivo .js o .json que pongas en  app/src/main/assets/modulos/  aparece en la pantalla
 * Módulos, en "Disponibles en la app", con un botón para instalarlo o quitarlo.
 * Si al lado pones una imagen con el mismo nombre (mundodonghua.js + mundodonghua.png),
 * se usa como ícono.
 *
 * Cuando publicas una versión nueva de la app con un módulo cambiado, el que ya estaba
 * instalado se actualiza solo (se mantienen su sección y si estaba activo).
 */
object Catalogo {

    private const val CARPETA = "modulos"
    private const val CLAVE = "catalogo_" // catalogo_<archivo> = id del módulo instalado

    class Entrada(
        val archivo: String,
        val nombre: String,
        val sitio: String,
        val version: String,
        val categoria: String,
        val icono: Bitmap?
    )

    @Volatile
    private var cache: List<Entrada>? = null

    private fun leer(ruta: String): String =
        KuroApp.contexto.assets.open(ruta).bufferedReader().use { it.readText() }

    private fun archivos(): List<String> = try {
        (KuroApp.contexto.assets.list(CARPETA) ?: emptyArray())
            .filter { it.endsWith(".js", true) || it.endsWith(".json", true) }
            .sorted()
    } catch (e: Exception) {
        emptyList()
    }

    // Nombre, sitio y versión se leen del texto, sin ejecutar el módulo (es instantáneo)
    fun listar(): List<Entrada> {
        cache?.let { return it }
        val out = mutableListOf<Entrada>()
        for (a in archivos()) {
            try {
                val t = leer("$CARPETA/$a")
                val base = a.substringBeforeLast(".")
                val nombre = Regex("""\bname\s*:\s*['"]([^'"]+)['"]""").find(t)?.groupValues?.get(1)
                    ?: Regex(""""nombre"\s*:\s*"([^"]+)"""").find(t)?.groupValues?.get(1)
                    ?: base
                val sitio = Regex("""https?://(?:www\.)?([^/\s'"`]+)""").find(t)?.groupValues?.get(1) ?: ""
                val version = Regex("""\bversion\s*:\s*['"]?([\w.]+)""").find(t)?.groupValues?.get(1) ?: ""
                var icono: Bitmap? = null
                for (ext in listOf("png", "jpg", "jpeg", "webp")) {
                    try {
                        KuroApp.contexto.assets.open("$CARPETA/$base.$ext").use { icono = BitmapFactory.decodeStream(it) }
                        break
                    } catch (e: Exception) {
                    }
                }
                out.add(Entrada(a, nombre, sitio, version, Repositorio.detectarCategoria(nombre, t.take(4000)), icono))
            } catch (e: Exception) {
                // archivo dañado: se ignora
            }
        }
        cache = out
        return out
    }

    // Id del módulo instalado desde este archivo, o null si no está instalado
    fun idInstalado(prefs: SharedPreferences, e: Entrada): String? {
        val lista = Repositorio.leerInstalados(prefs)
        val id = prefs.getString(CLAVE + e.archivo, null)
        if (id != null && lista.any { it.id == id }) return id
        // Si ya lo tenías instalado a mano (mismo nombre), se toma ese para no duplicarlo
        val manual = lista.firstOrNull { it.tipo == "codigo" && it.nombre.equals(e.nombre, true) } ?: return null
        prefs.edit().putString(CLAVE + e.archivo, manual.id).apply()
        return manual.id
    }

    // Instala el módulo (hace falta un hilo aparte: se valida con el motor de módulos)
    fun instalar(prefs: SharedPreferences, e: Entrada): String {
        val nombre = Repositorio.instalarTexto(prefs, leer("$CARPETA/${e.archivo}"), null)
        val nuevo = Repositorio.leerInstalados(prefs).lastOrNull()
        if (nuevo != null) prefs.edit().putString(CLAVE + e.archivo, nuevo.id).apply()
        return nombre
    }

    fun quitar(prefs: SharedPreferences, e: Entrada) {
        idInstalado(prefs, e)?.let { Repositorio.eliminar(prefs, it) }
        prefs.edit().remove(CLAVE + e.archivo).apply()
    }

    // Al abrir la app: si el módulo de la app cambió, el instalado se actualiza
    fun actualizarInstalados(prefs: SharedPreferences) {
        try {
            val lista = Repositorio.leerInstalados(prefs)
            var cambio = false
            for (a in archivos()) {
                val id = prefs.getString(CLAVE + a, null) ?: continue
                val i = lista.indexOfFirst { it.id == id }
                if (i < 0) continue
                val texto = leer("$CARPETA/$a").trim()
                val m = lista[i]
                if (m.valor != texto) {
                    lista[i] = Repositorio.Instalado(m.id, m.nombre, m.categoria, "codigo", texto, m.activo)
                    cambio = true
                }
            }
            if (cambio) Repositorio.guardarInstalados(prefs, lista)
        } catch (e: Exception) {
        }
    }
}
