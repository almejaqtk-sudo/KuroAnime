package com.mistream.app

import android.content.SharedPreferences
import org.json.JSONArray

object Favoritos {

    // La clave identifica el anime dentro de su módulo; evita mezclar títulos iguales de otras fuentes.
    fun clave(fuente: String, id: String, modulo: String, titulo: String, portada: String): String {
        val identidad = if (fuente.isNotBlank() && id.isNotBlank()) "$fuente|$id" else "$modulo|$titulo|$portada"
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(identidad.toByteArray(Charsets.UTF_8))
        return "anime:" + digest.take(12).joinToString("") { "%02x".format(it) }
    }

    private var crudo: String? = null               // texto ya leído
    private var cacheDatos = org.json.JSONObject()

    // El código de cada módulo se guarda una sola vez, en un archivo aparte
    private fun fuentes(): SharedPreferences =
        KuroApp.contexto.getSharedPreferences("favoritos_fuentes", 0)

    private fun separarFuente(o: org.json.JSONObject): Boolean {
        val fuente = o.optString("fuente")
        if (fuente.isEmpty()) return false
        val ref = "f${fuente.hashCode()}_${fuente.length}"
        if (!fuentes().contains(ref)) fuentes().edit().putString(ref, fuente).apply()
        o.remove("fuente")
        o.put("fuente_ref", ref)
        return true
    }

    @Synchronized
    private fun todosLosDatos(prefs: SharedPreferences): org.json.JSONObject {
        val texto = prefs.getString("favoritos_datos", "{}") ?: "{}"
        if (texto == crudo) return cacheDatos
        cacheDatos = try { org.json.JSONObject(texto) } catch (_: Exception) { org.json.JSONObject() }
        crudo = texto
        // Convierte una vez los favoritos guardados con el formato anterior
        var cambio = false
        val claves = cacheDatos.keys()
        while (claves.hasNext()) {
            val o = cacheDatos.optJSONObject(claves.next()) ?: continue
            if (separarFuente(o)) cambio = true
        }
        if (cambio) escribir(prefs)
        return cacheDatos
    }

    private fun escribir(prefs: SharedPreferences) {
        val texto = cacheDatos.toString()
        crudo = texto
        prefs.edit().putString("favoritos_datos", texto).apply()
    }

    fun guardarDatos(
        prefs: SharedPreferences, clave: String, titulo: String, portada: String,
        descripcion: String, meta: String, id: String, fuente: String, modulo: String, episodios: String
    ) {
        val todos = todosLosDatos(prefs)
        val nuevo = org.json.JSONObject().apply {
            put("titulo", titulo); put("portada", portada); put("descripcion", descripcion)
            put("meta", meta); put("id", id); put("fuente", fuente); put("modulo", modulo)
            put("episodios", episodios)
        }
        separarFuente(nuevo)
        // Si no cambió nada no se vuelve a escribir (escribir frena al volver atrás)
        val viejo = todos.optJSONObject(clave)
        val campos = listOf("titulo", "portada", "descripcion", "meta", "id", "fuente_ref", "modulo", "episodios")
        if (viejo != null && campos.all { viejo.optString(it) == nuevo.optString(it) }) return
        todos.put(clave, nuevo)
        escribir(prefs)
    }

    // Para la copia de seguridad: cada favorito vuelve a llevar el código de su módulo
    fun exportar(prefs: SharedPreferences): String {
        val salida = org.json.JSONObject()
        val claves = todosLosDatos(prefs).keys()
        while (claves.hasNext()) {
            val clave = claves.next()
            datos(prefs, clave)?.let { it.remove("fuente_ref"); salida.put(clave, it) }
        }
        return salida.toString()
    }

    fun datos(prefs: SharedPreferences, clave: String): org.json.JSONObject? {
        val o = todosLosDatos(prefs).optJSONObject(clave) ?: return null
        val copia = org.json.JSONObject()
        val campos = o.keys()
        while (campos.hasNext()) { val c = campos.next(); copia.put(c, o.get(c)) }
        copia.put("fuente", fuentes().getString(o.optString("fuente_ref"), "") ?: "")
        return copia
    }

    fun leer(prefs: SharedPreferences): MutableSet<String> {
        val set = linkedSetOf<String>()
        val guardado = prefs.getString("favoritos", null)
        if (guardado != null) try {
            val arr = JSONArray(guardado)
            for (i in 0 until arr.length()) set.add(arr.getString(i))
        } catch (_: Exception) {}
        return set
    }

    private fun guardar(prefs: SharedPreferences, set: Set<String>) {
        val arr = JSONArray(); for (t in set) arr.put(t)
        prefs.edit().putString("favoritos", arr.toString()).apply()
    }

    private fun leerCarpetas(prefs: SharedPreferences): org.json.JSONObject =
        try { org.json.JSONObject(prefs.getString("favoritos_carpetas", "{}") ?: "{}") }
        catch (_: Exception) { org.json.JSONObject() }

    // Orden de las carpetas: primero el orden guardado por el usuario; las nuevas o sin orden van al final, alfabéticas.
    fun nombresCarpetas(prefs: SharedPreferences): List<String> {
        val o = leerCarpetas(prefs); val existentes = mutableListOf<String>()
        val claves = o.keys(); while (claves.hasNext()) existentes.add(claves.next())
        val orden = try { JSONArray(prefs.getString("favoritos_orden_carpetas", "[]") ?: "[]") }
        catch (_: Exception) { JSONArray() }
        val out = mutableListOf<String>()
        for (i in 0 until orden.length()) {
            val n = orden.optString(i)
            if (n in existentes && n !in out) out.add(n)
        }
        existentes.sorted().forEach { if (it !in out) out.add(it) }
        return out
    }

    fun guardarOrdenCarpetas(prefs: SharedPreferences, nombres: List<String>) {
        val arr = JSONArray(); nombres.forEach { arr.put(it) }
        prefs.edit().putString("favoritos_orden_carpetas", arr.toString()).apply()
    }

    fun crearCarpeta(prefs: SharedPreferences, nombre: String): Boolean {
        val n = nombre.trim(); if (n.isEmpty()) return false
        val o = leerCarpetas(prefs); if (o.has(n)) return false
        o.put(n, JSONArray()); prefs.edit().putString("favoritos_carpetas", o.toString()).apply()
        return true
    }

    fun crearCarpetaConAnime(prefs: SharedPreferences, nombre: String, clave: String): Boolean {
        val n = nombre.trim(); if (n.isEmpty()) return false
        val carpetas = leerCarpetas(prefs); if (carpetas.has(n)) return false
        val animes = leer(prefs); animes.add(clave)
        carpetas.put(n, JSONArray().put(clave))
        val favoritosJson = JSONArray(); animes.forEach { favoritosJson.put(it) }
        prefs.edit().putString("favoritos", favoritosJson.toString())
            .putString("favoritos_carpetas", carpetas.toString()).apply()
        return true
    }

    fun agregarACarpeta(prefs: SharedPreferences, carpeta: String, clave: String) {
        val o = leerCarpetas(prefs); val a = o.optJSONArray(carpeta) ?: JSONArray()
        for (i in 0 until a.length()) if (a.optString(i) == clave) return
        a.put(clave); o.put(carpeta, a)
        prefs.edit().putString("favoritos_carpetas", o.toString()).apply()
        val favs = leer(prefs); favs.add(clave); guardar(prefs, favs)
    }

    fun titulosCarpeta(prefs: SharedPreferences, carpeta: String): Set<String> {
        val a = leerCarpetas(prefs).optJSONArray(carpeta) ?: return emptySet()
        return (0 until a.length()).map { a.optString(it) }.toSet()
    }

    fun esFavorito(prefs: SharedPreferences, clave: String, titulo: String): Boolean =
        leer(prefs).contains(clave) || leer(prefs).contains(titulo)

    fun alternar(prefs: SharedPreferences, clave: String, titulo: String): Boolean {
        val set = leer(prefs)
        val ya = set.contains(clave) || set.contains(titulo)
        if (ya) { set.remove(clave); set.remove(titulo) } else set.add(clave)
        guardar(prefs, set)
        return !ya
    }
}

// Progreso de cada anime: episodios vistos, posición donde te quedaste y último episodio abierto
object Progreso {

    private const val UMBRAL_VISTO = 0.85

    fun clavePos(titulo: String, ep: String) = "pos_" + titulo + "_" + ep
    private fun claveVisto(titulo: String, ep: String) = "visto_" + titulo + "_" + ep

    // Tolerante: si una copia restaurada dejó el valor como Int, se lee igual y se corrige a Long
    fun posicion(prefs: SharedPreferences, titulo: String, ep: String): Long {
        val k = clavePos(titulo, ep)
        return try {
            prefs.getLong(k, 0L)
        } catch (e: ClassCastException) {
            val v = (prefs.all[k] as? Number)?.toLong() ?: 0L
            prefs.edit().remove(k).putLong(k, v).apply()
            v
        }
    }

    fun esVisto(prefs: SharedPreferences, titulo: String, ep: String): Boolean =
        prefs.getBoolean(claveVisto(titulo, ep), false)

    fun marcarVisto(prefs: SharedPreferences, titulo: String, ep: String) {
        prefs.edit().putBoolean(claveVisto(titulo, ep), true).remove(clavePos(titulo, ep)).apply()
    }

    fun guardarUltimo(prefs: SharedPreferences, titulo: String, ep: String) {
        prefs.edit().putString("ult_" + titulo, ep).apply()
    }

    fun ultimo(prefs: SharedPreferences, titulo: String): String? =
        prefs.getString("ult_" + titulo, null)

    // Llamado mientras ves un episodio: guarda dónde vas, o lo marca como visto si ya casi termina
    fun actualizar(prefs: SharedPreferences, titulo: String, ep: String, pos: Long, dur: Long) {
        if (dur > 0 && pos >= dur * UMBRAL_VISTO) {
            marcarVisto(prefs, titulo, ep)
        } else if (pos > 5000) {
            prefs.edit().putLong(clavePos(titulo, ep), pos).apply()
        }
    }
}
