package com.mistream.app

import android.content.Context
import android.net.Uri
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceInputStream
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File
import java.net.URL

// Guarda por adelantado el comienzo del siguiente episodio
object Precarga {
    private var cache: SimpleCache? = null

    @Synchronized
    private fun cache(c: Context): SimpleCache = cache ?: SimpleCache(
        File(c.cacheDir, "precarga"),
        LeastRecentlyUsedCacheEvictor(150L * 1024 * 1024),
        StandaloneDatabaseProvider(c.applicationContext)
    ).also { cache = it }

    private fun base(c: Context, red: DataSource.Factory) = CacheDataSource.Factory()
        .setCache(cache(c))
        .setUpstreamDataSourceFactory(red)
        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

    // Para reproducir: usa lo precargado y el resto lo pide a la red sin guardarlo
    fun lectura(c: Context, red: DataSource.Factory): DataSource.Factory =
        base(c, red).setCacheWriteDataSinkFactory(null)

    // Se llama fuera del hilo principal. Solo vale para video directo (no web)
    fun descargar(c: Context, s: ServerLink, red: DataSource.Factory? = null) {
        val origen = red ?: DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(s.headers)
        val fabrica = base(c, origen)
        try {
            if (s.tipo == "hls" || s.forceM3u8 || s.url.contains(".m3u8", true)) {
                hls(fabrica, s.url, 0)
            } else if (s.tipo != "dash") {
                guardar(fabrica, Uri.parse(s.url), 6L * 1024 * 1024)
            }
        } catch (e: Exception) {
            // si falla, se carga normal al llegar al episodio
        }
    }

    private fun guardar(f: CacheDataSource.Factory, uri: Uri, largo: Long = -1L) {
        val spec = DataSpec.Builder().setUri(uri)
        if (largo > 0) spec.setLength(largo)
        CacheWriter(f.createDataSource(), spec.build(), null, null).cache()
    }

    private fun hls(f: CacheDataSource.Factory, url: String, nivel: Int) {
        val lineas = DataSourceInputStream(f.createDataSource(), DataSpec(Uri.parse(url)))
            .use { String(it.readBytes()).lines() }
        fun absoluta(u: String) = URL(URL(url), u.trim()).toString()
        // Lista maestra: se toma la calidad más alta
        val calidades = lineas.indices.filter { lineas[it].startsWith("#EXT-X-STREAM-INF") }
        if (calidades.isNotEmpty()) {
            if (nivel > 0) return
            val mejor = calidades.maxByOrNull {
                Regex("BANDWIDTH=(\\d+)").find(lineas[it])?.groupValues?.get(1)?.toLong() ?: 0L
            }!!
            hls(f, absoluta(lineas[mejor + 1]), 1)
            return
        }
        if (lineas.any { it.startsWith("#EXT-X-BYTERANGE") }) return
        lineas.filter { it.isNotBlank() && !it.startsWith("#") }.take(4)
            .forEach { guardar(f, Uri.parse(absoluta(it))) }
    }
}
