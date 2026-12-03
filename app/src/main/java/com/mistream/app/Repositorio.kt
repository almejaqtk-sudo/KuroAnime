package com.mistream.app

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.util.UUID

object Repositorio {

    class Resultado(val modulos: List<Modulo>, val errores: List<String>)

    class Instalado(
        val id: String,
        val nombre: String,
        var categoria: String,
        val tipo: String, // "url" o "codigo"
        val valor: String, // la URL o el texto del módulo (JSON o JS)
        var activo: Boolean
    )

    val CATEGORIAS = listOf("Anime", "Películas", "Hentai", "Adultos")

    // Decide en qué sección va un módulo según su nombre y la dirección de su página
    fun detectarCategoria(nombre: String, texto: String): String {
        val host = try {
            val m = Regex("""https?://([^/\s'"`]+)""").find(texto)
            m?.groupValues?.get(1) ?: ""
        } catch (e: Exception) {
            ""
        }
        val t = (nombre + " " + host).lowercase()
        return when {
            t.contains("hentai") -> "Hentai"
            Regex("jav|porn|xxx|xvideo|xnxx|xhamster|adult|erotic|nsfw|sexo|sex").containsMatchIn(t) -> "Adultos"
            Regex("pelis|pelicula|movie|cine|film|serie|cuevana|repelis|flix").containsMatchIn(t) -> "Películas"
            else -> "Anime"
        }
    }

    // Una sola vez: los módulos que estaban en secciones que ya no existen (Series, Otros) o en "Anime"
    // por defecto se acomodan según lo que son
    private fun migrarCategorias(prefs: SharedPreferences) {
        if (prefs.getBoolean("cat_v2", false)) return
        try {
            val lista = leerInstalados(prefs)
            var cambio = false
            for (m in lista) {
                if (m.categoria !in CATEGORIAS || m.categoria == "Anime") {
                    val nueva = detectarCategoria(m.nombre, if (m.tipo == "url") m.valor else m.valor.take(4000))
                    if (nueva != m.categoria) {
                        m.categoria = nueva
                        cambio = true
                    }
                }
            }
            if (cambio) guardarInstalados(prefs, lista)
            prefs.edit().putBoolean("cat_v2", true).apply()
        } catch (e: Exception) {
            // se intentará la próxima vez
        }
    }

    // Títulos cargados en memoria, para encontrarlos al abrir el detalle
    @Volatile
    private var registro: List<Item> = emptyList()

    fun buscarItem(titulo: String, portada: String): Item? =
        registro.firstOrNull { it.titulo == titulo && it.portada == portada }

    fun buscarItem(titulo: String): Item? =
        registro.firstOrNull { it.titulo.equals(titulo, ignoreCase = true) }

    /** Busca un anime exclusivamente en el módulo que originó la ficha actual. */
    fun buscarEnModulo(fuenteActual: String, consultas: List<String>): Item? {
        if (fuenteActual.isBlank()) return null
        val nombres = consultas.map { it.trim() }.filter { it.isNotBlank() }.distinctBy { normalizarTitulo(it) }
        if (nombres.isEmpty()) return null

        val claveFuente = fuenteActual.trim()
        for (consulta in nombres) {
            val objetivo = normalizarTitulo(consulta)
            registro.firstOrNull {
                it.fuente.trim() == claveFuente && normalizarTitulo(it.titulo) == objetivo
            }?.let { return it }
        }

        val resultados = mutableListOf<Item>()
        for (consulta in nombres) {
            try {
                val encontrados = buscarUnaFuente(claveFuente, consulta)
                resultados.addAll(encontrados)
                val objetivo = normalizarTitulo(consulta)
                resultados.firstOrNull { normalizarTitulo(it.titulo) == objetivo }?.let {
                    agregarARegistro(listOf(it))
                    return it
                }
            } catch (_: Exception) {
                // Un fallo de búsqueda en este módulo no debe bloquear los otros alias.
            }
        }

        // Aceptar una coincidencia parcial solo si comparte una parte significativa del título.
        val objetivos = nombres.map { normalizarTitulo(it) }.filter { it.length >= 5 }
        val parcial = resultados.distinctBy { normalizarTitulo(it.titulo) + "|" + it.fuente }
            .firstOrNull { item ->
                val titulo = normalizarTitulo(item.titulo)
                objetivos.any { objetivo ->
                    titulo == objetivo ||
                        (titulo.length >= 6 && objetivo.length >= 6 &&
                            (titulo.contains(objetivo) || objetivo.contains(titulo)))
                }
            }
        if (parcial != null) agregarARegistro(listOf(parcial))
        return parcial
    }

    // ---- Temporadas / partes de la misma saga dentro de UN módulo (para "Relacionados") ----

    private val ROMANOS = mapOf("ii" to 2, "iii" to 3, "iv" to 4, "v" to 5, "vi" to 6, "vii" to 7, "viii" to 8, "ix" to 9, "x" to 10)
    // Palabras de versión/idioma que no forman parte del nombre de la saga ("Ajin Latino", "Ajin Sub")
    private val PALABRAS_IDIOMA = setOf("latino", "castellano", "espanol", "sub", "subtitulado", "dual", "audio", "hd", "completo")

    /**
     * clave = nombre de la saga (sin número, idioma ni subtítulo); orden/etiqueta = qué entrada es;
     * completa = título sin palabras de idioma (para no repetir "Latino" y "Castellano"); idioma = versión.
     */
    private data class InfoSaga(
        val clave: String,
        val orden: Int,
        val etiqueta: String,
        val completa: String,
        val idioma: String
    )

    /**
     * "Ajin 2 Latino" -> clave "ajin", Temporada 2.
     * "Mahoutsukai no Yome S2 Latino" -> clave "mahoutsukai no yome", Temporada 2.
     * "Mahoutsukai no Yome: Nishi no Shounen..." -> clave "mahoutsukai no yome", Relacionado (el subtítulo no entra en la clave).
     */
    private fun infoSaga(tituloOriginal: String): InfoSaga {
        val completoNorm = normalizarTitulo(tituloOriginal)
        // Parte principal: lo anterior a ":" o " - " (el resto es subtítulo)
        val principal = tituloOriginal.split(Regex(":|\\s[-–—]\\s"), limit = 2)[0]
        val principalNorm = normalizarTitulo(principal)
        val nPrincipal = if (principalNorm.length >= 3) principalNorm.split(" ").size else Int.MAX_VALUE

        val t = completoNorm.split(" ").filter { it.isNotEmpty() }
        val soloNumero = Regex("\\d{1,2}")
        val temporadaS = Regex("s\\d{1,2}")
        val ordinal = Regex("\\d{1,2}(?:st|nd|rd|th)")
        var numero = 0
        var tipo = ""
        var idioma = ""
        val claves = ArrayList<String>()
        val todas = ArrayList<String>()
        var i = 0
        while (i < t.size) {
            val w = t[i]
            val sig = t.getOrNull(i + 1) ?: ""
            when {
                w in PALABRAS_IDIOMA -> {
                    if (w == "latino" || w == "castellano") idioma = w
                    i++
                }
                w in setOf("season", "temporada", "temp", "parte", "part", "cour") && sig.matches(soloNumero) -> {
                    if (numero == 0) numero = sig.toInt()
                    todas.add(w); todas.add(sig)
                    i += 2
                }
                w.matches(ordinal) && sig == "season" -> {
                    if (numero == 0) numero = w.filter { it.isDigit() }.toInt()
                    todas.add(w); todas.add(sig)
                    i += 2
                }
                i > 0 && w.matches(temporadaS) -> {
                    if (numero == 0) numero = w.drop(1).toInt()
                    todas.add(w)
                    i++
                }
                i > 0 && w.matches(soloNumero) -> {
                    if (numero == 0) numero = w.toInt()
                    todas.add(w)
                    i++
                }
                i > 0 && ROMANOS.containsKey(w) && (i == t.size - 1 || t[i + 1] in PALABRAS_IDIOMA) -> {
                    if (numero == 0) numero = ROMANOS[w] ?: 0
                    todas.add(w)
                    i++
                }
                else -> {
                    if (w == "movie" || w == "pelicula" || w == "film") tipo = "Película"
                    else if (w == "ova" || w == "oad") tipo = "OVA"
                    else if (w == "special" || w == "especial") tipo = "Especial"
                    if (i < nPrincipal) claves.add(w)
                    todas.add(w)
                    i++
                }
            }
        }
        val completa = todas.joinToString(" ")
        val clave = claves.joinToString(" ")
        val conSubtitulo = nPrincipal < t.size
        return when {
            tipo == "Película" -> InfoSaga(clave, 500, "Película", completa, idioma)
            tipo == "OVA" -> InfoSaga(clave, 600, "OVA", completa, idioma)
            tipo == "Especial" -> InfoSaga(clave, 700, "Especial", completa, idioma)
            numero == 0 && conSubtitulo -> InfoSaga(clave, 800, "Relacionado", completa, idioma)
            else -> {
                val n = if (numero == 0) 1 else numero
                InfoSaga(clave, n, "Temporada $n", completa, idioma)
            }
        }
    }

    /** Entradas de la misma saga que [titulo] dentro de UNA fuente (sin repetir versiones de idioma). */
    private fun sagaDeFuente(fuente: String, titulo: String): List<Pair<Item, InfoSaga>> {
        if (fuente.isBlank()) return emptyList()
        val actual = normalizarTitulo(titulo)
        val yo = infoSaga(titulo)
        val base = yo.clave
        if (base.length < 4) return emptyList()
        val palabras = base.split(" ")
        val consultas = linkedSetOf(base)
        if (palabras.size > 3) consultas.add(palabras.take(3).joinToString(" "))
        if (palabras.size > 2) consultas.add(palabras.take(2).joinToString(" "))

        val salida = LinkedHashMap<String, Pair<Item, InfoSaga>>()
        for (c in consultas) {
            val encontrados = try { buscarUnaFuente(fuente.trim(), c) } catch (_: Exception) { continue }
            for (item in encontrados) {
                if (normalizarTitulo(item.titulo) == actual) continue
                val info = infoSaga(item.titulo)
                if (info.clave != base && !info.clave.startsWith("$base ")) continue
                // Misma temporada en otra versión (por ejemplo "Ajin" y "Ajin Latino"): no es otra temporada
                if (info.etiqueta == yo.etiqueta && info.etiqueta.startsWith("Temporada")) continue
                val previo = salida[info.completa]
                // Si hay varias versiones del mismo título, se prefiere la del mismo idioma que la ficha actual
                if (previo == null || (info.idioma == yo.idioma && previo.second.idioma != yo.idioma)) {
                    salida[info.completa] = item to info
                }
            }
            if (salida.size >= 2) break
        }
        return salida.values.sortedWith(compareBy<Pair<Item, InfoSaga>>({ it.second.orden }, { it.first.titulo })).toList()
    }

    /**
     * Temporadas/partes de la misma saga dentro del MISMO módulo (para "Relacionados").
     * Sirve para cualquier módulo sin que cada uno declare sus relacionados.
     * Debe llamarse desde un hilo secundario (hace peticiones de red).
     */
    fun buscarSaga(fuente: String, titulo: String): List<Relacionado> =
        sagaDeFuente(fuente, titulo).map { (item, info) ->
            Relacionado(
                titulo = item.titulo,
                relacion = info.etiqueta,
                portada = item.portada,
                id = item.id,
                fuente = item.fuente.ifBlank { fuente.trim() }
            )
        }

    /**
     * Lo mismo, pero en los DEMÁS módulos instalados y activos. Solo devuelve lo que el módulo
     * actual no tiene (otras temporadas), marcado con el nombre del módulo donde se encontró.
     */
    fun buscarSagaOtrosModulos(
        prefs: SharedPreferences,
        fuenteActual: String,
        titulo: String,
        yaEncontrados: List<Relacionado>
    ): List<Relacionado> {
        val yo = infoSaga(titulo)
        val vistos = HashSet<String>()
        vistos.add(yo.etiqueta)
        yaEncontrados.forEach { vistos.add(it.relacion); vistos.add(normalizarTitulo(it.titulo)) }
        val salida = ArrayList<Relacionado>()
        val modulos = try { leerInstalados(prefs).filter { it.activo && it.valor.trim() != fuenteActual.trim() } } catch (_: Exception) { emptyList() }
        for (m in modulos.take(8)) {
            val encontrados = try { sagaDeFuente(m.valor, titulo) } catch (_: Exception) { continue }
            for ((item, info) in encontrados) {
                val etiquetaUnica = info.etiqueta != "Relacionado"
                if (etiquetaUnica && info.etiqueta in vistos) continue
                if (normalizarTitulo(item.titulo) in vistos) continue
                vistos.add(normalizarTitulo(item.titulo))
                if (etiquetaUnica) vistos.add(info.etiqueta)
                salida.add(
                    Relacionado(
                        titulo = item.titulo,
                        relacion = info.etiqueta + " · " + m.nombre,
                        portada = item.portada,
                        id = item.id,
                        fuente = item.fuente.ifBlank { m.valor.trim() }
                    )
                )
            }
        }
        return salida
    }

    private fun buscarUnaFuente(fuente: String, consulta: String): List<Item> {
        val texto = if (fuente.trimStart().startsWith("http", true)) {
            val conexion = URL(fuente.trim()).openConnection() as java.net.HttpURLConnection
            conexion.connectTimeout = 12000
            conexion.readTimeout = 15000
            conexion.instanceFollowRedirects = true
            conexion.setRequestProperty("User-Agent", "AniKai/1.0")
            try {
                if (conexion.responseCode !in 200..299) return emptyList()
                conexion.inputStream.bufferedReader().use { it.readText() }
            } finally {
                conexion.disconnect()
            }
        } else fuente

        val limpio = texto.trim()
        if (limpio.startsWith("{")) {
            val raiz = JSONObject(limpio)
            if (raiz.has("items")) {
                val modulo = ModuloParser.parse(limpio)
                return modulo.items.filter { coincideTitulo(it.titulo, consulta) }
            }
        }
        return Motores.buscar(limpio, consulta)
    }

    // Títulos que llegaron después (por ejemplo, al filtrar por género): se pueden abrir igual
    fun agregarARegistro(nuevos: List<Item>) {
        registro = registro + nuevos
    }

    /**
     * Busca un título relacionado en TODOS los módulos instalados y activos.
     * Acepta módulos KuroAnime (Rhino), AnimeHub (WebView), catálogos JSON
     * e índices JSON que contienen varias fuentes.
     * Debe llamarse desde un hilo secundario porque puede realizar peticiones de red.
     */
    fun buscarEnTodos(
        prefs: SharedPreferences,
        consulta: String,
        fuenteActual: String = ""
    ): Item? {
        val objetivo = normalizarTitulo(consulta)
        if (objetivo.isBlank()) return null

        // Primero aprovechamos los elementos ya cargados en memoria.
        registro.firstOrNull { normalizarTitulo(it.titulo) == objetivo }?.let { return it }

        val fuentes = leerInstalados(prefs)
            .filter { it.activo }
            .map { it.valor }
            .toMutableList()
        // Incluye la fuente de la ficha aunque el usuario la haya desactivado mientras estaba abierta.
        if (fuenteActual.isNotBlank() && fuenteActual !in fuentes) fuentes.add(0, fuenteActual)

        val encontrados = mutableListOf<Item>()
        val visitadas = HashSet<String>()
        for (fuente in fuentes) {
            try {
                buscarEnFuente(fuente, consulta, encontrados, visitadas, 0)
                val exacto = encontrados.firstOrNull { normalizarTitulo(it.titulo) == objetivo }
                if (exacto != null) {
                    agregarARegistro(listOf(exacto))
                    return exacto
                }
            } catch (_: Exception) {
                // Un módulo que falle no debe impedir buscar en los demás.
            }
        }

        // Solo aceptamos coincidencias parciales claras; nunca abrimos el primer resultado al azar.
        val parcial = encontrados
            .distinctBy { normalizarTitulo(it.titulo) + "|" + it.fuente }
            .firstOrNull {
                val t = normalizarTitulo(it.titulo)
                t.length >= 4 && (t.contains(objetivo) || objetivo.contains(t))
            }
        if (parcial != null) agregarARegistro(listOf(parcial))
        return parcial
    }

    private fun buscarEnFuente(
        fuenteOriginal: String,
        consulta: String,
        salida: MutableList<Item>,
        visitadas: MutableSet<String>,
        profundidad: Int
    ) {
        if (profundidad > 3 || fuenteOriginal.isBlank()) return
        val clave = fuenteOriginal.hashCode().toString()
        if (!visitadas.add(clave)) return

        val texto = if (fuenteOriginal.trimStart().startsWith("http", true)) {
            val conexion = URL(fuenteOriginal.trim()).openConnection() as java.net.HttpURLConnection
            conexion.connectTimeout = 12000
            conexion.readTimeout = 15000
            conexion.instanceFollowRedirects = true
            conexion.setRequestProperty("User-Agent", "AniKai/1.0")
            try {
                if (conexion.responseCode !in 200..299) return
                conexion.inputStream.bufferedReader().use { it.readText() }
            } finally {
                conexion.disconnect()
            }
        } else fuenteOriginal

        val limpio = texto.trim()
        if (limpio.startsWith("{")) {
            val raiz = JSONObject(limpio)
            val indice = raiz.optJSONArray("modulos")
            if (indice != null) {
                for (i in 0 until indice.length()) {
                    buscarEnFuente(indice.optString(i), consulta, salida, visitadas, profundidad + 1)
                }
                return
            }
            // Los módulos JSON contienen un catálogo estático: se filtra por título.
            if (raiz.has("items")) {
                val modulo = ModuloParser.parse(limpio)
                salida.addAll(modulo.items.filter { coincideTitulo(it.titulo, consulta) })
                return
            }
        }

        // Motores.buscar detecta automáticamente si el módulo usa Rhino o AnimeHub/WebView.
        salida.addAll(Motores.buscar(limpio, consulta))
    }

    private fun coincideTitulo(titulo: String, consulta: String): Boolean {
        val a = normalizarTitulo(titulo)
        val b = normalizarTitulo(consulta)
        return a == b || (a.length >= 4 && (a.contains(b) || b.contains(a)))
    }

    private fun normalizarTitulo(valor: String): String =
        java.text.Normalizer.normalize(valor.lowercase(), java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()
            .replace(Regex("\\s+"), " ")

    // ---- Módulo AnimeAV1 integrado en la app ----
    private const val VERSION_INTEGRADO = 5
    private const val MARCA_INTEGRADO = "// AnimeAV1 (módulo integrado en KuroAnime)"

    // Instala (o actualiza) el módulo AnimeAV1 que viene dentro de la app y lo deja de primero.
    // Los demás módulos de AnimeAV1 que ya tenías se desactivan (no se borran) para no ver todo repetido.
    @Synchronized
    fun asegurarIntegrado(prefs: SharedPreferences) {
        migrarCategorias(prefs)
        if (prefs.getInt("integrado_av1", 0) >= VERSION_INTEGRADO) return
        try {
            val codigo = KuroApp.contexto.assets.open("animeav1.js")
                .bufferedReader().use { it.readText() }
            val lista = leerInstalados(prefs)
            val previo = lista.firstOrNull { it.valor.startsWith(MARCA_INTEGRADO) }
            val activo = previo?.activo ?: true
            lista.removeAll { it.valor.startsWith(MARCA_INTEGRADO) }
            for (m in lista) {
                if (m.nombre.contains("animeav1", ignoreCase = true)) m.activo = false
            }
            lista.add(0, Instalado(nuevoId(), "AnimeAV1", "Anime", "codigo", codigo, activo))
            guardarInstalados(prefs, lista)
            prefs.edit().putInt("integrado_av1", VERSION_INTEGRADO).apply()
        } catch (e: Exception) {
            // si falla, se intentará la próxima vez que abras la app
        }
    }

    private fun nuevoId(): String = UUID.randomUUID().toString().take(8)

    private fun nombreDeUrl(u: String): String {
        val n = u.substringAfterLast("/").removeSuffix(".json").removeSuffix(".js")
        return if (n.isEmpty()) u else n
    }

    fun leerInstalados(prefs: SharedPreferences): MutableList<Instalado> {
        val lista = mutableListOf<Instalado>()
        val guardado = prefs.getString("mods2", null)
        if (guardado != null) {
            val arr = JSONArray(guardado)
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                lista.add(
                    Instalado(
                        o.getString("id"),
                        o.getString("nombre"),
                        o.optString("categoria", "Anime"),
                        o.getString("tipo"),
                        o.getString("valor"),
                        o.optBoolean("activo", true)
                    )
                )
            }
        } else {
            // Migración desde la lista antigua de URLs
            val viejas = mutableListOf<String>()
            val g = prefs.getString("modulos", null)
            if (g != null) {
                val arr = JSONArray(g)
                for (i in 0 until arr.length()) viejas.add(arr.getString(i))
            } else {
                val v = prefs.getString("url", "") ?: ""
                if (v.isNotEmpty()) viejas.add(v)
            }
            for (u in viejas) {
                lista.add(Instalado(nuevoId(), nombreDeUrl(u), "Anime", "url", u, true))
            }
            if (lista.isNotEmpty()) guardarInstalados(prefs, lista)
        }
        return lista
    }

    fun guardarInstalados(prefs: SharedPreferences, lista: List<Instalado>) {
        val arr = JSONArray()
        for (m in lista) {
            val o = JSONObject()
            o.put("id", m.id)
            o.put("nombre", m.nombre)
            o.put("categoria", m.categoria)
            o.put("tipo", m.tipo)
            o.put("valor", m.valor)
            o.put("activo", m.activo)
            arr.put(o)
        }
        prefs.edit()
            .putString("mods2", arr.toString())
            .putInt("modulos_ver", prefs.getInt("modulos_ver", 0) + 1)
            .apply()
    }

    // Lo que MainActivity carga: URLs o el texto del módulo, solo de los activos
    fun leerUrls(prefs: SharedPreferences): MutableList<String> =
        leerInstalados(prefs).filter { it.activo }.map { it.valor }.toMutableList()

    fun instalarTexto(prefs: SharedPreferences, texto: String, categoria: String? = null): String {
        val t = texto.trim()
        if (t.isEmpty()) throw IllegalArgumentException("Está vacío")
        val lista = leerInstalados(prefs)

        if (t.startsWith("http")) {
            if (lista.any { it.valor == t }) throw IllegalArgumentException("Ya está instalado")
            val nombre = nombreDeUrl(t)
            lista.add(Instalado(nuevoId(), nombre, categoria ?: detectarCategoria(nombre, t), "url", t, true))
            guardarInstalados(prefs, lista)
            return nombre
        }

        val nombre = if (t.startsWith("{")) {
            // Módulo JSON
            val raiz = JSONObject(t)
            if (raiz.has("modulos")) {
                raiz.optString("nombre", "Índice de módulos")
            } else {
                ModuloParser.parse(t).nombre
            }
        } else {
            // Módulo JavaScript
            Motores.nombreDe(t)
        }
        lista.add(Instalado(nuevoId(), nombre, categoria ?: detectarCategoria(nombre, t.take(4000)), "codigo", t, true))
        guardarInstalados(prefs, lista)
        return nombre
    }

    fun cambiarCategoria(prefs: SharedPreferences, id: String, categoria: String) {
        val lista = leerInstalados(prefs)
        lista.firstOrNull { it.id == id }?.categoria = categoria
        guardarInstalados(prefs, lista)
    }

    fun alternarActivo(prefs: SharedPreferences, id: String) {
        val lista = leerInstalados(prefs)
        val m = lista.firstOrNull { it.id == id } ?: return
        m.activo = !m.activo
        guardarInstalados(prefs, lista)
    }

    fun eliminar(prefs: SharedPreferences, id: String) {
        val lista = leerInstalados(prefs)
        lista.removeAll { it.id == id }
        guardarInstalados(prefs, lista)
    }

    fun cargarTodo(fuentes: List<String>): Resultado {
        // Los módulos se cargan a la vez (máximo 4), no uno detrás de otro
        val pool = java.util.concurrent.Executors.newFixedThreadPool(4)
        val tareas = fuentes.map { f ->
            pool.submit(java.util.concurrent.Callable {
                val m = mutableListOf<Modulo>()
                val e = mutableListOf<String>()
                cargarUna(f, true, m, e)
                Pair(m.toList(), e.toList())
            })
        }
        val modulos = mutableListOf<Modulo>()
        val errores = mutableListOf<String>()
        for (t in tareas) {
            val r = t.get()
            modulos.addAll(r.first)
            errores.addAll(r.second)
        }
        pool.shutdown()
        // Si todo falló (sin internet, por ejemplo) se conserva el catálogo anterior
        if (modulos.isNotEmpty()) registro = modulos.flatMap { it.items }
        return Resultado(modulos, errores)
    }

    // ---- Catálogo guardado en disco: al abrir la app se muestra al instante ----
    private fun firma(fuentes: List<String>): String =
        fuentes.joinToString("\u0001").hashCode().toString()

    fun guardarCache(fuentes: List<String>, r: Resultado) {
        try {
            val raiz = JSONObject()
            raiz.put("firma", firma(fuentes))
            val arr = JSONArray()
            for (m in r.modulos) {
                val mo = JSONObject()
                mo.put("nombre", m.nombre)
                mo.put("fuente", m.fuente.ifEmpty { m.items.firstOrNull()?.fuente ?: "" })
                mo.put("icono", m.icono)
                mo.put("version", m.version)
                val fArr = JSONArray()
                for (f in m.filtros) {
                    val fo = JSONObject()
                    fo.put("k", f.clave)
                    fo.put("n", f.nombre)
                    val oa = JSONArray()
                    for ((on, oi) in f.opciones) {
                        oa.put(JSONObject().put("n", on).put("i", oi))
                    }
                    fo.put("o", oa)
                    fArr.put(fo)
                }
                mo.put("filtros", fArr)
                val lista = JSONArray()
                for (item in m.items) {
                    val o = JSONObject()
                    o.put("titulo", item.titulo)
                    o.put("portada", item.portada)
                    o.put("descripcion", item.descripcion)
                    o.put("modulo", item.modulo)
                    o.put("tipo", item.tipo)
                    o.put("estado", item.estado)
                    o.put("ultimo", item.ultimo)
                    o.put("id", item.id)
                    o.put("generos", JSONArray(item.generos))
                    val rels = JSONArray()
                    for (rel in item.relacionados) {
                        val aliases = JSONArray()
                        rel.titulosAlternativos.forEach { aliases.put(it) }
                        rels.put(JSONObject().put("titulo", rel.titulo).put("relacion", rel.relacion).put("portada", rel.portada).put("id", rel.id).put("fuente", rel.fuente).put("titulosAlternativos", aliases))
                    }
                    o.put("relacionados", rels)
                    o.put("ep", JSONArray(ModuloParser.episodiosAJson(item.episodios)))
                    lista.put(o)
                }
                mo.put("items", lista)
                arr.put(mo)
            }
            raiz.put("modulos", arr)
            File(KuroApp.contexto.filesDir, "catalogo.json").writeText(raiz.toString())
        } catch (e: Exception) {
            // sin caché, no pasa nada
        }
    }

    fun leerCache(fuentes: List<String>): Resultado? {
        try {
            val f = File(KuroApp.contexto.filesDir, "catalogo.json")
            if (!f.exists()) return null
            val raiz = JSONObject(f.readText())
            if (raiz.optString("firma") != firma(fuentes)) return null
            val modulos = mutableListOf<Modulo>()
            val arr = raiz.getJSONArray("modulos")
            for (i in 0 until arr.length()) {
                val mo = arr.getJSONObject(i)
                val fuente = mo.optString("fuente", "")
                val its = mo.getJSONArray("items")
                val lista = mutableListOf<Item>()
                for (j in 0 until its.length()) {
                    val o = its.getJSONObject(j)
                    val gs = mutableListOf<String>()
                    val ga = o.optJSONArray("generos")
                    if (ga != null) for (k in 0 until ga.length()) gs.add(ga.getString(k))
                    val rels = mutableListOf<Relacionado>()
                    val ra = o.optJSONArray("relacionados")
                    if (ra != null) for (r in 0 until ra.length()) {
                        val ro = ra.optJSONObject(r) ?: continue
                        rels.add(Relacionado(ro.optString("titulo"), ro.optString("relacion"), ro.optString("portada"), ro.optString("id"), ro.optString("fuente"), (ro.optJSONArray("titulosAlternativos")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList())))
                    }
                    lista.add(
                        Item(
                            titulo = o.getString("titulo"),
                            episodios = ModuloParser.episodiosDeJson(
                                (o.optJSONArray("ep") ?: JSONArray()).toString()
                            ),
                            portada = o.optString("portada", ""),
                            descripcion = o.optString("descripcion", ""),
                            modulo = o.optString("modulo", ""),
                            generos = gs,
                            tipo = o.optString("tipo", ""),
                            estado = o.optString("estado", ""),
                            ultimo = o.optString("ultimo", ""),
                            id = o.optString("id", ""),
                            fuente = fuente,
                            relacionados = rels
                        )
                    )
                }
                val filtros = mutableListOf<Filtro>()
                val fArr = mo.optJSONArray("filtros")
                if (fArr != null) {
                    for (k in 0 until fArr.length()) {
                        val fo = fArr.optJSONObject(k) ?: continue
                        val oa = fo.optJSONArray("o") ?: continue
                        val ops = mutableListOf<Pair<String, String>>()
                        for (q in 0 until oa.length()) {
                            val oo = oa.optJSONObject(q) ?: continue
                            ops.add(Pair(oo.optString("n"), oo.optString("i")))
                        }
                        filtros.add(Filtro(fo.optString("k"), fo.optString("n"), ops))
                    }
                }
                modulos.add(
                    Modulo(
                        mo.getString("nombre"), lista, fuente, filtros,
                        mo.optString("icono", ""), mo.optString("version", "")
                    )
                )
            }
            if (modulos.isEmpty()) return null
            registro = modulos.flatMap { it.items }
            return Resultado(modulos, emptyList())
        } catch (e: Exception) {
            return null
        }
    }

    private fun cargarUna(
        fuente: String,
        permitirIndice: Boolean,
        modulos: MutableList<Modulo>,
        errores: MutableList<String>
    ) {
        val esUrl = fuente.trimStart().startsWith("http")
        try {
            val texto = if (esUrl) URL(fuente.trim()).readText() else fuente
            if (texto.trimStart().startsWith("{")) {
                val raiz = JSONObject(texto)
                val indice = raiz.optJSONArray("modulos")
                if (indice != null) {
                    if (permitirIndice) {
                        for (i in 0 until indice.length()) {
                            cargarUna(indice.getString(i), false, modulos, errores)
                        }
                    }
                } else {
                    modulos.add(ModuloParser.parse(texto))
                }
            } else {
                modulos.add(Motores.cargar(texto))
            }
        } catch (e: Exception) {
            val etiqueta = if (esUrl) fuente.substringAfterLast("/") else "módulo pegado"
            errores.add(etiqueta + ": " + (e.message ?: "error"))
        }
    }
}
