package com.mistream.app

import android.content.SharedPreferences
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

// Minuto exacto en que empieza el outro, según AniSkip (se llama fuera del hilo principal)
object Outro {
    private fun leer(url: String): JSONObject? = try {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        if (c.responseCode == 200) JSONObject(c.inputStream.bufferedReader().use { it.readText() }) else null
    } catch (e: Exception) {
        null
    }

    private fun limpiar(t: String) = t.lowercase()
        .replace(Regex("\\b(latino|castellano|sub|subtitulado|español|audio|hd|tv)\\b"), " ")
        .replace(Regex("[^a-z0-9]"), "")

    // Número del anime en MyAnimeList; solo si el título coincide (para no confundir temporadas)
    private fun idMal(titulo: String, prefs: SharedPreferences): Int {
        val buscado = limpiar(titulo)
        val guardado = prefs.getInt("mal_$buscado", 0)
        if (guardado > 0 || buscado.length < 2) return guardado
        val consulta = titulo.replace(Regex("(?i)\\b(latino|castellano|subtitulado)\\b|\\(.*?\\)"), " ").trim()
        val datos = leer("https://api.jikan.moe/v4/anime?limit=8&q=" + URLEncoder.encode(consulta, "UTF-8"))
            ?.optJSONArray("data") ?: return 0
        for (i in 0 until datos.length()) {
            val anime = datos.getJSONObject(i)
            val nombres = anime.optJSONArray("titles") ?: continue
            if ((0 until nombres.length()).any { limpiar(nombres.getJSONObject(it).optString("title")) == buscado }) {
                val id = anime.optInt("mal_id")
                prefs.edit().putInt("mal_$buscado", id).apply()
                return id
            }
        }
        return 0
    }

    // Milisegundo en que empieza el outro, o -1 si no se conoce
    fun inicio(titulo: String, episodio: Int, durMs: Long, prefs: SharedPreferences): Long {
        val id = idMal(titulo, prefs)
        if (id <= 0) return -1
        val res = leer(
            "https://api.aniskip.com/v2/skip-times/$id/$episodio?types[]=ed&types[]=mixed-ed" +
                "&episodeLength=" + (durMs / 1000.0)
        )?.optJSONArray("results") ?: return -1
        val seg = res.optJSONObject(0)?.optJSONObject("interval")?.optDouble("startTime") ?: return -1
        val ms = (seg * 1000).toLong()
        return if (ms > durMs / 2 && ms < durMs) ms else -1
    }
}
