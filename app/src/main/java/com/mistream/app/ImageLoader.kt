package com.mistream.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.widget.ImageView
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.Executors
import org.json.JSONObject

object ImageLoader {

    private const val ANCHO_MAX = 400

    // Caché en memoria: 1/8 de la memoria disponible
    private val cache = object : LruCache<String, Bitmap>(
        (Runtime.getRuntime().maxMemory() / 8).toInt()
    ) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    // Máximo 4 descargas a la vez
    private val pool = Executors.newFixedThreadPool(4)
    // Aparte para no frenar las portadas: búsqueda de la versión HD del banner
    private val poolHD = Executors.newFixedThreadPool(2)
    private var carpeta: File? = null

    private fun dir(): File {
        carpeta?.let { return it }
        val d = File(KuroApp.contexto.cacheDir, "portadas")
        d.mkdirs()
        carpeta = d
        return d
    }

    private fun nombreArchivo(url: String): String {
        val h = MessageDigest.getInstance("MD5").digest(url.toByteArray())
        return h.joinToString("") { "%02x".format(it) }
    }

    // Reduce la imagen al tamaño que se necesita: carga rápido y gasta poca memoria
    private fun decodificar(bytes: ByteArray, anchoMax: Int = ANCHO_MAX): Bitmap? {
        val medida = BitmapFactory.Options()
        medida.inJustDecodeBounds = true
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, medida)
        var muestra = 1
        while (medida.outWidth / (muestra * 2) >= anchoMax) muestra *= 2
        val o = BitmapFactory.Options()
        o.inSampleSize = muestra
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
    }

    private fun descargar(url: String, referer: String, cookiesDe: String = url): ByteArray? {
        val con = URL(url).openConnection() as HttpURLConnection
        try {
            con.connectTimeout = 15000
            con.readTimeout = 15000
            con.instanceFollowRedirects = true
            con.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
            )
            con.setRequestProperty("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
            if (referer.isNotEmpty()) con.setRequestProperty("Referer", referer)
            // Sitios con Cloudflare: la portada puede necesitar la cookie cf_clearance (del CDN o del sitio)
            (Cloudflare.cookies(url) ?: Cloudflare.cookies(cookiesDe))?.takeIf { it.isNotEmpty() }
                ?.let { con.setRequestProperty("Cookie", it) }
            val codigo = con.responseCode
            if (codigo !in 200..299) return null
            val tipo = con.contentType?.lowercase().orEmpty()
            if (tipo.startsWith("text/") || tipo.contains("json")) return null
            return con.inputStream.use { it.readBytes() }
        } finally {
            con.disconnect()
        }
    }

    // Lee la imagen del disco o la descarga (se llama desde un hilo del pool).
    // Un módulo puede pedir su Referer con "#kref=<url>" al final de la portada (hotlink protection).
    // Orden de intentos: Referer del módulo, origen del CDN, VeoHentai y, por último, sin Referer.
    private fun obtener(url: String): Bitmap? {
        cache.get(url)?.let { return it }
        val archivo = File(dir(), nombreArchivo(url))
        var bytes: ByteArray? = if (archivo.exists()) archivo.readBytes() else null
        var bmp = bytes?.let { decodificar(it) }
        if (bmp == null) {
            archivo.delete() // caché dañada
            val limpia = url.substringBefore("#")
            val kref = Regex("kref=([^&]+)").find(url.substringAfter("#", ""))?.groupValues?.get(1)
                ?.let { try { java.net.URLDecoder.decode(it, "UTF-8") } catch (e: Exception) { null } }
            val parsed = URL(limpia)
            val origen = "${parsed.protocol}://${parsed.host}/"
            val intentos = listOfNotNull(kref, origen, "https://veohentai.com/", "").distinct()
            bytes = null
            for (ref in intentos) {
                bytes = try { descargar(limpia, ref, kref ?: limpia) } catch (e: Exception) { null }
                if (bytes != null) break
            }
            val b = bytes ?: return null
            bmp = decodificar(b) ?: return null
            try {
                archivo.writeBytes(b)
            } catch (e: Exception) {
                // sin caché en disco, no pasa nada
            }
        }
        return bmp
    }

    // Versión diminuta de la imagen: al estirarla se ve borrosa (para el fondo de la portada)
    private fun desenfocar(bmp: Bitmap): Bitmap {
        val ancho = 32
        val alto = (ancho * bmp.height / bmp.width).coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bmp, ancho, alto, true)
    }

    fun cargar(url: String, vista: ImageView) = poner(url, url, vista, false)

    // Para el visor de pantalla completa: muestra al instante la versión pequeña (si ya está en memoria)
    // y la cambia por una de mayor calidad (hasta 2048 px de ancho) cuando termina de leerla.
    fun cargarGrande(url: String, vista: ImageView) {
        val clave = url + "#grande"
        vista.tag = clave
        if (url.isEmpty()) return
        cache.get(url)?.let { vista.setImageBitmap(it) }
        pool.execute {
            try {
                val chica = obtener(url) ?: return@execute
                vista.post { if (vista.tag == clave && vista.drawable == null) vista.setImageBitmap(chica) }
                val archivo = File(dir(), nombreArchivo(url))
                val grande = if (archivo.exists()) decodificar(archivo.readBytes(), 2048) else null
                if (grande != null) vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
            } catch (e: Exception) {
                // se queda la versión pequeña
            }
        }
    }

    // Para el banner del inicio: ocupa todo el ancho de la pantalla, así que se decodifica al menos a ese ancho.
    // Si se da el título, además se busca en Kitsu el póster original (mucho más grande) y, si coincide
    // exactamente el título y es claramente mayor, se cambia por ese. Si algo falla se queda la imagen del sitio.
    fun cargarBanner(url: String, vista: ImageView, titulo: String = "") {
        val clave = url + "#banner"
        vista.tag = clave
        vista.setImageDrawable(null)
        if (url.isEmpty()) return
        cache.get(clave)?.let { vista.setImageBitmap(it); return }
        pool.execute {
            try {
                val chica = obtener(url) ?: return@execute
                val grande = decodificarGrande(url)
                if (grande != null) {
                    cache.put(clave, grande)
                    vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
                } else {
                    vista.post { if (vista.tag == clave && vista.drawable == null) vista.setImageBitmap(chica) }
                }
                if (titulo.isNotBlank()) {
                    poolHD.execute { mejorarBanner(titulo, url, clave, vista) }
                }
            } catch (e: Exception) {
                // sin imagen grande no se muestra nada nuevo
            }
        }
    }

    // Deja lista en memoria la imagen de un banner que todavía no se ve (el siguiente del carrusel)
    fun precargarBanner(url: String, titulo: String) {
        if (url.isEmpty()) return
        val clave = url + "#banner"
        poolHD.execute {
            try {
                if (cache.get(clave) == null) {
                    obtener(url) ?: return@execute
                    decodificarGrande(url)?.let { cache.put(clave, it) }
                }
                if (titulo.isNotBlank()) mejorarBanner(titulo, url, clave, null)
            } catch (e: Exception) {
                // se queda la imagen del sitio
            }
        }
    }

    private fun anchoPantalla(): Int =
        KuroApp.contexto.resources.displayMetrics.widthPixels.coerceAtLeast(1080)

    private fun decodificarGrande(url: String): Bitmap? {
        val archivo = File(dir(), nombreArchivo(url))
        return if (archivo.exists()) decodificar(archivo.readBytes(), anchoPantalla()) else null
    }

    private fun anchoOriginal(bytes: ByteArray): Int {
        val o = BitmapFactory.Options()
        o.inJustDecodeBounds = true
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        return o.outWidth
    }

    private fun normalizar(s: String) = s.lowercase().replace(Regex("[^a-z0-9]"), "")

    // Busca el póster original en Kitsu (sin clave). Solo se acepta si el título coincide casi exacto,
    // para no poner la imagen de otro anime. El resultado se guarda para no repetir la consulta.
    private fun buscarPosterHD(titulo: String): String? {
        val clave = normalizar(titulo)
        if (clave.length < 3) return null
        val prefs = KuroApp.contexto.getSharedPreferences("hdbanner", Context.MODE_PRIVATE)
        prefs.getString(clave, null)?.let { return if (it == "-") null else it }
        try {
            val q = URLEncoder.encode(titulo, "UTF-8")
            val con = URL("https://kitsu.io/api/edge/anime?filter%5Btext%5D=$q&page%5Blimit%5D=6")
                .openConnection() as HttpURLConnection
            val cuerpo: String = try {
                con.connectTimeout = 10000
                con.readTimeout = 10000
                con.instanceFollowRedirects = true
                con.setRequestProperty("Accept", "application/vnd.api+json")
                con.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36")
                if (con.responseCode !in 200..299) return null
                con.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
            } finally {
                con.disconnect()
            }
            val datos = JSONObject(cuerpo).optJSONArray("data") ?: return null
            var mejor: String? = null
            for (i in 0 until datos.length()) {
                val at = datos.getJSONObject(i).optJSONObject("attributes") ?: continue
                val nombres = mutableListOf(at.optString("canonicalTitle"))
                at.optJSONObject("titles")?.let { ts -> for (k in ts.keys()) nombres.add(ts.optString(k)) }
                at.optJSONArray("abbreviatedTitles")?.let { ab -> for (j in 0 until ab.length()) nombres.add(ab.optString(j)) }
                val coincide = nombres.map { normalizar(it) }.filter { it.length >= 3 }.any { n ->
                    n == clave || ((n.contains(clave) || clave.contains(n)) &&
                        minOf(n.length, clave.length).toDouble() / maxOf(n.length, clave.length) >= 0.85)
                }
                if (!coincide) continue
                val poster = at.optJSONObject("posterImage") ?: continue
                val u = listOf("original", "large").map { poster.optString(it) }.firstOrNull { it.startsWith("http") }
                if (u != null) {
                    mejor = u
                    break
                }
            }
            prefs.edit().putString(clave, mejor ?: "-").apply()
            return mejor
        } catch (e: Exception) {
            return null // sin red o error: no se guarda, se reintenta otra vez
        }
    }

    private fun mejorarBanner(titulo: String, url: String, clave: String, vista: ImageView?) {
        try {
            val hd = buscarPosterHD(titulo) ?: return
            if (hd == url) return
            obtener(hd) ?: return
            val archivoHD = File(dir(), nombreArchivo(hd))
            if (!archivoHD.exists()) return
            val bytesHD = archivoHD.readBytes()
            val archivoSitio = File(dir(), nombreArchivo(url))
            val anchoSitio = if (archivoSitio.exists()) anchoOriginal(archivoSitio.readBytes()) else 0
            // Solo vale la pena si es claramente más grande que la del sitio
            if (anchoOriginal(bytesHD) < anchoSitio * 1.25) return
            val grande = decodificar(bytesHD, anchoPantalla()) ?: return
            cache.put(clave, grande)
            if (vista != null) vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
        } catch (e: Exception) {
            // se queda la imagen del sitio
        }
    }

    fun cargarDesenfocada(url: String, vista: ImageView) = poner(url + "#borrosa", url, vista, true)

    private fun poner(clave: String, url: String, vista: ImageView, borrosa: Boolean) {
        vista.tag = clave
        vista.setImageDrawable(null)
        if (url.isEmpty()) return

        val guardada = cache.get(clave)
        if (guardada != null) {
            vista.setImageBitmap(guardada)
            return
        }

        pool.execute {
            try {
                // Si la lista ya reutilizó esta vista para otra imagen, no se descarga
                if (vista.tag != clave) return@execute
                val original = obtener(url) ?: return@execute
                val listo = if (borrosa) desenfocar(original) else original
                cache.put(clave, listo)
                vista.post {
                    if (vista.tag == clave) vista.setImageBitmap(listo)
                }
            } catch (e: Exception) {
                // Si falla, queda el fondo gris
            }
        }
    }
}
