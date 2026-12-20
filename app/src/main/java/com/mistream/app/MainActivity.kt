package com.mistream.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.DragEvent
import android.view.MotionEvent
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

    private companion object {
        const val P_INICIO = 0
        const val P_CATALOGO = 4
    }

    // Orden en que se ven las pestañas en la barra inferior (números de pestaña)
    private val ordenBarra = intArrayOf(P_INICIO, 1, P_CATALOGO, 2, 3)

    private lateinit var contenido: LinearLayout
    private lateinit var vistaInicio: ScrollView
    private lateinit var pModuloInicio: TextView
    private lateinit var barraFiltrar: LinearLayout
    private lateinit var textoFiltrar: TextView
    private lateinit var flechaFiltrar: TextView
    private lateinit var lupa: TextView
    private var altoEstado = 0
    private var colorEstadoOriginal = 0
    private var inmersivo = false
    private var filtrosAbiertos = false
    private var catalogoRemoto = false
    private var cargandoModulos = false

    // Inicio: banner en carrusel + fila de últimos episodios
    private var altoBanner = 0
    private lateinit var bannerContenedor: FrameLayout
    private lateinit var bannerA: ImageView
    private lateinit var bannerB: ImageView
    private lateinit var bannerTitulo: TextView
    private lateinit var bannerSub: TextView
    private lateinit var bannerPuntos: LinearLayout
    private lateinit var filaContinuar: LinearLayout
    private lateinit var tituloUltimos: TextView
    private lateinit var listaUltimos: LinearLayout
    private lateinit var mensajeInicio: TextView
    private var bannerItems: List<Item> = emptyList()
    private var bannerClave = ""
    private val bannerVistos = mutableSetOf<String>()
    private var bannerIdx = 0
    private var bannerFrenteA = true
    private val rotarBanner = object : Runnable {
        override fun run() {
            if (pestana == P_INICIO && bannerItems.size > 1) {
                mostrarBanner((bannerIdx + 1) % bannerItems.size, 1)
            }
            handler.postDelayed(this, 4000)
        }
    }

    private var pestana = 0
    private var carpetaFavoritos: String? = null

    // Botón "Cargar más" del inicio: va trayendo los días anteriores (o más páginas si el módulo no tiene días)
    private lateinit var botonMas: TextView
    private var itemsMas: List<Item> = emptyList()
    private var paginaMas = 1
    private var cargandoMas = false
    private var tokenMas = 0
    private var alFinal = false
    private var sinMasInicio = false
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
        colorEstadoOriginal = window.statusBarColor
        val idEstado = resources.getIdentifier("status_bar_height", "dimen", "android")
        altoEstado = if (idEstado > 0) resources.getDimensionPixelSize(idEstado) else dp(28)
        // Al abrir la app de cero siempre se empieza en AnimeAV1 (no en el último módulo usado).
        // Si la pantalla solo se recrea (girar el teléfono), se conserva el módulo elegido.
        if (savedInstanceState == null) prefs.edit().remove("modulo_sel").apply()
        Repositorio.asegurarIntegrado(prefs)
        Catalogo.actualizarInstalados(prefs)
        leerPedidoGenero(intent)

        val raiz = LinearLayout(this)
        raiz.orientation = LinearLayout.VERTICAL
        raiz.setBackgroundColor(Ui.FONDO)

        contenido = LinearLayout(this)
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

        lupa = TextView(this)
        lupa.text = "🔍"
        lupa.textSize = 22f
        lupa.gravity = Gravity.CENTER
        lupa.setPadding(dp(10), dp(4), dp(10), dp(4))
        lupa.visibility = View.GONE
        lupa.setOnClickListener { seleccionar(1) }
        cabecera.addView(lupa)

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
        lpFiltros.topMargin = dp(10)

        // Barra "Filtrar animes" (Catálogo): al tocarla se muestran u ocultan los filtros del sitio
        barraFiltrar = LinearLayout(this)
        barraFiltrar.orientation = LinearLayout.HORIZONTAL
        barraFiltrar.gravity = Gravity.CENTER_VERTICAL
        barraFiltrar.setPadding(dp(10), dp(10), dp(10), dp(10))
        barraFiltrar.background = Ui.fondo(this, Ui.PILDORA, 22, Ui.BORDE)
        barraFiltrar.visibility = View.GONE
        val iconoFiltrar = TextView(this)
        iconoFiltrar.text = "☰"
        iconoFiltrar.textSize = 20f
        iconoFiltrar.gravity = Gravity.CENTER
        iconoFiltrar.setTextColor(Ui.ROSA)
        iconoFiltrar.setTypeface(null, Typeface.BOLD)
        iconoFiltrar.background = Ui.fondo(this, Color.parseColor("#3A1A26"), 14)
        barraFiltrar.addView(iconoFiltrar, LinearLayout.LayoutParams(dp(46), dp(46)))
        textoFiltrar = TextView(this)
        textoFiltrar.text = "Filtrar animes"
        textoFiltrar.setTextColor(Color.WHITE)
        textoFiltrar.textSize = 18f
        textoFiltrar.setTypeface(null, Typeface.BOLD)
        textoFiltrar.setPadding(dp(14), 0, 0, 0)
        barraFiltrar.addView(textoFiltrar, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        flechaFiltrar = TextView(this)
        flechaFiltrar.text = "▾"
        flechaFiltrar.textSize = 16f
        flechaFiltrar.gravity = Gravity.CENTER
        flechaFiltrar.setTextColor(Color.WHITE)
        flechaFiltrar.background = Ui.fondo(this, Ui.BORDE, 18)
        barraFiltrar.addView(flechaFiltrar, LinearLayout.LayoutParams(dp(36), dp(36)))
        barraFiltrar.setOnClickListener { abrirHojaFiltros() }
        val lpBarraFiltrar = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        lpBarraFiltrar.topMargin = dp(10)
        contenido.addView(barraFiltrar, lpBarraFiltrar)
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
        grilla.setPadding(0, 0, 0, dp(16))

        botonMas = TextView(this)
        // Ya no es un botón: solo avisa "Cargando más…" mientras la lista se amplía sola al llegar al final
        botonMas.text = "Cargando más…"
        botonMas.setTextColor(Ui.GRIS)
        botonMas.textSize = 14f
        botonMas.setTypeface(null, Typeface.BOLD)
        botonMas.gravity = Gravity.CENTER
        botonMas.visibility = View.GONE

        val marcoGrilla = FrameLayout(this)
        marcoGrilla.addView(
            grilla,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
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
        val nombres = listOf(
            "⌂\nInicio", "🔍\nBuscar", "▦\nCatálogo", "★\nFavoritos", "⚙\nMódulos"
        )
        for ((i, n) in nombres.withIndex()) {
            val t = TextView(this)
            t.text = n
            t.gravity = Gravity.CENTER
            t.textSize = 11.5f
            t.setTypeface(null, Typeface.BOLD)
            t.setOnClickListener { seleccionar(ordenBarra[i]) }
            pestanas.add(t)
            barra.addView(
                t,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            )
        }

        construirVistaInicio()
        vistaInicio.setOnScrollChangeListener { _, _, _, _, _ -> revisarFinInicio() }
        val cuerpo = FrameLayout(this)
        cuerpo.addView(
            contenido,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        cuerpo.addView(
            vistaInicio,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        raiz.addView(
            cuerpo,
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
        pModuloInicio.setOnClickListener { dialogoModulo() }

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
                if (total <= 0 || first + visible < total - 3) return
                if (pestana == P_CATALOGO && catalogoRemoto && !cargandoFiltro && !finFiltro) {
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
            fijarTextoModulo(modulo + " ▾")
            generosSel.clear(); tiposSel.clear(); estadosSel.clear()
        }
        seleccion.clear()
        pestana = P_CATALOGO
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
        reiniciarTemporizadorBanner()
        if (bannerClave.isNotEmpty() && pestana == P_INICIO) renovarBanner()
        CrashLog.mostrarSiHay(this)
        if (pestana == P_INICIO) construirContinuar()
        val urls = Repositorio.leerUrls(prefs)
        val ver = prefs.getInt("modulos_ver", 0)
        if (ver != versionCargada) {
            versionCargada = ver
            recargar(urls)
        } else if (pestana == 2) {
            actualizar()
        }
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(rotarBanner)
    }

    private fun seleccionar(i: Int) {
        if (i == 3) {
            startActivity(Intent(this, ModulosActivity::class.java))
            return
        }
        pestana = i
        if (i == 2 && carpetaFavoritos == null) carpetaFavoritos = Favoritos.nombresCarpetas(prefs).firstOrNull()
        actualizar()
        if (i == P_CATALOGO) asegurarCatalogo()
    }

    // Catálogo: si aún no se ha cargado nada, se pide la primera página del módulo elegido
    private fun asegurarCatalogo() {
        if (itemsFiltro.isEmpty() && !cargandoFiltro && modulosCargados.isNotEmpty() &&
            destinosFiltro().isNotEmpty()
        ) cargarFiltro(true)
    }

    private fun reiniciarCatalogo() {
        tokenFiltro++
        itemsFiltro = emptyList()
        paginaFiltro = 1
        finFiltro = false
        cargandoFiltro = false
    }

    private fun recargar(urls: List<String>) {
        if (urls.isEmpty()) {
            todos = emptyList()
            nombresModulos = emptyList()
            actualizar()
            return
        }
        titulo.text = "Cargando módulos..."
        cargandoModulos = true
        if (::mensajeInicio.isInitialized) mensajeInicio.text = "Cargando módulos..."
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
        cargandoModulos = false
        reiniciarMas()
        reiniciarCatalogo()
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
        fijarTextoModulo((moduloSel ?: "Módulos") + " ▾")
        reconstruirFiltros()
        actualizar()
        if (pendienteGenero == null) {
            if (pestana == P_CATALOGO) cargarFiltro(true)
        }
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

    // Las listas de episodios de favoritos se interpretan una sola vez
    private val episodiosLeidos = android.util.LruCache<String, List<Episodio>>(200)

    private fun episodiosGuardados(json: String): List<Episodio> =
        episodiosLeidos.get(json)
            ?: ModuloParser.episodiosDeJson(json).also { episodiosLeidos.put(json, it) }

    private fun actualizar() {
        val favs = Favoritos.leer(prefs)

        when (pestana) {
            P_INICIO -> {
                val base = todos.filter { moduloPasa(it) }
                val ya = base.map { it.id + "|" + it.titulo }.toSet()
                visibles = base + itemsMas.filter { moduloPasa(it) && (it.id + "|" + it.titulo) !in ya }
                titulo.text = "Últimos episodios"
            }
            P_CATALOGO -> {
                catalogoRemoto = destinosFiltro().isNotEmpty()
                if (catalogoRemoto) {
                    visibles = itemsFiltro.filter { moduloPasa(it) }
                    titulo.text = when {
                        visibles.isEmpty() && cargandoFiltro -> "Cargando..."
                        visibles.isEmpty() -> "Sin resultados"
                        else -> ""
                    }
                } else {
                    // Módulo sin catálogo propio: se usan los títulos ya cargados
                    visibles = todos.filter { pasaFiltrosLocales(it) }
                    titulo.text = if (visibles.isEmpty()) "Sin contenido" else ""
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
                        titulo = d.optString("titulo"), episodios = episodiosGuardados(d.optString("episodios", "[]")),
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

        val enInicio = pestana == P_INICIO
        ponerModoInmersivo(enInicio)
        contenido.visibility = if (enInicio) View.GONE else View.VISIBLE
        vistaInicio.visibility = if (enInicio) View.VISIBLE else View.GONE
        if (enInicio) construirInicio()

        // En Catálogo la cabecera está vacía: se oculta y la barra "Filtrar" sube
        cabecera.visibility = if (pestana == P_CATALOGO) View.GONE else View.VISIBLE
        contenido.setPadding(dp(14), if (pestana == P_CATALOGO) dp(8) else dp(40), dp(14), 0)
        // En Catálogo no se muestra el selector de módulo (se cambia desde Inicio)
        pModulo.visibility = if (pestana == 2 || pestana == P_CATALOGO) View.GONE else View.VISIBLE
        menuFavoritos.visibility = if (pestana == 2) View.VISIBLE else View.GONE
        val tituloPestana = when (pestana) {
            2 -> "Favoritos"
            else -> ""
        }
        textoLogo.text = tituloPestana
        textoLogo.visibility = if (tituloPestana.isNotEmpty()) View.VISIBLE else View.GONE
        // En Catálogo no hay título ni logo: solo queda la lupa
        logoAnikai.visibility = if (tituloPestana.isEmpty() && pestana != P_CATALOGO) View.VISIBLE else View.GONE
        // La lupa ya no se muestra en Catálogo
        lupa.visibility = View.GONE
        accionesFavoritos.visibility = View.GONE
        val scrollTabs = contenidoTabsCarpetas()
        scrollTabs.visibility = if (pestana == 2 && Favoritos.nombresCarpetas(prefs).isNotEmpty()) View.VISIBLE else View.GONE
        if (pestana == 2) construirTabsCarpetas()
        actualizarBarraFiltrar()
        buscador.visibility = if (pestana == 1) View.VISIBLE else View.GONE
        titulo.visibility =
            if (pestana == P_CATALOGO && visibles.isNotEmpty()) View.GONE else View.VISIBLE

        if (!enInicio) {
            if (pestana == P_CATALOGO) {
                grilla.numColumns = 2
                grilla.horizontalSpacing = dp(14)
                grilla.verticalSpacing = dp(16)
                grilla.adapter = AdaptadorTarjetas(visibles)
            } else {
                grilla.numColumns = 3
                grilla.horizontalSpacing = dp(10)
                grilla.verticalSpacing = dp(14)
                grilla.adapter = AdaptadorGrilla(visibles)
            }
        }
        mostrarBotonMas()

        for ((i, t) in pestanas.withIndex()) {
            t.setTextColor(if (ordenBarra[i] == pestana) Ui.ROSA else Ui.GRIS)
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
            fijarTextoModulo(nombre + " ▾")
            // Cada módulo tiene sus propios filtros: se limpia lo que estaba elegido
            seleccion.clear()
            generosSel.clear(); tiposSel.clear(); estadosSel.clear()
            reiniciarCatalogo()
            generoDirecto = null
            reiniciarMas()
            reconstruirFiltros()
            when {
                pestana == P_CATALOGO -> cargarFiltro(true)
                consulta.isNotEmpty() -> iniciarBusqueda()
                else -> actualizar()
            }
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
                    filaModulo(n, m?.icono?.ifEmpty { iconoDelCodigo(m.fuente) } ?: "", m?.version ?: "", moduloSel == n) { elegir(n) }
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

    // Sin imagen declarada: se usa el ícono de la página que aparece en el código del módulo
    private fun iconoDelCodigo(codigo: String): String {
        val base = Regex("""(?i)\b\w*(?:base|site|domain|host)\w*["']?\s*[:=]\s*["'`]https?://([\w.-]+)""")
        val cualquiera = Regex("""https?://([\w.-]+\.[a-z]{2,})""")
        // Servicios de terceros que no son la página del módulo
        val ajenos = Regex("google|gstatic|cdnjs|jsdelivr|github|anilist|jikan|kitsu|myanimelist|w3\\.org|schema\\.org")
        val host = (base.findAll(codigo) + cualquiera.findAll(codigo))
            .map { it.groupValues[1] }
            .firstOrNull { !ajenos.containsMatchIn(it) } ?: return ""
        return "https://www.google.com/s2/favicons?domain=$host&sz=128"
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
        actualizarBarraFiltrar()
    }

    // Barra "Filtrar animes": solo en Catálogo; las píldoras se ven cuando está abierta
    private fun actualizarBarraFiltrar() {
        if (!::barraFiltrar.isInitialized) return
        val hay = filtros.childCount > 0
        barraFiltrar.visibility = if (pestana == P_CATALOGO && hay) View.VISIBLE else View.GONE
        // Las píldoras sueltas ya no se muestran: los filtros se eligen en la hoja "Filtrar"
        scrollFiltros.visibility = View.GONE
        val n = if (seleccion.isNotEmpty()) seleccion.size else generosSel.size + tiposSel.size + estadosSel.size
        textoFiltrar.text = if (n > 0) "Filtrar animes ($n)" else "Filtrar animes"
        flechaFiltrar.text = "▾"
    }

    private fun fijarTextoModulo(t: String) {
        pModulo.text = t
        pModuloInicio.text = t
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
        if (pestana == P_CATALOGO) cargarFiltro(true) else actualizar()
    }

    // Módulos que tienen TODAS las opciones elegidas, con los parámetros que hay que mandarle a cada uno
    private fun destinosFiltro(): List<Pair<Modulo, Map<String, String>>> {
        if (seleccion.isEmpty()) {
            // Sin filtros: el catálogo normal del módulo elegido
            val m = modulosCargados.firstOrNull {
                it.nombre == moduloSel && it.fuente.isNotEmpty() && MotorHub.esFormatoHub(it.fuente)
            } ?: return emptyList()
            return listOf(Pair(m, emptyMap<String, String>()))
        }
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
            if (seleccion.isNotEmpty()) {
                Toast.makeText(this, "Este módulo no tiene esa combinación de filtros", Toast.LENGTH_SHORT).show()
            }
            actualizar()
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

    // ---------- Hoja "Filtrar" (panel inferior con chips) ----------

    private fun filtrosLocales(): List<Triple<String, List<String>, MutableSet<String>>> {
        val base = todos.filter { moduloPasa(it) }
        return listOf(
            Triple("Género", base.flatMap { it.generos }.distinct().sorted(), generosSel),
            Triple("Tipo", base.map { it.tipo }.filter { it.isNotEmpty() }.distinct().sorted(), tiposSel),
            Triple("Estado", base.map { it.estado }.filter { it.isNotEmpty() }.distinct().sorted(), estadosSel)
        )
    }

    private fun chipFiltro(texto: String, marcado: Boolean, alTocar: () -> Unit): TextView {
        val t = TextView(this)
        t.text = texto
        t.textSize = 15f
        t.setTextColor(Color.WHITE)
        t.setTypeface(null, if (marcado) Typeface.BOLD else Typeface.NORMAL)
        t.setPadding(dp(18), dp(10), dp(18), dp(10))
        t.background = if (marcado) Ui.fondo(this, Ui.ROSA, 22)
        else Ui.fondo(this, Color.parseColor("#26222F"), 22, Ui.BORDE)
        t.setOnClickListener { alTocar() }
        return t
    }

    private fun abrirHojaFiltros() {
        val remotos = filtrosRemotos()
        val locales = if (remotos.isEmpty()) filtrosLocales().filter { it.second.isNotEmpty() } else emptyList()
        if (remotos.isEmpty() && locales.isEmpty()) return

        // Lo elegido se guarda aparte y solo se aplica con "Ver animes"
        val tmpRemoto = LinkedHashMap<String, String>(seleccion)
        val tmpLocal = LinkedHashMap<String, MutableSet<String>>()
        for (l in locales) tmpLocal[l.first] = l.third.toMutableSet()

        val dialogo = android.app.Dialog(this)
        dialogo.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)
        val radio = dp(26).toFloat()
        val hoja = LinearLayout(this)
        hoja.orientation = LinearLayout.VERTICAL
        val fondoHoja = GradientDrawable()
        fondoHoja.setColor(Color.parseColor("#17141F"))
        fondoHoja.cornerRadii = floatArrayOf(radio, radio, radio, radio, 0f, 0f, 0f, 0f)
        hoja.background = fondoHoja
        hoja.setPadding(dp(18), dp(10), dp(18), dp(16))

        // Asa superior
        val asa = View(this)
        asa.background = Ui.fondo(this, Color.parseColor("#4A4658"), 3)
        val lpAsa = LinearLayout.LayoutParams(dp(44), dp(5))
        lpAsa.gravity = Gravity.CENTER_HORIZONTAL
        lpAsa.bottomMargin = dp(6)
        hoja.addView(asa, lpAsa)

        // Título + cerrar
        val cabeza = LinearLayout(this)
        cabeza.orientation = LinearLayout.HORIZONTAL
        cabeza.gravity = Gravity.CENTER_VERTICAL
        val tit = TextView(this)
        tit.text = "Filtrar"
        tit.setTextColor(Color.WHITE)
        tit.textSize = 26f
        tit.setTypeface(null, Typeface.BOLD)
        cabeza.addView(tit, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        val cerrar = TextView(this)
        cerrar.text = "✕"
        cerrar.setTextColor(Color.WHITE)
        cerrar.textSize = 22f
        cerrar.gravity = Gravity.CENTER
        cerrar.setPadding(dp(10), dp(6), dp(6), dp(6))
        cerrar.setOnClickListener { dialogo.dismiss() }
        cabeza.addView(cerrar)
        hoja.addView(cabeza)

        // Un bloque de chips por cada filtro
        val cuerpo = LinearLayout(this)
        cuerpo.orientation = LinearLayout.VERTICAL
        val refrescos = mutableListOf<() -> Unit>()

        fun seccion(nombre: String, opciones: List<String>, marcada: (String) -> Boolean, alTocar: (String) -> Unit) {
            val encabezado = TextView(this)
            encabezado.text = nombre
            encabezado.setTextColor(Color.WHITE)
            encabezado.textSize = 20f
            encabezado.setTypeface(null, Typeface.BOLD)
            encabezado.setPadding(0, dp(20), 0, dp(10))
            cuerpo.addView(encabezado)
            val flujo = FlujoChips(this, dp(8), dp(10))
            fun rellenar() {
                flujo.removeAllViews()
                for (o in opciones) {
                    flujo.addView(chipFiltro(o, marcada(o)) {
                        alTocar(o)
                        rellenar()
                    })
                }
            }
            rellenar()
            refrescos.add { rellenar() }
            cuerpo.addView(
                flujo,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
        }

        for (f in remotos) {
            seccion(f.nombre, f.opciones.keys.toList(), { tmpRemoto[f.nombre] == it }) { o ->
                if (tmpRemoto[f.nombre] == o) {
                    tmpRemoto.remove(f.nombre)
                } else {
                    tmpRemoto[f.nombre] = o
                }
            }
        }
        for (l in locales) {
            val set = tmpLocal.getValue(l.first)
            seccion(l.first, l.second, { set.contains(it) }) { o ->
                if (set.contains(o)) {
                    set.remove(o)
                } else {
                    set.add(o)
                }
            }
        }

        val maxAlto = (resources.displayMetrics.heightPixels * 0.62f).toInt()
        val scroll = object : ScrollView(this) {
            override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
                super.onMeasure(
                    widthMeasureSpec,
                    View.MeasureSpec.makeMeasureSpec(maxAlto, View.MeasureSpec.AT_MOST)
                )
            }
        }
        scroll.isVerticalScrollBarEnabled = false
        scroll.addView(cuerpo)
        hoja.addView(scroll)

        // Botones: Limpiar / Ver animes
        val pie = LinearLayout(this)
        pie.orientation = LinearLayout.HORIZONTAL
        val limpiar = TextView(this)
        limpiar.text = "Limpiar"
        limpiar.setTextColor(Color.WHITE)
        limpiar.textSize = 17f
        limpiar.setTypeface(null, Typeface.BOLD)
        limpiar.gravity = Gravity.CENTER
        limpiar.background = Ui.fondo(this, Color.parseColor("#2E2A3A"), 28)
        val ver = TextView(this)
        ver.text = "Ver animes"
        ver.setTextColor(Color.WHITE)
        ver.textSize = 17f
        ver.setTypeface(null, Typeface.BOLD)
        ver.gravity = Gravity.CENTER
        ver.background = Ui.fondo(this, Ui.ROSA, 28)
        val lpLimpiar = LinearLayout.LayoutParams(0, dp(54), 1f)
        lpLimpiar.rightMargin = dp(6)
        val lpVer = LinearLayout.LayoutParams(0, dp(54), 1f)
        lpVer.leftMargin = dp(6)
        pie.addView(limpiar, lpLimpiar)
        pie.addView(ver, lpVer)
        val lpPie = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        )
        lpPie.topMargin = dp(16)
        hoja.addView(pie, lpPie)

        limpiar.setOnClickListener {
            tmpRemoto.clear()
            for (s in tmpLocal.values) s.clear()
            for (r in refrescos) r()
        }
        ver.setOnClickListener {
            dialogo.dismiss()
            if (remotos.isNotEmpty()) {
                seleccion.clear()
                seleccion.putAll(tmpRemoto)
                val gd = generoDirecto
                if (gd != null && !tmpRemoto.values.contains(gd.first)) generoDirecto = null
                aplicarSeleccion()
            } else {
                for (l in locales) {
                    l.third.clear()
                    l.third.addAll(tmpLocal.getValue(l.first))
                }
                reconstruirFiltros()
                actualizar()
            }
        }

        dialogo.setContentView(hoja)
        val ventana = dialogo.window
        if (ventana != null) {
            ventana.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            ventana.setGravity(Gravity.BOTTOM)
            ventana.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            val atributos = ventana.attributes
            atributos.windowAnimations = android.R.style.Animation_InputMethod
            ventana.attributes = atributos
        }
        dialogo.show()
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
        sinMasInicio = false
        if (::botonMas.isInitialized) botonMas.visibility = View.GONE
    }

    private fun moduloMas(): Modulo? = modulosCargados.firstOrNull {
        it.nombre == moduloSel && it.fuente.isNotEmpty() && MotorHub.esFormatoHub(it.fuente)
    }

    // Se ve solo en Inicio, sin filtros, cuando llegas al final de la lista
    private fun mostrarBotonMas() {
        if (!::botonMas.isInitialized) return
        val ok = pestana == P_INICIO && visibles.isNotEmpty() && moduloMas() != null && cargandoMas
        botonMas.visibility = if (ok) View.VISIBLE else View.GONE
    }

    // Carga automática: cuando falta poco para llegar al final de la lista del Inicio se trae el siguiente lote
    private fun revisarFinInicio() {
        if (!::vistaInicio.isInitialized) return
        if (pestana != P_INICIO || cargandoMas || sinMasInicio) return
        if (visibles.isEmpty() || moduloMas() == null) return
        val altoVista = vistaInicio.height
        val hijo = vistaInicio.getChildAt(0) ?: return
        if (altoVista <= 0) return
        val restante = hijo.bottom - (vistaInicio.scrollY + altoVista)
        if (restante < altoVista * 1.5f) cargarMas()
    }

    private fun cargarMas() {
        if (cargandoMas) return
        val m = moduloMas() ?: return
        cargandoMas = true
        botonMas.text = "Cargando más…"
        mostrarBotonMas()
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
                paginaMas = usada
                paginaCatalogo = cat
                if (nuevos.isNotEmpty()) {
                    itemsMas = itemsMas + nuevos
                    Repositorio.agregarARegistro(nuevos)
                } else {
                    // Se detiene la carga automática (se reanuda al refrescar o cambiar de módulo)
                    sinMasInicio = true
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
                if (values.has("favoritos_datos")) values.put("favoritos_datos", Favoritos.exportar(prefs))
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
                        // Las listas vuelven como conjunto de textos, igual que se guardaron
                        is JSONArray -> editor.putStringSet(k, (0 until v.length()).map { v.getString(it) }.toSet())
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

    private fun abrirDetalle(item: Item, reanudar: Boolean = false) {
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
        intent.putExtra("reanudar", reanudar)
        // Se manda el enlace y el módulo directamente: así el anime abre aunque venga de un filtro o de la búsqueda
        intent.putExtra("id", item.id)
        intent.putExtra("fuente", item.fuente)
        intent.putExtra("modulo", item.modulo)
        startActivity(intent)
    }


    // El banner del inicio llega hasta arriba, por detrás de la barra de estado. En las demás pestañas
    // todo queda como antes (así el teclado de la búsqueda sigue funcionando bien).
    private fun ponerModoInmersivo(activar: Boolean) {
        if (activar == inmersivo) return
        inmersivo = activar
        if (activar) {
            window.statusBarColor = Color.TRANSPARENT
            window.decorView.systemUiVisibility =
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        } else {
            window.statusBarColor = colorEstadoOriginal
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
        }
    }

    // ---------- Inicio: banner en carrusel + últimos episodios ----------

    private fun construirVistaInicio() {
        val ancho = resources.displayMetrics.widthPixels
        altoBanner = (ancho * 1.3f).toInt()

        vistaInicio = ScrollView(this)
        vistaInicio.isVerticalScrollBarEnabled = false
        vistaInicio.setBackgroundColor(Ui.FONDO)

        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL

        // Banner: dos imágenes que se deslizan una sobre otra
        bannerContenedor = FrameLayout(this)
        bannerContenedor.setBackgroundColor(Ui.FONDO)
        bannerA = ImageView(this)
        bannerA.scaleType = ImageView.ScaleType.CENTER_CROP
        bannerB = ImageView(this)
        bannerB.scaleType = ImageView.ScaleType.CENTER_CROP
        bannerB.visibility = View.INVISIBLE
        val llena = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
        )
        bannerContenedor.addView(bannerA, llena)
        bannerContenedor.addView(bannerB, FrameLayout.LayoutParams(llena))

        // Sombra arriba (para que se lean los botones) y degradado abajo (se mezcla con el fondo)
        val sombraArriba = View(this)
        sombraArriba.background = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.argb(150, 0, 0, 0), Color.TRANSPARENT)
        )
        bannerContenedor.addView(
            sombraArriba, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, altoEstado + dp(70))
        )
        val degradado = View(this)
        degradado.background = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(Color.TRANSPARENT, Color.argb(170, 18, 16, 28), Ui.FONDO)
        )
        bannerContenedor.addView(
            degradado,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, (altoBanner * 0.45f).toInt(), Gravity.BOTTOM)
        )

        // Título del anime y puntos del carrusel
        val cajaTexto = LinearLayout(this)
        cajaTexto.orientation = LinearLayout.VERTICAL
        cajaTexto.gravity = Gravity.CENTER_HORIZONTAL
        cajaTexto.setPadding(dp(20), 0, dp(20), 0)
        bannerTitulo = TextView(this)
        bannerTitulo.setTextColor(Color.WHITE)
        bannerTitulo.textSize = 28f
        bannerTitulo.setTypeface(null, Typeface.BOLD)
        bannerTitulo.gravity = Gravity.CENTER
        bannerTitulo.maxLines = 2
        bannerTitulo.ellipsize = TextUtils.TruncateAt.END
        bannerTitulo.setShadowLayer(8f, 0f, 2f, Color.BLACK)
        cajaTexto.addView(bannerTitulo)
        bannerSub = TextView(this)
        bannerSub.setTextColor(Ui.ROSA)
        bannerSub.textSize = 15f
        bannerSub.setTypeface(null, Typeface.BOLD)
        bannerSub.gravity = Gravity.CENTER
        bannerSub.maxLines = 1
        bannerSub.setPadding(0, dp(4), 0, 0)
        cajaTexto.addView(bannerSub)
        bannerPuntos = LinearLayout(this)
        bannerPuntos.orientation = LinearLayout.HORIZONTAL
        bannerPuntos.gravity = Gravity.CENTER
        bannerPuntos.setPadding(0, dp(12), 0, 0)
        cajaTexto.addView(bannerPuntos)
        val lpTexto = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM
        )
        lpTexto.bottomMargin = dp(14)
        bannerContenedor.addView(cajaTexto, lpTexto)

        // Arriba a la derecha: buscar y selector de módulos (el selector sigue igual que antes)
        val arriba = LinearLayout(this)
        arriba.orientation = LinearLayout.HORIZONTAL
        arriba.gravity = Gravity.CENTER_VERTICAL
        pModuloInicio = Ui.pildora(this, "Módulos ▾", 14f)
        pModuloInicio.background = Ui.fondo(this, Color.argb(150, 0, 0, 0), 22, Color.argb(90, 255, 255, 255))
        arriba.addView(pModuloInicio)
        val lpArriba = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.END
        )
        lpArriba.topMargin = altoEstado + dp(8)
        lpArriba.rightMargin = dp(12)
        bannerContenedor.addView(arriba, lpArriba)

        // Tocar el banner abre el anime; deslizar de lado cambia de anime
        var inicioX = 0f
        var inicioY = 0f
        bannerContenedor.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    inicioX = ev.x
                    inicioY = ev.y
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = Math.abs(ev.x - inicioX)
                    val dy = Math.abs(ev.y - inicioY)
                    if (dx > dp(10) && dx > dy) v.parent?.requestDisallowInterceptTouchEvent(true)
                }
                MotionEvent.ACTION_UP -> {
                    val dx = ev.x - inicioX
                    val dy = ev.y - inicioY
                    val n = bannerItems.size
                    if (Math.abs(dx) > dp(40) && Math.abs(dx) > Math.abs(dy)) {
                        if (n > 1) {
                            if (dx < 0) mostrarBanner((bannerIdx + 1) % n, 1)
                            else mostrarBanner((bannerIdx - 1 + n) % n, -1)
                            reiniciarTemporizadorBanner()
                        }
                    } else if (Math.abs(dx) < dp(10) && Math.abs(dy) < dp(10)) {
                        bannerItems.getOrNull(bannerIdx)?.let { abrirDetalle(it) }
                    }
                }
            }
            true
        }
        col.addView(
            bannerContenedor,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, altoBanner)
        )

        filaContinuar = LinearLayout(this)
        filaContinuar.orientation = LinearLayout.VERTICAL
        col.addView(filaContinuar)

        // Últimos episodios
        tituloUltimos = TextView(this)
        tituloUltimos.text = "Últimos episodios"
        tituloUltimos.setTextColor(Color.WHITE)
        tituloUltimos.textSize = 22f
        tituloUltimos.setTypeface(null, Typeface.BOLD)
        tituloUltimos.setPadding(dp(16), dp(6), dp(16), dp(12))
        col.addView(tituloUltimos)

        mensajeInicio = TextView(this)
        mensajeInicio.setTextColor(Ui.GRIS)
        mensajeInicio.textSize = 15f
        mensajeInicio.setPadding(dp(16), dp(6), dp(16), dp(12))
        mensajeInicio.visibility = View.GONE
        col.addView(mensajeInicio)

        listaUltimos = LinearLayout(this)
        listaUltimos.orientation = LinearLayout.VERTICAL
        listaUltimos.setPadding(dp(16), 0, dp(16), 0)
        col.addView(
            listaUltimos,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        )
        val espacio = View(this)
        col.addView(espacio, LinearLayout.LayoutParams(1, dp(28)))

        vistaInicio.addView(
            col,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT)
        )
    }

    // Se llama cada vez que cambia la lista del inicio
    private fun construirInicio() {
        renovarBanner()

        val vacio = visibles.isEmpty()
        mensajeInicio.visibility = if (vacio) View.VISIBLE else View.GONE
        mensajeInicio.text = when {
            todos.isEmpty() && cargandoModulos -> "Cargando módulos..."
            todos.isEmpty() -> "Sin contenido. Toca Módulos para agregar uno."
            else -> "Sin resultados en este módulo"
        }
        tituloUltimos.visibility = if (vacio) View.GONE else View.VISIBLE
        construirListaUltimos()
    }

    // Banner: animes al azar del catálogo, de géneros distintos y que no estén en el inicio.
    // Cambian al entrar a la app o al cambiar de módulo.
    private fun renovarBanner() {
        val clave = "$moduloSel|${KuroApp.sesion}"
        val propios = todos.filter { moduloPasa(it) }
        if (propios.isEmpty()) {
            bannerClave = ""
            ponerBanner(emptyList(), false)
            return
        }
        if (clave == bannerClave) return
        bannerClave = clave
        val m = moduloMas()
        if (m == null) {
            // Módulo sin catálogo: se usan los del inicio
            ponerBanner(propios.filter { it.portada.isNotBlank() }.shuffled().take(6), false)
            return
        }
        val enInicio = (propios + itemsMas).map { it.titulo.trim().lowercase() }.toSet()
        // La tanda preparada la vez anterior sale al instante; mientras, se prepara la próxima
        val guardados = leerBanner(m).filter { it.titulo.trim().lowercase() !in enInicio }
        bannerVistos.addAll(guardados.map { it.titulo.trim().lowercase() })
        ponerBanner(guardados, guardados.isEmpty())
        val vistos = bannerVistos.toSet()
        Thread {
            var nuevos = buscarBanner(m, enInicio + vistos) { parcial ->
                // Primera vez: se van mostrando según llegan
                if (guardados.isEmpty()) runOnUiThread { if (clave == bannerClave) sumarBanner(parcial) }
            }
            if (guardados.isEmpty()) {
                val primeros = nuevos
                runOnUiThread {
                    if (clave == bannerClave && primeros.isEmpty()) {
                        ponerBanner(propios.filter { it.portada.isNotBlank() }.shuffled().take(6), false)
                    }
                }
            }
            // La próxima tanda: se buscan más y se quedan las de mejor imagen
            val candidatos = buscarBanner(
                m, enInicio + vistos + nuevos.map { it.titulo.trim().lowercase() }, 14
            ) {}
            val anchos = ArrayList<Pair<Item, Int>>()
            for (c in candidatos) {
                anchos.add(c to ImageLoader.anchoBanner(c.titulo, c.portada))
                if (anchos.count { it.second >= 600 } >= 6) break
            }
            nuevos = anchos.sortedByDescending { it.second }.take(6).map { it.first }.shuffled()
            guardarBanner(m, nuevos)
            // Las portadas de la próxima vez quedan ya descargadas
            for (it in nuevos) ImageLoader.precargarBanner(it.portada, it.titulo)
        }.start()
    }

    // Busca hasta 6 animes pidiendo varios géneros a la vez
    private fun buscarBanner(m: Modulo, excluir: Set<String>, cuantos: Int = 6, alLlegar: (List<Item>) -> Unit): List<Item> {
        val genero = m.filtros.firstOrNull {
            Regex("g[eé]nero|genre|categor").containsMatchIn((it.nombre + " " + it.clave).lowercase())
        }
        val porGenero = genero?.opciones?.shuffled()?.take(8)?.map { mapOf(genero.clave to it.second) to 1 }
            ?: emptyList()
        val paginas = ((2..8).shuffled().take(2) + 1).map { emptyMap<String, String>() to it }
        val elegidos = LinkedHashMap<String, Item>()
        val pool = java.util.concurrent.Executors.newFixedThreadPool(4)
        try {
            for (grupo in listOf(porGenero, paginas)) {
                if (elegidos.size >= cuantos) break
                val cola = java.util.concurrent.ExecutorCompletionService<List<Item>>(pool)
                for ((filtros, pagina) in grupo) cola.submit(java.util.concurrent.Callable<List<Item>> {
                    try {
                        MotorHub.catalogo(m.fuente, filtros, pagina)
                    } catch (e: Exception) {
                        emptyList()
                    }
                })
                for (i in grupo.indices) {
                    val max = if (grupo === porGenero) 1 else cuantos - elegidos.size
                    cola.take().get().filter {
                        val t = it.titulo.trim().lowercase()
                        it.portada.isNotBlank() && t !in excluir && t !in elegidos
                    }.shuffled().take(max).forEach { elegidos[it.titulo.trim().lowercase()] = it }
                    if (elegidos.isNotEmpty()) alLlegar(elegidos.values.toList())
                    if (elegidos.size >= cuantos) break
                }
            }
        } finally {
            pool.shutdownNow()
        }
        return elegidos.values.take(cuantos)
    }

    // Añade los recién llegados sin reiniciar el carrusel
    private fun sumarBanner(lista: List<Item>) {
        Repositorio.agregarARegistro(lista)
        bannerVistos.addAll(lista.map { it.titulo.trim().lowercase() })
        if (bannerItems.isEmpty()) {
            ponerBanner(lista, false)
        } else if (lista.size > bannerItems.size) {
            for (it in lista.drop(bannerItems.size)) ImageLoader.precargarBanner(it.portada, it.titulo)
            bannerItems = lista
            pintarPuntos()
        }
    }

    private fun guardarBanner(m: Modulo, lista: List<Item>) {
        if (lista.isEmpty()) return
        val arr = org.json.JSONArray()
        for (i in lista) arr.put(
            org.json.JSONObject().put("t", i.titulo).put("p", i.portada).put("d", i.descripcion)
                .put("m", i.modulo).put("id", i.id).put("u", i.ultimo)
        )
        prefs.edit().putString("banner_" + m.nombre, arr.toString()).apply()
    }

    private fun leerBanner(m: Modulo): List<Item> = try {
        val arr = org.json.JSONArray(prefs.getString("banner_" + m.nombre, "[]"))
        val lista = (0 until arr.length()).map {
            val o = arr.getJSONObject(it)
            Item(
                titulo = o.getString("t"), episodios = emptyList(), portada = o.getString("p"),
                descripcion = o.optString("d"), modulo = o.optString("m"),
                ultimo = o.optString("u"), id = o.optString("id"), fuente = m.fuente
            )
        }
        Repositorio.agregarARegistro(lista)
        lista
    } catch (e: Exception) {
        emptyList()
    }

    private fun ponerBanner(lista: List<Item>, cargando: Boolean) {
        bannerItems = lista
        bannerIdx = 0
        val lp = bannerContenedor.layoutParams
        lp.height = if (lista.isEmpty() && !cargando) altoEstado + dp(80) else altoBanner
        bannerContenedor.layoutParams = lp
        fijarBanner()
        reiniciarTemporizadorBanner()
    }

    // Muestra el primer anime del carrusel sin animación
    private fun fijarBanner() {
        bannerA.animate().cancel()
        bannerB.animate().cancel()
        bannerA.translationX = 0f
        bannerB.translationX = 0f
        bannerA.visibility = View.VISIBLE
        bannerB.visibility = View.INVISIBLE
        bannerFrenteA = true
        val item = bannerItems.getOrNull(0)
        if (item == null) {
            bannerA.setImageDrawable(null)
            bannerTitulo.text = ""
            bannerSub.text = ""
            bannerSub.visibility = View.GONE
            bannerPuntos.removeAllViews()
            return
        }
        ImageLoader.cargarBanner(item.portada, bannerA, item.titulo)
        // Los demás del carrusel se van preparando (con su versión HD) para que ya estén listos al llegar
        for (otro in bannerItems.drop(1)) ImageLoader.precargarBanner(otro.portada, otro.titulo)
        ponerTextoBanner(item)
        pintarPuntos()
    }

    private fun ponerTextoBanner(item: Item) {
        bannerTitulo.text = item.titulo
        val etiqueta = if (item.ultimo.isNotEmpty()) item.ultimo else (item.episodios.lastOrNull()?.titulo ?: "")
        bannerSub.text = if (etiqueta.startsWith("Ver ")) "" else etiqueta
        bannerSub.visibility = if (etiqueta.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun pintarPuntos() {
        bannerPuntos.removeAllViews()
        if (bannerItems.size < 2) return
        for (i in bannerItems.indices) {
            val activo = i == bannerIdx
            val punto = View(this)
            punto.background = Ui.fondo(this, if (activo) Color.WHITE else Color.argb(110, 255, 255, 255), 3)
            val lp = LinearLayout.LayoutParams(if (activo) dp(18) else dp(6), dp(6))
            lp.setMargins(dp(3), 0, dp(3), 0)
            bannerPuntos.addView(punto, lp)
        }
    }

    // Pasa al anime i deslizando la imagen (dir = 1 entra por la derecha, -1 por la izquierda)
    private fun mostrarBanner(i: Int, dir: Int) {
        val item = bannerItems.getOrNull(i) ?: return
        val entra = if (bannerFrenteA) bannerB else bannerA
        val sale = if (bannerFrenteA) bannerA else bannerB
        bannerFrenteA = !bannerFrenteA
        bannerIdx = i
        ImageLoader.cargarBanner(item.portada, entra, item.titulo)
        ponerTextoBanner(item)
        pintarPuntos()
        val w = bannerContenedor.width.toFloat().let { if (it > 0f) it else resources.displayMetrics.widthPixels.toFloat() }
        entra.animate().cancel()
        sale.animate().cancel()
        entra.visibility = View.VISIBLE
        entra.translationX = dir * w
        entra.animate().translationX(0f).setDuration(380).start()
        sale.animate().translationX(-dir * w).setDuration(380).start()
    }

    // El carrusel cambia solo cada 4 segundos
    private fun reiniciarTemporizadorBanner() {
        handler.removeCallbacks(rotarBanner)
        handler.postDelayed(rotarBanner, 4000)
    }

    private var conocidos: Set<String> = emptySet()   // lo que ya había al entrar
    private var conocidosClave = ""

    private fun claveAviso(item: Item) = item.titulo + "|" + item.ultimo

    private var hoySesion = -1

    // Consulta una vez por entrada qué salió hoy y repinta las etiquetas
    private fun cargarHoy() {
        if (hoySesion == KuroApp.sesion) return
        hoySesion = KuroApp.sesion
        Thread {
            if (Hoy.cargar()) runOnUiThread { if (!isFinishing) construirListaUltimos() }
        }.start()
    }

    // ESTRENO: primer episodio. NUEVO: no estaba la última vez que entraste.
    private fun avisoDe(item: Item): String? {
        val clave = "conocidos_$moduloSel|${KuroApp.sesion}"
        if (clave != conocidosClave) {
            conocidosClave = clave
            conocidos = HashSet(prefs.getStringSet("conocidos_$moduloSel", emptySet()) ?: emptySet())
        }
        val primero = Regex("(?i)^\\s*(episodio|cap[ií]tulo|ep\\.?)\\s*0*1\\s*$").matches(item.ultimo)
        return when {
            primero -> "ESTRENO"
            Hoy.es(item.titulo, item.ultimo) -> "HOY"
            conocidos.isNotEmpty() && claveAviso(item) !in conocidos -> "NUEVO"
            else -> null
        }
    }

    private fun recordarRecientes() {
        if (visibles.isEmpty()) return
        val todo = HashSet(prefs.getStringSet("conocidos_$moduloSel", emptySet()) ?: emptySet())
        if (todo.size > 600) todo.clear()
        var cambio = false
        visibles.take(24).forEach { if (todo.add(claveAviso(it))) cambio = true }
        if (!cambio) return
        prefs.edit().putStringSet("conocidos_$moduloSel", todo).apply()
    }

    // Últimos episodios en vertical: filas de 3 tarjetas; al llegar al final se cargan más solas
    private fun construirContinuar() {
        if (!::filaContinuar.isInitialized) return
        filaContinuar.removeAllViews()
        // Solo lo del módulo elegido
        val lista = Continuar.leer(prefs).mapNotNull { o ->
            val modulo = o.optString("m")
            val item = Item(
                titulo = o.optString("t"), episodios = emptyList(), portada = o.optString("p"),
                descripcion = o.optString("d"), modulo = modulo, id = o.optString("id"),
                fuente = modulosCargados.firstOrNull { it.nombre == modulo }?.fuente ?: ""
            )
            if (moduloPasa(item) && item.fuente.isNotEmpty()) item else null
        }
        if (lista.isEmpty()) return

        fun texto(t: String, tam: Float, color: Int) = TextView(this).apply {
            text = t
            textSize = tam
            setTextColor(color)
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        val cabecera = texto("Continuar viendo", 22f, Color.WHITE)
        cabecera.setTypeface(null, Typeface.BOLD)
        cabecera.setPadding(dp(16), dp(6), dp(16), dp(12))
        filaContinuar.addView(cabecera)

        val fila = LinearLayout(this)
        fila.setPadding(dp(16), 0, dp(6), dp(14))
        for (item in lista) {
            val ep = Progreso.ultimo(prefs, item.titulo) ?: ""
            val seg = Progreso.posicion(prefs, item.titulo, ep) / 1000
            val estado = when {
                seg > 0 -> "$ep · %d:%02d".format(seg / 60, seg % 60)
                Progreso.esVisto(prefs, item.titulo, ep) -> "$ep visto"
                else -> ep
            }
            val tarjeta = LinearLayout(this)
            tarjeta.orientation = LinearLayout.VERTICAL
            val img = ImageView(this)
            img.scaleType = ImageView.ScaleType.CENTER_CROP
            img.background = Ui.fondo(this, Ui.FONDO, 12)
            img.clipToOutline = true
            tarjeta.addView(img, LinearLayout.LayoutParams(dp(112), dp(160)))
            ImageLoader.cargar(item.portada, img, item.titulo)
            tarjeta.addView(texto(item.titulo, 13f, Color.WHITE))
            tarjeta.addView(texto(estado, 12f, Ui.ROSA))
            tarjeta.setOnClickListener { abrirDetalle(item, true) }
            tarjeta.setOnLongClickListener {
                Continuar.quitar(prefs, item.titulo, item.modulo)
                construirContinuar()
                Toast.makeText(this, "Quitado de Continuar viendo", Toast.LENGTH_SHORT).show()
                true
            }
            val lp = LinearLayout.LayoutParams(dp(112), LinearLayout.LayoutParams.WRAP_CONTENT)
            lp.rightMargin = dp(10)
            fila.addView(tarjeta, lp)
        }
        val scroll = android.widget.HorizontalScrollView(this)
        scroll.isHorizontalScrollBarEnabled = false
        scroll.addView(fila)
        filaContinuar.addView(scroll)
    }

    private fun construirListaUltimos() {
        construirContinuar()
        val yAnterior = vistaInicio.scrollY
        cargarHoy()
        listaUltimos.removeAllViews()
        val columnas = 3
        val hueco = dp(10)
        val ancho = (resources.displayMetrics.widthPixels - dp(16) * 2 - hueco * (columnas - 1)) / columnas
        val alto = ancho * 3 / 2
        for (inicio in visibles.indices step columnas) {
            val fila = LinearLayout(this)
            fila.orientation = LinearLayout.HORIZONTAL
            for (c in 0 until columnas) {
                val item = visibles.getOrNull(inicio + c)
                val lp = LinearLayout.LayoutParams(ancho, LinearLayout.LayoutParams.WRAP_CONTENT)
                if (c < columnas - 1) lp.rightMargin = hueco
                if (item == null) {
                    fila.addView(View(this), lp)
                    continue
                }
                val tarjeta = LinearLayout(this)
                tarjeta.orientation = LinearLayout.VERTICAL

                val img = ImageView(this)
                img.scaleType = ImageView.ScaleType.CENTER_CROP
                img.background = Ui.fondo(this, Ui.PILDORA, 14)
                Ui.redondear(img, dp(14).toFloat())
                val marco = FrameLayout(this)
                marco.addView(img, FrameLayout.LayoutParams(ancho, alto))
                tarjeta.addView(marco, LinearLayout.LayoutParams(ancho, alto))
                ImageLoader.cargar(item.portada, img, item.titulo)
                // Solo las primeras filas son lanzamientos recientes
                val aviso = if (inicio + c < 24) avisoDe(item) else null
                val esFinal = inicio + c < 24 && Hoy.esFinal(item.titulo, item.ultimo)
                if (aviso != null || esFinal) {
                    // Insignias una debajo de otra: HOY / ESTRENO / NUEVO y, debajo, FINALIZADO
                    val pila = LinearLayout(this)
                    pila.orientation = LinearLayout.VERTICAL
                    fun insignia(texto: String, color: Int, margenArriba: Int) {
                        val b = TextView(this)
                        b.text = texto
                        b.setTextColor(Color.WHITE)
                        b.textSize = 11f
                        b.setTypeface(null, Typeface.BOLD)
                        b.setPadding(dp(8), dp(3), dp(8), dp(3))
                        b.background = Ui.fondo(this, color, 8)
                        val lpi = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                        )
                        lpi.topMargin = margenArriba
                        pila.addView(b, lpi)
                    }
                    if (aviso != null) insignia(aviso, if (aviso == "ESTRENO") Color.rgb(226, 18, 36) else Ui.ROSA, 0)
                    if (esFinal) insignia("FINALIZADO", Color.rgb(46, 125, 90), if (aviso != null) dp(4) else 0)
                    val lpb = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT
                    )
                    lpb.setMargins(dp(6), dp(6), 0, 0)
                    marco.addView(pila, lpb)
                }

                val txt = TextView(this)
                txt.text = item.titulo
                txt.setTextColor(Color.WHITE)
                txt.textSize = 14f
                txt.setTypeface(null, Typeface.BOLD)
                txt.setLines(2)
                txt.ellipsize = TextUtils.TruncateAt.END
                txt.setPadding(dp(2), dp(8), 0, 0)
                tarjeta.addView(txt)

                val etiqueta = if (item.ultimo.isNotEmpty()) item.ultimo else (item.episodios.lastOrNull()?.titulo ?: "")
                if (etiqueta.isNotEmpty()) {
                    val ep = TextView(this)
                    ep.text = etiqueta
                    ep.setTextColor(Ui.GRIS)
                    ep.textSize = 13f
                    ep.maxLines = 1
                    ep.setPadding(dp(2), dp(2), 0, 0)
                    tarjeta.addView(ep)
                }
                tarjeta.setOnClickListener { abrirDetalle(item) }
                fila.addView(tarjeta, lp)
            }
            val lpFila = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lpFila.bottomMargin = dp(14)
            listaUltimos.addView(fila, lpFila)
        }
        // Al final de la lista: aviso "Cargando más…" (los días anteriores se traen solos)
        val lpMas = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(52))
        lpMas.topMargin = dp(4)
        listaUltimos.addView(botonMas, lpMas)
        recordarRecientes()
        vistaInicio.post { vistaInicio.scrollTo(0, yAnterior) }
        vistaInicio.post { revisarFinInicio() }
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
            ImageLoader.cargar(item.portada, img, item.titulo)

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

    // Tarjetas grandes en 2 columnas (Catálogo), con insignias de tipo y estado.
    private inner class AdaptadorTarjetas(private val items: List<Item>) : BaseAdapter() {

        private val alto = ((resources.displayMetrics.widthPixels - dp(14) * 2 - dp(14)) / 2) * 7 / 5

        override fun getCount() = items.size
        override fun getItem(position: Int): Any = items[position]
        override fun getItemId(position: Int) = position.toLong()

        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val item = items[position]
            val celda = LinearLayout(this@MainActivity)
            celda.orientation = LinearLayout.VERTICAL

            val marco = FrameLayout(this@MainActivity)
            val img = ImageView(this@MainActivity)
            img.scaleType = ImageView.ScaleType.CENTER_CROP
            img.background = Ui.fondo(this@MainActivity, Ui.PILDORA, 12)
            Ui.redondear(img, dp(12).toFloat())
            marco.addView(
                img, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
            )
            ImageLoader.cargar(item.portada, img, item.titulo)

            run {
                val etiquetas = listOf(item.tipo, item.estado).filter { it.isNotBlank() }
                if (etiquetas.isNotEmpty()) {
                    val caja = LinearLayout(this@MainActivity)
                    caja.orientation = LinearLayout.VERTICAL
                    for (e in etiquetas) {
                        val b = TextView(this@MainActivity)
                        b.text = e
                        b.setTextColor(Color.WHITE)
                        b.textSize = 12f
                        b.setTypeface(null, Typeface.BOLD)
                        b.maxLines = 1
                        b.setPadding(dp(10), dp(4), dp(10), dp(4))
                        b.background = Ui.fondo(this@MainActivity, Color.rgb(226, 18, 36), 10)
                        val lpb = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
                        )
                        lpb.bottomMargin = dp(4)
                        caja.addView(b, lpb)
                    }
                    val lpc = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT
                    )
                    lpc.setMargins(dp(8), dp(8), 0, 0)
                    marco.addView(caja, lpc)
                }
            }
            celda.addView(marco, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, alto))

            val txt = TextView(this@MainActivity)
            txt.text = item.titulo
            txt.setTextColor(Color.WHITE)
            txt.textSize = 16f
            txt.setTypeface(null, Typeface.BOLD)
            txt.maxLines = 2
            txt.ellipsize = TextUtils.TruncateAt.END
            txt.setPadding(dp(2), dp(8), 0, 0)
            celda.addView(txt)

            val sub = item.ultimo.ifEmpty { item.generos.take(2).joinToString(" · ") }
            if (sub.isNotEmpty()) {
                val st = TextView(this@MainActivity)
                st.text = sub
                st.setTextColor(Ui.GRIS)
                st.textSize = 13f
                st.maxLines = 1
                st.ellipsize = TextUtils.TruncateAt.END
                st.setPadding(dp(2), dp(2), 0, 0)
                celda.addView(st)
            }
            return celda
        }
    }
}

// Acomoda las vistas hijas de izquierda a derecha y salta de renglón cuando ya no caben
private class FlujoChips(ctx: Context, private val sepH: Int, private val sepV: Int) : ViewGroup(ctx) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val ancho = View.MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
        var x = 0
        var y = 0
        var altoFila = 0
        for (i in 0 until childCount) {
            val c = getChildAt(i)
            if (c.visibility == View.GONE) continue
            c.measure(
                View.MeasureSpec.makeMeasureSpec(ancho, View.MeasureSpec.AT_MOST),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
            )
            val w = c.measuredWidth
            val h = c.measuredHeight
            if (x > 0 && x + w > ancho) {
                x = 0
                y += altoFila + sepV
                altoFila = 0
            }
            x += w + sepH
            if (h > altoFila) altoFila = h
        }
        setMeasuredDimension(
            View.MeasureSpec.getSize(widthMeasureSpec),
            paddingTop + y + altoFila + paddingBottom
        )
    }

    override fun onLayout(cambio: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val ancho = r - l - paddingLeft - paddingRight
        var x = 0
        var y = 0
        var altoFila = 0
        for (i in 0 until childCount) {
            val c = getChildAt(i)
            if (c.visibility == View.GONE) continue
            val w = c.measuredWidth
            val h = c.measuredHeight
            if (x > 0 && x + w > ancho) {
                x = 0
                y += altoFila + sepV
                altoFila = 0
            }
            c.layout(paddingLeft + x, paddingTop + y, paddingLeft + x + w, paddingTop + y + h)
            x += w + sepH
            if (h > altoFila) altoFila = h
        }
    }
}
