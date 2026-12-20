package com.mistream.app

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

// Episodios emitidos en las últimas 24 horas, según AniList (se llama fuera del hilo principal)
object Hoy {
    private var claves: Set<String> = emptySet()   // "titulo|episodio"
    private var finales: Set<String> = emptySet()  // los que son el último episodio de la serie

    private fun limpiar(t: String) = t.lowercase()
        .replace(Regex("\\((sub|tv)\\)"), " ")
        .replace(Regex("[^a-z0-9]"), "")

    fun es(titulo: String, ultimo: String): Boolean {
        val n = Regex("\\d+").findAll(ultimo).lastOrNull()?.value?.toIntOrNull() ?: return false
        return "${limpiar(titulo)}|$n" in claves
    }

    // true si ese episodio es el último de la serie (AniList conoce el total de episodios)
    fun esFinal(titulo: String, ultimo: String): Boolean {
        val n = Regex("\\d+").findAll(ultimo).lastOrNull()?.value?.toIntOrNull() ?: return false
        return "${limpiar(titulo)}|$n" in finales
    }

    fun cargar(): Boolean = try {
        val ahora = System.currentTimeMillis() / 1000
        val consulta = "query{Page(perPage:50){airingSchedules(airingAt_greater:${ahora - 86400}," +
            "airingAt_lesser:$ahora){episode media{episodes title{romaji english} synonyms}}}}"
        val c = URL("https://graphql.anilist.co").openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        c.requestMethod = "POST"
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(JSONObject().put("query", consulta).toString().toByteArray()) }
        val lista = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            .getJSONObject("data").getJSONObject("Page").getJSONArray("airingSchedules")
        val nuevas = HashSet<String>()
        val nuevosFinales = HashSet<String>()
        for (i in 0 until lista.length()) {
            val o = lista.getJSONObject(i)
            val media = o.getJSONObject("media")
            val nombres = ArrayList<String>()
            val total = media.optInt("episodes", 0)
            val esUltimo = total > 0 && o.getInt("episode") == total
            val t = media.getJSONObject("title")
            nombres.add(t.optString("romaji"))
            nombres.add(t.optString("english"))
            media.optJSONArray("synonyms")?.let { s -> for (j in 0 until s.length()) nombres.add(s.optString(j)) }
            for (nombre in nombres) {
                val limpio = limpiar(nombre)
                if (limpio.length > 2 && limpio != "null") {
                    nuevas.add("$limpio|${o.getInt("episode")}")
                    if (esUltimo) nuevosFinales.add("$limpio|${o.getInt("episode")}")
                }
            }
        }
        claves = nuevas
        finales = nuevosFinales
        nuevas.isNotEmpty()
    } catch (e: Exception) {
        false
    }
}
