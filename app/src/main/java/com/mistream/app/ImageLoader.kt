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
import java.text.Normalizer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import org.json.JSONObject

object ImageLoader {

    private const val ANCHO_MAX = 540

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
    private val poolPortadas = Executors.newSingleThreadExecutor()
    private const val ANCHO_PORTADA = 400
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

    // Con título, si la portada del sitio es chica se cambia por la de Kitsu / AniList / MyAnimeList
    fun cargar(url: String, vista: ImageView, titulo: String = "") {
        if (url.isEmpty() || titulo.isBlank()) {
            poner(url, url, vista, false)
            return
        }
        val clave = url + "#hd"
        vista.tag = clave
        cache.get(clave)?.let { vista.setImageBitmap(it); return }
        val previa = cache.get(url)
        if (previa != null) vista.setImageBitmap(previa) else vista.setImageDrawable(null)
        pool.execute {
            try {
                if (vista.tag != clave) return@execute
                val sitio = obtener(url)
                if (sitio != null) vista.post { if (vista.tag == clave && vista.drawable == null) vista.setImageBitmap(sitio) }
                val ancho = anchoDe(url)
                if (ancho >= ANCHO_PORTADA) return@execute
                val guardada = KuroApp.contexto.getSharedPreferences("hdbanner2", Context.MODE_PRIVATE)
                    .getString("p:" + normalizar(limpiarTitulo(titulo)), null)
                if (guardada != null && !guardada.startsWith("-")) {
                    if (anchoDe(guardada) >= ancho * 1.25) obtener(guardada)?.let { hd ->
                        cache.put(clave, hd)
                        vista.post { if (vista.tag == clave) vista.setImageBitmap(hd) }
                    }
                    return@execute
                }
                // De una en una: los servicios limitan las consultas seguidas
                poolPortadas.execute {
                    try {
                        if (vista.tag != clave) return@execute
                        val hd = buscarPosterHD(titulo, ANCHO_PORTADA, "p:") ?: return@execute
                        if (anchoDe(hd) < ancho * 1.25) return@execute
                        val grande = obtener(hd) ?: return@execute
                        cache.put(clave, grande)
                        vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
                    } catch (e: Exception) {
                        // se queda la del sitio
                    }
                }
            } catch (e: Exception) {
                // queda el fondo gris
            }
        }
    }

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

    // ---------- Banner del inicio ----------
    //
    // Para cada anime del banner se busca un póster más grande en 3 servicios gratis (Kitsu, AniList y Jikan/MyAnimeList).
    // Se descargan los pósters que coinciden con el título, se mide su tamaño REAL y se usa el más ancho.
    // Si ninguno es más grande que el del sitio, la imagen del sitio se agranda y se afina (ver afinar).

    private const val UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"

    // Qué tan parecido debe ser el título (0 a 1) para aceptar un póster. Más alto = más seguro pero menos aciertos.
    private const val UMBRAL_TITULO = 0.9

    // Días que se espera antes de volver a buscar un anime que no se encontró
    private const val DIAS_REINTENTO = 3L

    // Si la imagen es más chica que la pantalla, se agranda y se afina para que no se vea tan blanda
    private const val AFINAR_SI_CHICA = true

    private class Cand(val nombres: List<String>, val urls: List<String>)

    private val bloqueos = ConcurrentHashMap<String, Any>()

    fun cargarBanner(url: String, vista: ImageView, titulo: String = "") {
        val clave = url + "#banner"
        vista.tag = clave
        vista.setImageDrawable(null)
        if (url.isEmpty()) return
        cache.get(clave)?.let { vista.setImageBitmap(it); return }
        pool.execute {
            try {
                val chica = obtener(url) ?: return@execute
                val grande = decodificarGrande(url)?.let { prepararBanner(it) }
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
                    decodificarGrande(url)?.let { cache.put(clave, prepararBanner(it)) }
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

    // Descarga la imagen (queda en disco) y devuelve su ancho real en píxeles; 0 si no se pudo
    private fun anchoDe(url: String): Int {
        obtener(url) ?: return 0
        val f = File(dir(), nombreArchivo(url))
        return if (f.exists()) anchoOriginal(f.readBytes()) else 0
    }

    // ---------- Comparar títulos ----------

    private fun normalizar(s: String): String =
        Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
            .replace(Regex("[^a-z0-9]"), "")

    // Quita lo que el sitio agrega al título y no es parte del nombre: (Latino), [HD], "..." al final, etc.
    private fun limpiarTitulo(t: String): String =
        t.replace(Regex("""\(.*?\)|\[.*?]"""), " ")
            .replace(Regex("""(?i)\b(latino|castellano|sub\s*espa[nñ]ol|audio\s*(latino|espa[nñ]ol)|sin\s*censura|dual\s*audio)\b"""), " ")
            .replace(Regex("""(\.{2,}|…)\s*$"""), "")
            .replace(Regex("""\s+"""), " ")
            .trim()

    // Separa el nombre del número de temporada: "Ken deshita II", "Ken deshita 2nd Season" y "Ken deshita Season 2"
    // dan todos ("ken deshita", 2). Sin marca de temporada = 1. Así no se pone el póster de otra temporada.
    private fun separarTemporada(t: String): Pair<String, Int> {
        val s = t.lowercase()
        val reglas = listOf(
            Regex("""\b(\d+)(?:st|nd|rd|th)\s+(?:season|temporada)\b"""),
            Regex("""\b(?:season|temporada)\s*(\d+)\b"""),
            Regex("""\bs(\d{1,2})\b"""),
            Regex("""\s(ii|iii|iv)$"""),
            Regex("""\s(\d)$""")
        )
        for (r in reglas) {
            val m = r.find(s) ?: continue
            val g = m.groupValues[1]
            val num = when (g) { "ii" -> 2; "iii" -> 3; "iv" -> 4; else -> g.toIntOrNull() ?: 1 }
            return s.removeRange(m.range).trim() to num
        }
        return s.trim() to 1
    }

    // Parecido entre dos textos (0 a 1), comparando pares de letras
    private fun parecido(a: String, b: String): Double {
        if (a == b) return 1.0
        if (a.length < 2 || b.length < 2) return 0.0
        val ba = HashMap<String, Int>()
        for (i in 0 until a.length - 1) ba.merge(a.substring(i, i + 2), 1) { x, y -> x + y }
        val bb = HashMap<String, Int>()
        for (i in 0 until b.length - 1) bb.merge(b.substring(i, i + 2), 1) { x, y -> x + y }
        var comunes = 0
        for ((k, v) in ba) comunes += minOf(v, bb[k] ?: 0)
        return 2.0 * comunes / ((a.length - 1) + (b.length - 1))
    }

    private fun coincide(tituloSitio: String, nombres: List<String>): Boolean {
        val (baseS, tempS) = separarTemporada(limpiarTitulo(tituloSitio))
        val a = normalizar(baseS)
        if (a.length < 3) return false
        return nombres.any { n ->
            val (baseN, tempN) = separarTemporada(limpiarTitulo(n))
            val b = normalizar(baseN)
            b.length >= 3 && tempN == tempS && parecido(a, b) >= UMBRAL_TITULO
        }
    }

    // ---------- Servicios de pósters ----------

    private fun http(url: String, post: String?, aceptar: String): String? {
        val con = URL(url).openConnection() as HttpURLConnection
        try {
            con.connectTimeout = 10000
            con.readTimeout = 10000
            con.instanceFollowRedirects = true
            con.setRequestProperty("Accept", aceptar)
            con.setRequestProperty("User-Agent", UA)
            if (post != null) {
                con.requestMethod = "POST"
                con.doOutput = true
                con.setRequestProperty("Content-Type", "application/json")
                con.outputStream.use { it.write(post.toByteArray(Charsets.UTF_8)) }
            }
            if (con.responseCode !in 200..299) return null
            return con.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
        } finally {
            con.disconnect()
        }
    }

    private fun textos(arr: org.json.JSONArray?): List<String> {
        val r = mutableListOf<String>()
        if (arr != null) for (i in 0 until arr.length()) r.add(arr.optString(i))
        return r
    }

    // null = falló la red o el servicio (no se guarda nada y se reintenta luego); lista vacía = respondió sin resultados
    private fun candidatosKitsu(q: String): List<Cand>? {
        return try {
            val enc = URLEncoder.encode(q, "UTF-8")
            val cuerpo = http("https://kitsu.io/api/edge/anime?filter%5Btext%5D=$enc&page%5Blimit%5D=8", null, "application/vnd.api+json")
                ?: return null
            val datos = JSONObject(cuerpo).optJSONArray("data") ?: return null
            val res = mutableListOf<Cand>()
            for (i in 0 until datos.length()) {
                val at = datos.getJSONObject(i).optJSONObject("attributes") ?: continue
                val nombres = mutableListOf(at.optString("canonicalTitle"))
                at.optJSONObject("titles")?.let { ts -> for (k in ts.keys()) nombres.add(ts.optString(k)) }
                nombres.addAll(textos(at.optJSONArray("abbreviatedTitles")))
                val p = at.optJSONObject("posterImage") ?: continue
                val urls = listOf("original", "large").map { p.optString(it) }.filter { it.startsWith("http") }
                if (urls.isNotEmpty()) res.add(Cand(nombres, urls))
            }
            res
        } catch (e: Exception) {
            null
        }
    }

    private fun candidatosAniList(q: String): List<Cand>? {
        return try {
            val gql = "query(\$q:String){Page(perPage:8){media(search:\$q,type:ANIME,sort:SEARCH_MATCH)" +
                "{title{romaji english native} synonyms coverImage{extraLarge large}}}}"
            val cuerpo = http(
                "https://graphql.anilist.co",
                JSONObject().put("query", gql).put("variables", JSONObject().put("q", q)).toString(),
                "application/json"
            ) ?: return null
            val lista = JSONObject(cuerpo).optJSONObject("data")?.optJSONObject("Page")?.optJSONArray("media")
                ?: return null
            val res = mutableListOf<Cand>()
            for (i in 0 until lista.length()) {
                val m = lista.getJSONObject(i)
                val t = m.optJSONObject("title")
                val nombres = mutableListOf<String>()
                if (t != null) for (k in listOf("romaji", "english")) nombres.add(t.optString(k))
                nombres.addAll(textos(m.optJSONArray("synonyms")))
                val c = m.optJSONObject("coverImage") ?: continue
                val urls = listOf("extraLarge", "large").map { c.optString(it) }.filter { it.startsWith("http") }
                if (urls.isNotEmpty()) res.add(Cand(nombres, urls))
            }
            res
        } catch (e: Exception) {
            null
        }
    }

    private fun candidatosJikan(q: String): List<Cand>? {
        return try {
            val enc = URLEncoder.encode(q, "UTF-8")
            val cuerpo = http("https://api.jikan.moe/v4/anime?q=$enc&limit=8", null, "application/json") ?: return null
            val datos = JSONObject(cuerpo).optJSONArray("data") ?: return null
            val res = mutableListOf<Cand>()
            for (i in 0 until datos.length()) {
                val o = datos.getJSONObject(i)
                val nombres = mutableListOf(o.optString("title"), o.optString("title_english"))
                nombres.addAll(textos(o.optJSONArray("title_synonyms")))
                val ts = o.optJSONArray("titles")
                if (ts != null) for (j in 0 until ts.length()) nombres.add(ts.optJSONObject(j)?.optString("title") ?: "")
                val grande = o.optJSONObject("images")?.optJSONObject("jpg")?.optString("large_image_url") ?: ""
                if (!grande.startsWith("http")) continue
                // MyAnimeList guarda la imagen original sin la "l" final; si no existe, se usa la grande
                val original = grande.replace(Regex("""l\.(jpg|webp)$"""), ".$1")
                res.add(Cand(nombres, listOf(original, grande).distinct()))
            }
            res
        } catch (e: Exception) {
            null
        }
    }

    // Devuelve la URL del póster más grande que coincida con el título, o null.
    // El resultado se guarda (también "no encontrado", por unos días) para no repetir la consulta.
    private fun buscarPosterHD(titulo: String, meta: Int = anchoPantalla(), prefijo: String = ""): String? {
        val limpio = limpiarTitulo(titulo)
        val nombre = normalizar(limpio)
        if (nombre.length < 3) return null
        val clave = prefijo + nombre
        synchronized(bloqueos.getOrPut(clave) { Any() }) {
            val prefs = KuroApp.contexto.getSharedPreferences("hdbanner2", Context.MODE_PRIVATE)
            val guardado = prefs.getString(clave, null)
            if (guardado != null) {
                if (!guardado.startsWith("-")) return guardado
                val cuando = guardado.substring(1).toLongOrNull() ?: 0L
                if (System.currentTimeMillis() - cuando < DIAS_REINTENTO * 86_400_000L) return null
            }

            // Se prueba el título completo y, si no aparece, solo las primeras palabras
            val consultas = listOf(limpio, limpio.split(" ").take(5).joinToString(" ")).distinct()
            val fuentes = listOf<(String) -> List<Cand>?>(
                { q -> candidatosKitsu(q) },
                { q -> candidatosAniList(q) },
                { q -> candidatosJikan(q) }
            )
            var mejorUrl: String? = null
            var mejorAncho = 0
            var algunaRespondio = false

            for (fuente in fuentes) {
                for (q in consultas) {
                    val lista = fuente(q) ?: continue
                    algunaRespondio = true
                    val acierto = lista.firstOrNull { coincide(titulo, it.nombres) } ?: continue
                    // Las URL vienen de mayor a menor: se queda la primera que descargue bien
                    for (u in acierto.urls) {
                        val w = anchoDe(u)
                        if (w <= 0) continue
                        if (w > mejorAncho) {
                            mejorAncho = w
                            mejorUrl = u
                        }
                        break
                    }
                    break
                }
                if (mejorAncho >= meta) break // ya alcanza para toda la pantalla
            }

            if (mejorUrl != null) {
                prefs.edit().putString(clave, mejorUrl).apply()
            } else if (algunaRespondio) {
                prefs.edit().putString(clave, "-" + System.currentTimeMillis()).apply()
            }
            return mejorUrl
        }
    }

    // Ancho de la mejor imagen que se puede conseguir (se llama fuera del hilo principal)
    fun anchoBanner(titulo: String, url: String): Int = try {
        maxOf(anchoDe(url), buscarPosterHD(titulo)?.let { anchoDe(it) } ?: 0)
    } catch (e: Exception) {
        0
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
            val grande = decodificar(bytesHD, anchoPantalla())?.let { prepararBanner(it) } ?: return
            cache.put(clave, grande)
            if (vista != null) vista.post { if (vista.tag == clave) vista.setImageBitmap(grande) }
        } catch (e: Exception) {
            // se queda la imagen del sitio
        }
    }

    // ---------- Agrandar y afinar (cuando no hay nada más grande) ----------

    private fun prepararBanner(bmp: Bitmap): Bitmap {
        if (!AFINAR_SI_CHICA || bmp.width >= anchoPantalla() * 0.9) return bmp
        return try {
            afinar(bmp)
        } catch (e: Throwable) {
            bmp // sin memoria o algo falló: se deja como estaba
        }
    }

    // Agranda la imagen al ancho de la pantalla y le sube un poco el contraste de los bordes
    private fun afinar(origen: Bitmap): Bitmap {
        val ancho = anchoPantalla()
        val alto = (origen.height.toLong() * ancho / origen.width).toInt().coerceAtLeast(1)
        val grande = Bitmap.createScaledBitmap(origen, ancho, alto, true)
        val w = grande.width
        val h = grande.height
        val px = IntArray(w * h)
        grande.getPixels(px, 0, w, 0, 0, w, h)
        val sal = IntArray(w * h)
        val a = 0.45f
        for (y in 0 until h) {
            for (x in 0 until w) {
                val i = y * w + x
                if (x == 0 || y == 0 || x == w - 1 || y == h - 1) {
                    sal[i] = px[i]
                    continue
                }
                val c = px[i]
                val l = px[i - 1]
                val r = px[i + 1]
                val u = px[i - w]
                val d = px[i + w]
                sal[i] = (c and -16777216) or
                    (canal(c, l, r, u, d, 16, a) shl 16) or
                    (canal(c, l, r, u, d, 8, a) shl 8) or
                    canal(c, l, r, u, d, 0, a)
            }
        }
        val res = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        res.setPixels(sal, 0, w, 0, 0, w, h)
        if (grande !== origen) grande.recycle()
        return res
    }

    private fun canal(c: Int, l: Int, r: Int, u: Int, d: Int, sh: Int, a: Float): Int {
        val centro = (c shr sh) and 0xFF
        val vecinos = ((l shr sh) and 0xFF) + ((r shr sh) and 0xFF) + ((u shr sh) and 0xFF) + ((d shr sh) and 0xFF)
        return (centro * (1f + 4f * a) - a * vecinos).toInt().coerceIn(0, 255)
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
