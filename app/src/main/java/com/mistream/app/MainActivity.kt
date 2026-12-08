package com.mistream.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.DragEvent
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.AbsListView
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.GridView
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.PopupMenu
import android.widget.Toast
import org.json.JSONObject
import org.json.JSONArray

class MainActivity : Activity() {

    private lateinit var prefs: SharedPreferences
    private lateinit var cabecera: LinearLayout
    private lateinit var filtros: LinearLayout
    private lateinit var scrollFiltros: HorizontalScrollView
    private lateinit var buscador: EditText
    private lateinit var titulo: TextView
    private lateinit var grilla: GridView
    private lateinit var accionesFavoritos: LinearLayout
    private lateinit var tabsCarpetas: LinearLayout
    private lateinit var textoLogo: TextView
    private lateinit var logoAnikai: ImageView
    private lateinit var menuFavoritos: TextView
    private lateinit var pModulo: TextView
    private val pestanas = mutableListOf<TextView>()

    private var pestana = 0
    private var carpetaFavoritos: String? = null

    // Botón "Cargar más" del inicio: va trayendo los días anteriores (o más páginas si el módulo no tiene días)
    private lateinit var botonMas: TextView
    private var itemsMas: List<Item> = emptyList()
    private var paginaMas = 1
    private var cargandoMas = false
    private var tokenMas = 0
    private var alFinal = false
    private var paginaCatalogo = 0
    private var todos: List<Item> = emptyList()
    private var nombresModulos: List<String> = emptyList()
    private var moduloSel: String? = null
    private var visibles: List<Item> = emptyList()
    private var versionCargada = -1
    private var modulosCargados: List<Modulo> = emptyList()

    // Filtros locales (solo si ningún módulo trae los filtros de su sitio): Género / Tipo / Estado
    private val generosSel = mutableSetOf<String>()
    private val tiposSel = mutableSetOf<String>()
    private val estadosSel = mutableSetOf<String>()

    // Filtros del propio sitio: nombre del filtro ("Género") -> opción elegida ("Acción").
    // El sitio hace el filtrado, así que trae todas las páginas y no solo lo ya cargado.
    private val seleccion = LinkedHashMap<String, String>()
    private var itemsFiltro: List<Item> = emptyList()
    private var paginaFiltro = 1
    private var cargandoFiltro = false
    private var finFiltro = false
    private var tokenFiltro = 0

    // Búsqueda por nombre en el sitio de cada módulo
    private val handler = Handler(Looper.getMainLooper())
    private val lanzarBusqueda = Runnable { iniciarBusqueda() }
    private var consulta = ""
    private var itemsBusqueda: List<Item> = emptyList()
    private var paginaBusqueda = 1
    private var cargandoBusqueda = false
    private var finBusqueda = false
    private var tokenBusqueda = 0

    // Un filtro tal como lo ve la persona, con las opciones de todos los módulos que lo tienen:
    // opción -> lista de (módulo, parámetro del sitio, valor en el sitio)
    private class FiltroUI(val nombre: String) {
        val opciones = LinkedHashMap<String, MutableList<Triple<Modulo, String, String>>>()
    }

    private fun dp(v: Int) = Ui.dp(this, v)

    private fun lpPildora(): LinearLayout.LayoutParams {
        val p = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        p.setMargins(0, 0, dp(8), 0)
        return p
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences("mistream", MODE_PRIVATE)
        // Al abrir la app de cero siempre se empieza en AnimeAV1 (no en el último módulo usado).
        // Si la pantalla solo se recrea (girar el teléfono), se conserva el módulo elegido.
        if (savedInstanceState == null) prefs.edit().remove("modulo_sel").apply()
        Repositorio.asegurarIntegrado(prefs)
        Catalogo.actualizarInstalados(prefs)
        leerPedidoGenero(intent)

        val raiz = LinearLayout(this)
        raiz.orientation = LinearLayout.VERTICAL
        raiz.setBackgroundColor(Ui.FONDO)

        val contenido = LinearLayout(this)
        contenido.orientation = LinearLayout.VERTICAL
        contenido.setPadding(dp(14), dp(40), dp(14), 0)

        // Cabecera: logo + selector de módulo
        cabecera = LinearLayout(this)
        cabecera.orientation = LinearLayout.HORIZONTAL
        cabecera.gravity = Gravity.CENTER_VERTICAL

        val logo = LinearLayout(this)
        logo.orientation = LinearLayout.HORIZONTAL
        // Título "Favoritos" (solo en esa pestaña) y logo Anikai (en las demás)
        val kuro = TextView(this)
        textoLogo = kuro
        kuro.text = "Favoritos"
        kuro.setTextColor(Color.WHITE)
        kuro.textSize = 28f
        kuro.setTypeface(null, Typeface.BOLD)
        kuro.visibility = View.GONE
        // Logo "Anikai" (el mismo del ícono, adaptado al fondo oscuro)
        val anikai = ImageView(this)
        anikai.setImageResource(R.drawable.logo_anikai)
        anikai.adjustViewBounds = true
        anikai.contentDescription = "Anikai"
        anikai.layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(58))
        logoAnikai = anikai
        logo.gravity = Gravity.CENTER_VERTICAL
        logo.addView(kuro)
        logo.addView(anikai)
        cabecera.addView(
            logo,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        )

        pModulo = Ui.pildora(this, "Módulos ▾")
        cabecera.addView(pModulo)
        menuFavoritos = TextView(this).apply {
            text = "☰"; textSize = 27f; gravity = Gravity.CENTER
            setTextColor(Color.WHITE); visibility = View.GONE
            setPadding(dp(12), dp(4), dp(4), dp(4))
            setOnClickListener { mostrarMenuCopia(it) }
        }
        cabecera.addView(menuFavoritos)
        contenido.addView(cabecera)

        // Buscador (solo en la pestaña Buscar)
        buscador = EditText(this)
        buscador.hint = "Buscar título..."
        buscador.setHintTextColor(Ui.GRIS)
        buscador.setTextColor(Color.WHITE)
        buscador.setSingleLine()
        buscador.imeOptions = EditorInfo.IME_ACTION_SEARCH
        buscador.background = Ui.fondo(this, Ui.PILDORA, 22, Ui.BORDE)
        buscador.setPadding(dp(16), dp(10), dp(16), dp(10))
        buscador.visibility = View.GONE
        val lpBuscador = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        lpBuscador.topMargin = dp(4)
        contenido.addView(buscador, lpBuscador)

        // Filtros: uno por cada filtro que tenga el sitio del módulo (Género, Tipo, Estado, Año...)
        filtros = LinearLayout(this)
        filtros.orientation = LinearLayout.HORIZONTAL
        scrollFiltros = HorizontalScrollView(this)
        scrollFiltros.isHorizontalScrollBarEnabled = false
        scrollFiltros.addView(
            filtros,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        )
        val lpFiltros = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        lpFiltros.topMargin = dp(14)
        contenido.addView(scrollFiltros, lpFiltros)

        // Título de sección
        titulo = TextView(this)
        titulo.setTextColor(Color.WHITE)
        titulo.textSize = 20f
        titulo.setTypeface(null, Typeface.BOLD)
        titulo.setPadding(dp(2), dp(18), 0, dp(10))
        contenido.addView(titulo)

        val accionesFav = LinearLayout(this)
        accionesFav.orientation = LinearLayout.HORIZONTAL
        accionesFav.visibility = View.GONE
        accionesFavoritos = accionesFav
        contenido.addView(accionesFav)

        val scrollCarpetas = HorizontalScrollView(this)
        scrollCarpetas.isHorizontalScrollBarEnabled = false
        tabsCarpetas = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        scrollCarpetas.addView(tabsCarpetas)
        scrollCarpetas.visibility = View.GONE
        contenido.addView(scrollCarpetas)
        scrollCarpetas.tag = "tabs_carpetas"

        // Cuadrícula
        grilla = GridView(this)
        grilla.numColumns = 3
        grilla.horizontalSpacing = dp(10)
        grilla.verticalSpacing = dp(14)
        grilla.selector = ColorDrawable(Color.TRANSPARENT)
        grilla.setPadding(0, 0, 0, dp(8))
        // El último renglón sube por encima del botón para que no lo tape
        grilla.clipToPadding = false
        grilla.setPadding(0, 0, 0, dp(84))

        botonMas = TextView(this)
        botonMas.text = "Cargar más"
        botonMas.setTextColor(Color.WHITE)
        botonMas.textSize = 18f
        botonMas.setTypeface(null, Typeface.BOLD)
        botonMas.gravity = Gravity.CENTER
        botonMas.background = Ui.fondo(this, Ui.PILDORA, 18)
        botonMas.visibility = View.GONE
        botonMas.setOnClickListener { cargarMas() }

        val marcoGrilla = FrameLayout(this)
        marcoGrilla.addView(
            grilla,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        val lpMas = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, dp(56), Gravity.BOTTOM
        )
        lpMas.bottomMargin = dp(12)
        marcoGrilla.addView(botonMas, lpMas)
        contenido.addView(
            marcoGrilla,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
            )
        )

        // Barra inferior
        val barra = LinearLayout(this)
        barra.orientation = LinearLayout.HORIZONTAL
        barra.setBackgroundColor(Ui.BARRA)
        barra.setPadding(0, dp(8), 0, dp(10))
        val nombres = listOf("⌂\nInicio", "🔍\nBuscar", "★\nFavoritos", "⚙\nMódulos")
        for ((i, n) in nombres.withIndex()) {
            val t = TextView(this)
            t.text = n
            t.gravity = Gravity.CENTER
            t.textSize = 12f
            t.setTypeface(null, Typeface.BOLD)
            t.setOnClickListener { seleccionar(i) }
            pestanas.add(t)
            barra.addView(
                t,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            )
        }

        raiz.addView(
            contenido,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
            )
        )
        raiz.addView(
            barra,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )
        setContentView(raiz)

        // Acciones
        pModulo.setOnClickListener { dialogoModulo() }

        buscador.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, st: Int, c: Int, a: Int) {}
            override fun onTextChanged(s: CharSequence?, st: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: Editable?) {
                // Espera un momento a que termines de escribir antes de buscar en el sitio
                handler.removeCallbacks(lanzarBusqueda)
                handler.postDelayed(lanzarBusqueda, 450)
            }
        })
        buscador.setOnEditorActionListener { _, accion, _ ->
            if (accion == EditorInfo.IME_ACTION_SEARCH) {
                handler.removeCallbacks(lanzarBusqueda)
                iniciarBusqueda()
                true
            } else false
        }

        grilla.setOnItemClickListener { _, _, pos, _ ->
            if (pos in visibles.indices) abrirDetalle(visibles[pos])
        }

        // Al llegar al final se piden más títulos (filtro del sitio o búsqueda)
        grilla.setOnScrollListener(object : AbsListView.OnScrollListener {
            override fun onScrollStateChanged(view: AbsListView?, scrollState: Int) {}
            override fun onScroll(view: AbsListView?, first: Int, visible: Int, total: Int) {
                alFinal = total > 0 && first + visible >= total
                mostrarBotonMas()
                if (total <= 0 || first + visible < total - 3) return
                if (pestana == 0 && seleccion.isNotEmpty() && !cargandoFiltro && !finFiltro) {
                    cargarFiltro(false)
                } else if (pestana == 1 && consulta.isNotEmpty() && !cargandoBusqueda && !finBusqueda) {
                    cargarBusqueda(false)
                }
            }
        })

        actualizar()
    }

    // ---------- Tocar un género en la ficha de un anime: se abre el catálogo del módulo con ese género ----------
    private var pendienteGenero: String? = null
    private var pendienteModulo: String? = null

    private fun leerPedidoGenero(i: Intent?) {
        val g = i?.getStringExtra("filtro_genero") ?: return
        pendienteGenero = g
        pendienteModulo = i.getStringExtra("filtro_modulo")
        i.removeExtra("filtro_genero")
        i.removeExtra("filtro_modulo")
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        leerPedidoGenero(intent)
        aplicarGeneroPendiente()
    }

    private fun normalizarGenero(s: String): String =
        java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "").lowercase().replace(Regex("[^a-z0-9]"), "")

    private fun aplicarGeneroPendiente() {
        val genero = pendienteGenero ?: return
        if (modulosCargados.isEmpty()) return // se aplica cuando terminen de cargar los módulos
        val modulo = pendienteModulo
        pendienteGenero = null
        pendienteModulo = null
        // Se vuelve al módulo del anime (si sigue instalado)
        if (!modulo.isNullOrEmpty() && modulo != moduloSel && modulosCargados.any { it.nombre == modulo }) {
            moduloSel = modulo
            prefs.edit().putString("modulo_sel", modulo).apply()
            pModulo.text = modulo + " ▾"
            generosSel.clear(); tiposSel.clear(); estadosSel.clear()
        }
        seleccion.clear()
        pestana = 0
        val buscado = normalizarGenero(genero)
        val filtro = filtrosRemotos().firstOrNull { Regex("g[eé]nero|categor|genre").containsMatchIn(it.nombre.lowercase()) }
        val opcion = filtro?.opciones?.keys?.let { claves ->
            claves.firstOrNull { normalizarGenero(it) == buscado }
                ?: claves.firstOrNull { val n = normalizarGenero(it); n.isNotEmpty() && (n.contains(buscado) || buscado.contains(n)) }
        }
        generoDirecto = null
        generoExtra = null
        if (filtro == null) {
            // El módulo no tiene filtro de género: búsqueda por nombre + títulos cargados con ese género
            buscarGeneroExtra(genero)
            return
        }
        if (opcion == null) {
            // El módulo tiene filtro de género pero no esa opción: se pide directo al sitio con el slug del género
            val slug = slugGenero(genero)
            if (slug.isEmpty()) { buscarGeneroExtra(genero); return }
            generoDirecto = Pair(genero, slug)
            seleccion[filtro.nombre] = genero
            aplicarSeleccion()
            return
        }
        seleccion[filtro.nombre] = opcion
        aplicarSeleccion()
    }

    // Género pedido que el módulo no trae en sus filtros: (nombre, slug) para probarlo directo en el sitio
    private var generoDirecto: Pair<String, String>? = null

    private fun slugGenero(s: String): String =
        java.text.Normalizer.normalize(s.trim(), java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "").lowercase()
            .replace(Regex("[^a-z0-9]+"), "-").trim('-')

    // Género que el módulo no trae como filtro: se busca por su nombre en el módulo y además se muestran
    // los títulos ya cargados que declaren ese género.
    private var generoExtra: String? = null

    private fun buscarGeneroExtra(genero: String) {
        generoExtra = genero
        seleccionar(1)
        buscador.setText(genero)
        handler.removeCallbacks(lanzarBusqueda)
        iniciarBusqueda()
    }

    override fun onResume() {
        super.onResume()
        CrashLog.mostrarSiHay(this)
        val urls = Repositorio.leerUrls(prefs)
        val ver = prefs.getInt("modulos_ver", 0)
        if (ver != versionCargada) {
            versionCargada = ver
            recargar(urls)
        } else if (pestana == 2) {
            actualizar()
        }
    }

    private fun seleccionar(i: Int) {
        if (i == 3) {
            startActivity(Intent(this, ModulosActivity::class.java))
            return
        }
        pestana = i
        if (i == 2 && carpetaFavoritos == null) carpetaFavoritos = Favoritos.nombresCarpetas(prefs).firstOrNull()
        actualizar()
    }

    private fun recargar(urls: List<String>) {
        if (urls.isEmpty()) {
            todos = emptyList()
            nombresModulos = emptyList()
            actualizar()
            return
        }
        titulo.text = "Cargando módulos..."
        Thread {
            // 1) El catálogo de la última vez se muestra al instante
            val guardado = Repositorio.leerCache(urls)
            if (guardado != null) runOnUiThread { aplicarResultado(guardado) }
            // 2) Se actualiza con lo más nuevo
            val r = Repositorio.cargarTodo(urls)
            if (r.modulos.isNotEmpty()) Repositorio.guardarCache(urls, r)
            runOnUiThread {
                if (r.modulos.isNotEmpty() || guardado == null) aplicarResultado(r)
                if (r.errores.isNotEmpty()) {
                    Toast.makeText(
                        this,
                        "No cargó: " + r.errores.joinToString(" | "),
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }.start()
    }

    private fun aplicarResultado(r: Repositorio.Resultado) {
        modulosCargados = r.modulos
        reiniciarMas()
        todos = r.modulos.flatMap { it.items }
        nombresModulos = r.modulos.map { it.nombre }.distinct()
        // Siempre hay un módulo elegido: el que ya tenías en esta sesión o, si no hay, AnimeAV1 (o el primero de la lista)
        val sel = moduloSel
        if (sel == null || !nombresModulos.contains(sel)) {
            val guardado = prefs.getString("modulo_sel", null)
            moduloSel = if (guardado != null && nombresModulos.contains(guardado)) guardado
            else nombresModulos.firstOrNull { it.equals("AnimeAV1", ignoreCase = true) }
                ?: ordenModulos().firstOrNull()?.second?.firstOrNull() ?: nombresModulos.firstOrNull()
        }
        pModulo.text = (moduloSel ?: "Módulos") + " ▾"
        reconstruirFiltros()
        actualizar()
        aplicarGeneroPendiente()
    }

    private fun moduloPasa(item: Item): Boolean {
        val sel = moduloSel
        return sel == null || item.modulo == sel
    }

    // Filtros locales: solo se usan cuando ningún módulo trae los filtros de su sitio
    private fun pasaFiltrosLocales(item: Item): Boolean {
        if (!moduloPasa(item)) return false
        if (generosSel.isNotEmpty() && item.generos.none { generosSel.contains(it) }) return false
        if (tiposSel.isNotEmpty() && !tiposSel.contains(item.tipo)) return false
        if (estadosSel.isNotEmpty() && !estadosSel.contains(item.estado)) return false
        return true
    }

    // Módulos que saben buscar por nombre en su sitio (formato AnimeHub)
    private fun modulosBuscables(): List<Modulo> = modulosCargados.filter {
        it.fuente.isNotEmpty() && MotorHub.esFormatoHub(it.fuente) &&
            (moduloSel == null || it.nombre == moduloSel)
    }

    private fun actualizar() {
        val favs = Favoritos.leer(prefs)

        when (pestana) {
            0 -> {
                if (seleccion.isNotEmpty()) {
                    visibles = itemsFiltro.filter { moduloPasa(it) }
                    val texto = seleccion.entries.joinToString(" · ") { it.key + ": " + it.value }
                    titulo.text = when {
                        visibles.isEmpty() && cargandoFiltro -> "Cargando $texto..."
                        visibles.isEmpty() -> "Sin resultados en $texto"
                        else -> texto
                    }
                } else {
                    val base = todos.filter { pasaFiltrosLocales(it) }
                    val ya = base.map { it.id + "|" + it.titulo }.toSet()
                    visibles = base + itemsMas.filter { moduloPasa(it) && (it.id + "|" + it.titulo) !in ya }
                    titulo.text = "Últimos episodios"
                }
            }
            1 -> {
                if (consulta.isEmpty()) {
                    visibles = todos.filter { moduloPasa(it) }
                    titulo.text = "Todo el catálogo"
                } else {
                    // Resultados del sitio + coincidencias locales de módulos que no saben buscar
                    val buscables = modulosBuscables().map { it.nombre }.toSet()
                    val q = consulta.lowercase()
                    val locales = todos.filter {
                        moduloPasa(it) && it.modulo !in buscables && it.titulo.lowercase().contains(q)
                    }
                    val extra = generoExtra
                    val porGenero = if (extra == null) emptyList() else todos.filter { item ->
                        moduloPasa(item) && item.generos.any { normalizarGenero(it) == normalizarGenero(extra) }
                    }
                    visibles = (porGenero + itemsBusqueda + locales).distinctBy { it.id + "|" + it.titulo }
                    val nombre = if (extra != null) "género $extra" else "\"$consulta\""
                    titulo.text = when {
                        visibles.isEmpty() && cargandoBusqueda -> "Buscando $nombre..."
                        visibles.isEmpty() -> "Sin resultados para $nombre"
                        else -> if (extra != null) "Género: $extra" else "Resultados para \"$consulta\""
                    }
                }
            }
            else -> {
                val carpetas = Favoritos.nombresCarpetas(prefs)
                if (carpetaFavoritos == null || carpetaFavoritos !in carpetas) {
                    carpetaFavoritos = carpetas.firstOrNull()
                }
                val claves = carpetaFavoritos?.let { Favoritos.titulosCarpeta(prefs, it) }.orEmpty()
                    .filter { favs.contains(it) }
                val guardados = claves.mapNotNull { clave ->
                    val d = Favoritos.datos(prefs, clave)
                    if (d != null) Item(
                        titulo = d.optString("titulo"), episodios = ModuloParser.episodiosDeJson(d.optString("episodios", "[]")),
                        portada = d.optString("portada"), descripcion = d.optString("descripcion"),
                        modulo = d.optString("modulo"), id = d.optString("id"), fuente = d.optString("fuente")
                    ) else null
                }.toMutableList()
                // Compatibilidad con carpetas antiguas que guardaban solo el título.
                val legacy = claves.filter { !it.startsWith("anime:") }
                if (legacy.isNotEmpty()) {
                    val antiguos = todos.filter { it.titulo in legacy }
                        .groupBy { it.modulo.lowercase() + "|" + it.titulo.trim().lowercase() }
                    antiguos.values.forEach { grupo ->
                        val elegido = grupo.firstOrNull { it.episodios.isNotEmpty() && it.id.isNotBlank() } ?: grupo.first()
                        if (guardados.none { it.modulo == elegido.modulo && it.titulo.equals(elegido.titulo, true) }) guardados.add(elegido)
                    }
                }
                visibles = guardados.distinctBy { it.modulo.trim().lowercase() + "|" + it.titulo.trim().lowercase() }
                titulo.text = carpetaFavoritos?.let { "Favoritos · $it" } ?: "Crea una carpeta para guardar animes"
            }
        }
        if (todos.isEmpty()) {
            titulo.text = "Sin contenido. Toca Módulos para agregar uno."
        } else if (pestana == 2 && visibles.isEmpty()) {
            titulo.text = "Favoritos vacíos. Abre un anime y toca ☆ Favoritos."
        }

        cabecera.visibility = View.VISIBLE
        pModulo.visibility = if (pestana == 2) View.GONE else View.VISIBLE
        menuFavoritos.visibility = if (pestana == 2) View.VISIBLE else View.GONE
        textoLogo.visibility = if (pestana == 2) View.VISIBLE else View.GONE
        logoAnikai.visibility = if (pestana == 2) View.GONE else View.VISIBLE
        accionesFavoritos.visibility = View.GONE
        val scrollTabs = contenidoTabsCarpetas()
        scrollTabs.visibility = if (pestana == 2 && Favoritos.nombresCarpetas(prefs).isNotEmpty()) View.VISIBLE else View.GONE
        if (pestana == 2) construirTabsCarpetas()
        scrollFiltros.visibility =
            if (pestana == 0 && filtros.childCount > 0) View.VISIBLE else View.GONE
        buscador.visibility = if (pestana == 1) View.VISIBLE else View.GONE

        grilla.adapter = AdaptadorGrilla(visibles)
        alFinal = visibles.size <= 9
        mostrarBotonMas()
        grilla.post {
            alFinal = visibles.isNotEmpty() && grilla.lastVisiblePosition >= visibles.size - 1
            mostrarBotonMas()
        }

        for ((i, t) in pestanas.withIndex()) {
            t.setTextColor(if (i == pestana) Ui.ROSA else Ui.GRIS)
        }
    }

    // ---------- Selector de módulo (con la imagen de cada página) ----------

    // Módulos agrupados por sección (Anime, Películas, Hentai, Adultos), en ese orden
    private fun ordenModulos(): List<Pair<String, List<String>>> {
        val instalados = Repositorio.leerInstalados(prefs).filter { it.activo }
        val porCategoria = nombresModulos.groupBy { n ->
            instalados.firstOrNull { it.nombre == n }?.categoria ?: "Anime"
        }
        val orden = Repositorio.CATEGORIAS.filter { porCategoria.containsKey(it) } +
            porCategoria.keys.filter { it !in Repositorio.CATEGORIAS }
        return orden.map { Pair(it, porCategoria[it] ?: emptyList()) }
    }

    private fun dialogoModulo() {
        val dialogo = AlertDialog.Builder(this).create()
        dialogo.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        val caja = LinearLayout(this)
        caja.orientation = LinearLayout.VERTICAL
        caja.setPadding(dp(14), dp(16), dp(14), dp(8))
        caja.background = Ui.fondo(this, Color.parseColor("#262A36"), 28)

        val puzzle = TextView(this)
        puzzle.text = "🧩"
        puzzle.textSize = 22f
        puzzle.gravity = Gravity.CENTER
        caja.addView(puzzle)

        fun elegir(nombre: String) {
            dialogo.dismiss()
            if (nombre == moduloSel) return
            moduloSel = nombre
            prefs.edit().putString("modulo_sel", nombre).apply()
            pModulo.text = nombre + " ▾"
            // Cada módulo tiene sus propios filtros: se limpia lo que estaba elegido
            seleccion.clear()
            generosSel.clear(); tiposSel.clear(); estadosSel.clear()
            tokenFiltro++
            itemsFiltro = emptyList(); generoDirecto = null
            cargandoFiltro = false
            finFiltro = false
            reiniciarMas()
            reconstruirFiltros()
            if (consulta.isNotEmpty()) iniciarBusqueda() else actualizar()
        }

        val lista = LinearLayout(this)
        lista.orientation = LinearLayout.VERTICAL
        for ((cat, nombres) in ordenModulos()) {
            val cab = TextView(this)
            cab.text = cat.uppercase()
            cab.setTextColor(Color.parseColor("#C7CBE0"))
            cab.textSize = 12f
            cab.setTypeface(null, Typeface.BOLD)
            cab.gravity = Gravity.CENTER
            cab.setPadding(0, dp(12), 0, dp(4))
            lista.addView(cab)
            for (n in nombres) {
                val m = modulosCargados.firstOrNull { it.nombre == n }
                lista.addView(
                    filaModulo(n, m?.icono ?: "", m?.version ?: "", moduloSel == n) { elegir(n) }
                )
            }
        }

        val maxAlto = (resources.displayMetrics.heightPixels * 0.55f).toInt()
        val scroll = object : ScrollView(this) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(
                    widthMeasureSpec,
                    View.MeasureSpec.makeMeasureSpec(maxAlto, View.MeasureSpec.AT_MOST)
                )
            }
        }
        scroll.addView(lista)
        caja.addView(scroll)

        val cancelar = TextView(this)
        cancelar.text = "Cancelar"
        cancelar.setTextColor(Color.parseColor("#C7D2FE"))
        cancelar.textSize = 15f
        cancelar.setTypeface(null, Typeface.BOLD)
        cancelar.gravity = Gravity.END
        cancelar.setPadding(dp(12), dp(12), dp(14), dp(8))
        cancelar.setOnClickListener { dialogo.dismiss() }
        caja.addView(cancelar)

        dialogo.setView(caja)
        dialogo.show()
        // Ventana más angosta y compacta
        dialogo.window?.setLayout(
            (resources.displayMetrics.widthPixels * 0.82f).toInt(),
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT
        )
    }

    private fun filaModulo(
        nombre: String,
        icono: String,
        version: String,
        marcado: Boolean,
        alTocar: () -> Unit
    ): View {
        val fila = LinearLayout(this)
        fila.orientation = LinearLayout.HORIZONTAL
        fila.gravity = Gravity.CENTER_VERTICAL
        fila.setPadding(dp(6), dp(5), dp(6), dp(5))
        fila.setOnClickListener { alTocar() }

        // Imagen de la página; si no carga se ve la inicial del nombre
        val lado = dp(44)
        val marco = FrameLayout(this)
        val inicial = TextView(this)
        inicial.text = nombre.take(1).uppercase()
        inicial.setTextColor(Color.WHITE)
        inicial.textSize = 18f
        inicial.setTypeface(null, Typeface.BOLD)
        inicial.gravity = Gravity.CENTER
        inicial.background = Ui.fondo(this, Color.parseColor("#3B3654"), 14)
        marco.addView(inicial, FrameLayout.LayoutParams(lado, lado))
        if (icono.isNotEmpty()) {
            val img = ImageView(this)
            img.scaleType = ImageView.ScaleType.CENTER_CROP
            Ui.redondear(img, dp(14).toFloat())
            marco.addView(img, FrameLayout.LayoutParams(lado, lado))
            ImageLoader.cargar(icono, img)
        }
        fila.addView(marco, LinearLayout.LayoutParams(lado, lado))

        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL
        col.setPadding(dp(12), 0, 0, 0)
        val tn = TextView(this)
        tn.text = nombre
        tn.setTextColor(if (marcado) Ui.ROSA else Color.parseColor("#E3E5F0"))
        tn.textSize = 16f
        tn.setTypeface(null, Typeface.BOLD)
        col.addView(tn)
        if (version.isNotEmpty()) {
            val tv = TextView(this)
            tv.text = version
            tv.setTextColor(Color.parseColor("#9A9DB0"))
            tv.textSize = 12f
            tv.setTypeface(null, Typeface.BOLD)
            col.addView(tv)
        }
        fila.addView(col, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        return fila
    }

    // ---------- Filtros del sitio (Género, Tipo, Estado, Año...) ----------

    // Todos los filtros de los módulos activos, agrupados por nombre
    private fun filtrosRemotos(): List<FiltroUI> {
        val mapa = LinkedHashMap<String, FiltroUI>()
        for (m in modulosCargados) {
            if (moduloSel != null && m.nombre != moduloSel) continue
            if (m.fuente.isEmpty() || !MotorHub.esFormatoHub(m.fuente)) continue
            for (f in m.filtros) {
                val ui = mapa.getOrPut(f.nombre) { FiltroUI(f.nombre) }
                for ((nombreOp, valor) in f.opciones) {
                    ui.opciones.getOrPut(nombreOp) { mutableListOf() }
                        .add(Triple(m, f.clave, valor))
                }
                // Género que el módulo no lista: se prueba directo con su slug (/genero/<slug>, ?genre=<slug>)
                val gd = generoDirecto
                if (gd != null && Regex("g[eé]nero|categor|genre").containsMatchIn(f.nombre.lowercase())) {
                    ui.opciones.getOrPut(gd.first) { mutableListOf() }
                        .add(Triple(m, f.clave, gd.second))
                }
            }
        }
        return mapa.values.toList()
    }

    private fun textoPildora(nombre: String, n: Int) = "$nombre ($n) ▾"

    // Crea las píldoras de filtro que corresponden al módulo elegido
    private fun reconstruirFiltros() {
        filtros.removeAllViews()
        val remotos = filtrosRemotos()
        if (remotos.isNotEmpty()) {
            seleccion.keys.retainAll(remotos.map { it.nombre }.toSet())
            for (f in remotos) {
                val p = Ui.pildora(this, textoPildora(f.nombre, if (seleccion.containsKey(f.nombre)) 1 else 0), 13f)
                p.setOnClickListener { dialogoFiltroRemoto(f, p) }
                filtros.addView(p, lpPildora())
            }
        } else {
            seleccion.clear()
            // Sin filtros del sitio: se usan los datos de los títulos ya cargados.
            // Solo aparecen los filtros que tengan opciones.
            val locales = listOf(
                Triple("Género", todos.filter { moduloPasa(it) }.flatMap { it.generos }.distinct().sorted(), generosSel),
                Triple("Tipo", todos.filter { moduloPasa(it) }.map { it.tipo }.filter { it.isNotEmpty() }.distinct().sorted(), tiposSel),
                Triple("Estado", todos.filter { moduloPasa(it) }.map { it.estado }.filter { it.isNotEmpty() }.distinct().sorted(), estadosSel)
            )
            for ((nombre, opciones, sel) in locales) {
                if (opciones.isEmpty()) {
                    sel.clear()
                    continue
                }
                val p = Ui.pildora(this, textoPildora(nombre, sel.size), 13f)
                p.setOnClickListener { dialogoFiltroLocal(nombre, opciones, sel, p) }
                filtros.addView(p, lpPildora())
            }
        }
        scrollFiltros.visibility =
            if (pestana == 0 && filtros.childCount > 0) View.VISIBLE else View.GONE
    }

    private fun dialogoFiltroRemoto(f: FiltroUI, boton: TextView) {
        val nombres = f.opciones.keys.toList()
        AlertDialog.Builder(this)
            .setTitle(f.nombre)
            .setSingleChoiceItems(
                nombres.toTypedArray(),
                seleccion[f.nombre]?.let { nombres.indexOf(it) } ?: -1
            ) { d, which ->
                d.dismiss()
                if (generoDirecto?.first != nombres[which]) generoDirecto = null
                seleccion[f.nombre] = nombres[which]
                aplicarSeleccion()
            }
            .setNeutralButton("Limpiar") { _, _ ->
                generoDirecto = null
                seleccion.remove(f.nombre)
                aplicarSeleccion()
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun aplicarSeleccion() {
        tokenFiltro++
        itemsFiltro = emptyList()
        paginaFiltro = 1
        finFiltro = false
        cargandoFiltro = false
        reconstruirFiltros()
        if (seleccion.isEmpty()) actualizar() else cargarFiltro(true)
    }

    // Módulos que tienen TODAS las opciones elegidas, con los parámetros que hay que mandarle a cada uno
    private fun destinosFiltro(): List<Pair<Modulo, Map<String, String>>> {
        val remotos = filtrosRemotos().associateBy { it.nombre }
        var candidatos: LinkedHashMap<String, Pair<Modulo, LinkedHashMap<String, String>>>? = null
        for ((nombreFiltro, nombreOpcion) in seleccion) {
            val encontrados = remotos[nombreFiltro]?.opciones?.get(nombreOpcion) ?: emptyList()
            val nuevos = LinkedHashMap<String, Pair<Modulo, LinkedHashMap<String, String>>>()
            for ((modulo, clave, valor) in encontrados) {
                val previos = candidatos
                val parametros: LinkedHashMap<String, String> =
                    if (previos == null) LinkedHashMap() else (previos[modulo.nombre]?.second ?: continue)
                parametros[clave] = valor
                nuevos[modulo.nombre] = Pair(modulo, parametros)
            }
            candidatos = nuevos
        }
        return candidatos?.values?.map { Pair(it.first, it.second as Map<String, String>) } ?: emptyList()
    }

    private fun cargarFiltro(primera: Boolean) {
        if (cargandoFiltro) return
        val destinos = destinosFiltro()
        if (destinos.isEmpty()) {
            Toast.makeText(this, "Este módulo no tiene esa combinación de filtros", Toast.LENGTH_SHORT).show()
            return
        }
        cargandoFiltro = true
        val token = tokenFiltro
        val pagina = paginaFiltro
        if (primera) actualizar()
        Thread {
            val nuevos = mutableListOf<Item>()
            var error: String? = null
            for ((modulo, parametros) in destinos) {
                try {
                    nuevos.addAll(MotorHub.catalogo(modulo.fuente, parametros, pagina))
                } catch (e: Exception) {
                    error = e.message ?: "error"
                }
            }
            val mensaje = error
            runOnUiThread {
                if (token != tokenFiltro) return@runOnUiThread
                cargandoFiltro = false
                val existentes = itemsFiltro.map { it.id + "|" + it.titulo }.toSet()
                val unicos = nuevos.filter { (it.id + "|" + it.titulo) !in existentes }
                val gd = generoDirecto
                if (unicos.isEmpty() && primera && itemsFiltro.isEmpty() && gd != null) {
                    // Ese slug no existe en el sitio: se busca por nombre y por los géneros de los títulos cargados
                    generoDirecto = null
                    seleccion.clear()
                    reconstruirFiltros()
                    buscarGeneroExtra(gd.first)
                    return@runOnUiThread
                }
                if (unicos.isEmpty()) {
                    finFiltro = true
                } else {
                    itemsFiltro = itemsFiltro + unicos
                    paginaFiltro = pagina + 1
                    Repositorio.agregarARegistro(unicos)
                }
                if (mensaje != null && itemsFiltro.isEmpty()) {
                    Toast.makeText(this, "No cargó el filtro: $mensaje", Toast.LENGTH_LONG).show()
                }
                val posicion = if (primera) 0 else grilla.firstVisiblePosition
                actualizar()
                if (!primera) grilla.setSelection(posicion)
            }
        }.start()
    }

    private fun dialogoFiltroLocal(
        nombre: String,
        opciones: List<String>,
        sel: MutableSet<String>,
        boton: TextView
    ) {
        val marcados = BooleanArray(opciones.size) { sel.contains(opciones[it]) }
        AlertDialog.Builder(this)
            .setTitle(nombre)
            .setMultiChoiceItems(opciones.toTypedArray(), marcados) { _, i, marcado ->
                if (marcado) sel.add(opciones[i]) else sel.remove(opciones[i])
            }
            .setPositiveButton("Aplicar") { _, _ ->
                boton.text = textoPildora(nombre, sel.size)
                actualizar()
            }
            .setNeutralButton("Limpiar") { _, _ ->
                sel.clear()
                boton.text = textoPildora(nombre, 0)
                actualizar()
            }
            .show()
    }

    // ---------- Búsqueda por nombre ----------

    private fun iniciarBusqueda() {
        val q = buscador.text.toString().trim()
        consulta = q
        if (generoExtra != null && !q.equals(generoExtra, ignoreCase = true)) generoExtra = null
        tokenBusqueda++
        itemsBusqueda = emptyList()
        paginaBusqueda = 1
        finBusqueda = false
        cargandoBusqueda = false
        if (q.isEmpty() || modulosBuscables().isEmpty()) {
            finBusqueda = true
            actualizar()
        } else {
            cargarBusqueda(true)
        }
    }

    private fun cargarBusqueda(primera: Boolean) {
        if (cargandoBusqueda || finBusqueda || consulta.isEmpty()) return
        val modulos = modulosBuscables()
        if (modulos.isEmpty()) return
        cargandoBusqueda = true
        val token = tokenBusqueda
        val pagina = paginaBusqueda
        val q = consulta
        if (primera) actualizar()
        Thread {
            val nuevos = mutableListOf<Item>()
            var error: String? = null
            for (m in modulos) {
                try {
                    MotorHub.buscar(m.fuente, q, emptyMap(), pagina)?.let { nuevos.addAll(it) }
                } catch (e: Exception) {
                    error = e.message ?: "error"
                }
            }
            val mensaje = error
            runOnUiThread {
                if (token != tokenBusqueda) return@runOnUiThread
                cargandoBusqueda = false
                val existentes = itemsBusqueda.map { it.id + "|" + it.titulo }.toSet()
                val unicos = nuevos.filter { (it.id + "|" + it.titulo) !in existentes }
                if (unicos.isEmpty()) {
                    finBusqueda = true
                } else {
                    itemsBusqueda = itemsBusqueda + unicos
                    paginaBusqueda = pagina + 1
                    Repositorio.agregarARegistro(unicos)
                }
                if (mensaje != null && itemsBusqueda.isEmpty()) {
                    Toast.makeText(this, "No se pudo buscar: $mensaje", Toast.LENGTH_LONG).show()
                }
                val posicion = if (primera) 0 else grilla.firstVisiblePosition
                actualizar()
                if (!primera) grilla.setSelection(posicion)
            }
        }.start()
    }

    // ---------- Botón "Cargar más" (días anteriores) ----------

    private fun reiniciarMas() {
        tokenMas++
        itemsMas = emptyList()
        paginaMas = 1
        paginaCatalogo = 0
        cargandoMas = false
        if (::botonMas.isInitialized) botonMas.text = "Cargar más"
    }

    private fun moduloMas(): Modulo? = modulosCargados.firstOrNull {
        it.nombre == moduloSel && it.fuente.isNotEmpty() && MotorHub.esFormatoHub(it.fuente)
    }

    // Se ve solo en Inicio, sin filtros, cuando llegas al final de la lista
    private fun mostrarBotonMas() {
        if (!::botonMas.isInitialized) return
        val ok = pestana == 0 && seleccion.isEmpty() && alFinal && visibles.isNotEmpty() && moduloMas() != null
        botonMas.visibility = if (ok) View.VISIBLE else View.GONE
    }

    private fun cargarMas() {
        if (cargandoMas) return
        val m = moduloMas() ?: return
        cargandoMas = true
        botonMas.text = "Cargando..."
        val token = tokenMas
        val desde = paginaMas
        val conocidos = (todos + itemsMas).map { it.id + "|" + it.titulo }.toSet()
        val catDesde = paginaCatalogo
        Thread {
            var cat = catDesde
            var nuevos: List<Item> = emptyList()
            var error: String? = null
            var usada = desde
            // Si ese día no trae nada se pasa al anterior (hasta 7 intentos)
            for (i in 1..7) {
                usada = desde + i
                try {
                    nuevos = MotorHub.recientes(m.fuente, usada).filter { (it.id + "|" + it.titulo) !in conocidos }
                } catch (e: Exception) {
                    error = e.message ?: "error"
                    break
                }
                if (nuevos.isNotEmpty()) break
            }
            // Si los días anteriores no traen nada nuevo, se sigue con más títulos del catálogo
            if (nuevos.isEmpty() && error == null) {
                for (k in 1..3) {
                    cat++
                    try {
                        nuevos = MotorHub.catalogo(m.fuente, emptyMap(), cat)
                            .filter { (it.id + "|" + it.titulo) !in conocidos }
                    } catch (e: Exception) {
                        error = e.message ?: "error"
                        break
                    }
                    if (nuevos.isNotEmpty()) break
                }
            }
            val mensaje = error
            runOnUiThread {
                if (token != tokenMas) return@runOnUiThread
                cargandoMas = false
                botonMas.text = "Cargar más"
                paginaMas = usada
                paginaCatalogo = cat
                if (nuevos.isNotEmpty()) {
                    itemsMas = itemsMas + nuevos
                    Repositorio.agregarARegistro(nuevos)
                } else {
                    Toast.makeText(
                        this,
                        if (mensaje != null) "No se pudo cargar más: $mensaje" else "No hay más títulos",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                val posicion = grilla.firstVisiblePosition
                actualizar()
                grilla.setSelection(posicion)
            }
        }.start()
    }


    private fun contenidoTabsCarpetas(): HorizontalScrollView {
        // El contenedor se crea junto a la grilla y se conserva como hijo directo del contenido.
        return (tabsCarpetas.parent as? HorizontalScrollView)
            ?: (tabsCarpetas.parent as View).let { it as HorizontalScrollView }
    }

    private fun construirTabsCarpetas() {
        tabsCarpetas.removeAllViews()
        val nombres = Favoritos.nombresCarpetas(prefs)
        for (nombre in nombres) {
            val real = nombre
            val tab = TextView(this).apply {
                text = nombre; textSize = 16f; setTypeface(null, Typeface.BOLD)
                setTextColor(if (carpetaFavoritos == real) Color.rgb(170, 195, 255) else Color.WHITE)
                gravity = Gravity.CENTER; setPadding(dp(18), dp(18), dp(18), dp(18))
                tag = real
                setOnClickListener { carpetaFavoritos = real; actualizar() }
                // Mantén pulsada una carpeta y arrástrala sobre otra para cambiarla de lugar
                setOnLongClickListener { v ->
                    v.alpha = 0.4f
                    v.startDragAndDrop(ClipData.newPlainText("carpeta", real), View.DragShadowBuilder(v), real, 0)
                    true
                }
                setOnDragListener { v, ev -> arrastreCarpeta(v, ev) }
            }
            tabsCarpetas.addView(tab, LinearLayout.LayoutParams(-2, dp(54)))
        }
    }

    private fun arrastreCarpeta(v: View, ev: DragEvent): Boolean {
        val destino = v.tag as? String ?: return false
        val origen = ev.localState as? String
        when (ev.action) {
            DragEvent.ACTION_DRAG_STARTED -> return origen != null
            DragEvent.ACTION_DRAG_ENTERED -> {
                if (origen != destino) v.setBackgroundColor(Color.argb(60, 170, 195, 255))
                return true
            }
            DragEvent.ACTION_DRAG_EXITED -> { v.setBackgroundColor(Color.TRANSPARENT); return true }
            DragEvent.ACTION_DRAG_LOCATION -> {
                // Desplazamiento automático al acercarse a los bordes de la barra
                val scroll = contenidoTabsCarpetas()
                val x = v.left + ev.x - scroll.scrollX
                val borde = dp(56)
                if (x < borde) scroll.scrollBy(-dp(14), 0)
                else if (x > scroll.width - borde) scroll.scrollBy(dp(14), 0)
                return true
            }
            DragEvent.ACTION_DROP -> {
                v.setBackgroundColor(Color.TRANSPARENT)
                if (origen != null && origen != destino) {
                    val lista = Favoritos.nombresCarpetas(prefs).toMutableList()
                    val de = lista.indexOf(origen)
                    val a = lista.indexOf(destino)
                    if (de >= 0 && a >= 0) {
                        lista.add(a, lista.removeAt(de))
                        Favoritos.guardarOrdenCarpetas(prefs, lista)
                    }
                }
                v.post { construirTabsCarpetas() }
                return true
            }
            DragEvent.ACTION_DRAG_ENDED -> {
                v.setBackgroundColor(Color.TRANSPARENT)
                v.alpha = 1f
                return true
            }
        }
        return true
    }

    private fun mostrarMenuCopia(anchor: View) {
        val menu = PopupMenu(this, anchor)
        menu.menu.add("Exportar copia de seguridad").setOnMenuItemClickListener { crearCopiaSeguridad(); true }
        menu.menu.add("Restaurar copia de seguridad").setOnMenuItemClickListener { elegirCopiaSeguridad(); true }
        menu.show()
    }

    private fun mostrarSelectorCarpeta() {
        val carpetas = Favoritos.nombresCarpetas(prefs)
        AlertDialog.Builder(this).setTitle("Carpetas de favoritos")
            .setItems(carpetas.toTypedArray()) { _, which ->
                carpetaFavoritos = carpetas[which]
                actualizar()
            }.show()
    }

    private fun crearCopiaSeguridad() {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type = "application/json"
            putExtra(Intent.EXTRA_TITLE, "AniKai_backup.json")
        }
        startActivityForResult(intent, 8101)
    }

    private fun elegirCopiaSeguridad() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type = "application/json"
        }
        startActivityForResult(intent, 8102)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != RESULT_OK) return
        val uri = data?.data ?: return
        try {
            if (requestCode == 8101) {
                val root = JSONObject()
                val all = prefs.all
                val values = JSONObject()
                for ((k, v) in all) {
                    when (v) {
                        is Boolean, is Int, is Long, is Float, is String -> values.put(k, v)
                        is Set<*> -> values.put(k, JSONArray(v.toList()))
                    }
                }
                root.put("app", "AniKai"); root.put("version", 1); root.put("preferences", values)
                contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(root.toString(2)) }
                Toast.makeText(this, "Copia de seguridad guardada", Toast.LENGTH_LONG).show()
            } else if (requestCode == 8102) {
                val root = JSONObject(contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() })
                val values = root.getJSONObject("preferences")
                val editor = prefs.edit().clear()
                val keys = values.keys()
                while (keys.hasNext()) {
                    val k = keys.next(); val v = values.get(k)
                    when (v) {
                        is Boolean -> editor.putBoolean(k, v)
                        // JSON no distingue Int de Long: las posiciones de reproducción deben ser Long
                        // org.json escribe 1.0 como 1, así que los filtros (Float) vuelven como Int
                        is Int -> when {
                            k.startsWith("pos_") -> editor.putLong(k, v.toLong())
                            k == "f_color" || k == "f_contraste" || k == "f_brillo" -> editor.putFloat(k, v.toFloat())
                            else -> editor.putInt(k, v)
                        }
                        is Long -> editor.putLong(k, v)
                        is Double -> editor.putFloat(k, v.toFloat())
                        is String -> editor.putString(k, v)
                        is JSONArray -> editor.putString(k, v.toString())
                    }
                }
                editor.apply()
                carpetaFavoritos = null
                Toast.makeText(this, "Copia restaurada. Reinicia la app para recargar catálogo y progreso.", Toast.LENGTH_LONG).show()
                actualizar()
            }
        } catch (e: Exception) {
            Toast.makeText(this, "No se pudo procesar la copia: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun abrirDetalle(item: Item) {
        val clave = Favoritos.clave(item.fuente, item.id, item.modulo, item.titulo, item.portada)
        val guardado = Favoritos.datos(prefs, clave)
        val meta = guardado?.optString("meta")?.takeIf { !it.isNullOrBlank() }
            ?: listOf(item.tipo, item.estado, item.generos.joinToString(", "))
                .filter { it.isNotEmpty() }
                .joinToString(" · ")
        val intent = Intent(this, DetalleActivity::class.java)
        intent.putExtra("item", item.titulo)
        intent.putExtra("portada", item.portada)
        intent.putExtra("descripcion", item.descripcion)
        intent.putExtra("meta", meta)
        intent.putExtra("episodios", ModuloParser.episodiosAJson(item.episodios))
        // Se manda el enlace y el módulo directamente: así el anime abre aunque venga de un filtro o de la búsqueda
        intent.putExtra("id", item.id)
        intent.putExtra("fuente", item.fuente)
        intent.putExtra("modulo", item.modulo)
        startActivity(intent)
    }

    private inner class AdaptadorGrilla(private val items: List<Item>) : BaseAdapter() {

        private val ancho = (resources.displayMetrics.widthPixels - dp(14) * 2 - dp(10) * 2) / 3
        private val alto = ancho * 3 / 2

        override fun getCount() = items.size
        override fun getItem(position: Int): Any = items[position]
        override fun getItemId(position: Int) = position.toLong()

        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val item = items[position]

            val celda = LinearLayout(this@MainActivity)
            celda.orientation = LinearLayout.VERTICAL

            val img = ImageView(this@MainActivity)
            img.scaleType = ImageView.ScaleType.CENTER_CROP
            img.background = Ui.fondo(this@MainActivity, Ui.PILDORA, 14)
            Ui.redondear(img, dp(14).toFloat())
            celda.addView(
                img,
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, alto)
            )
            ImageLoader.cargar(item.portada, img)

            val txt = TextView(this@MainActivity)
            txt.text = item.titulo
            txt.setTextColor(Color.WHITE)
            txt.textSize = 14f
            txt.setTypeface(null, Typeface.BOLD)
            txt.setLines(2)
            txt.ellipsize = TextUtils.TruncateAt.END
            txt.setPadding(dp(2), dp(8), 0, 0)
            celda.addView(txt)

            val etiqueta = if (item.ultimo.isNotEmpty()) item.ultimo
            else (item.episodios.lastOrNull()?.titulo ?: "")
            val ep = TextView(this@MainActivity)
            ep.text = if (pestana == 2) "" else etiqueta
            ep.visibility = if (pestana == 2 || etiqueta.isEmpty()) View.GONE else View.VISIBLE
            ep.setTextColor(Ui.ROSA)
            ep.textSize = 14f
            ep.setTypeface(null, Typeface.BOLD)
            ep.maxLines = 1
            ep.setPadding(dp(2), dp(2), 0, 0)
            celda.addView(ep)

            return celda
        }
    }
}
