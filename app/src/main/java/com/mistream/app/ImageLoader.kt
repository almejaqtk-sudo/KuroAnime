package com.mistream.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.widget.ImageView
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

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

    // Para el banner del inicio: ocupa todo el ancho de la pantalla, así que se decodifica al menos a ese ancho
    // (antes eran 800 px y se estiraba, por eso se veía borroso). Solo muestra la versión pequeña si la grande falla.
    fun cargarBanner(url: String, vista: ImageView) {
        val clave = url + "#banner"
        vista.tag = clave
        vista.setImageDrawable(null)
        if (url.isEmpty()) return
        cache.get(clave)?.let { vista.setImageBitmap(it); return }
        pool.execute {
            try {
                val chica = obtener(url) ?: return@execute
                val anchoPantalla = KuroApp.contexto.resources.displayMetrics.widthPixels.coerceAtLeast(1080)
                val archivo = File(dir(), nombreArchivo(url))
                val grande = if (archivo.exists()) decodificar(archivo.readBytes(), anchoPantalla) else null
                if (grande != null) {
                    cache.put(clave, grande)
                    vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
                } else {
                    vista.post { if (vista.tag == clave && vista.drawable == null) vista.setImageBitmap(chica) }
                }
            } catch (e: Exception) {
                // sin imagen grande no se muestra nada nuevo
            }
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
