package com.mistream.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.util.Rational
import androidx.annotation.RequiresApi
import androidx.media3.common.VideoSize
import android.content.SharedPreferences
import android.content.pm.ActivityInfo
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.media.AudioManager
import android.provider.Settings
import android.view.ViewConfiguration
import android.widget.SeekBar
import androidx.media3.common.C
import androidx.media3.common.TrackSelectionOverride
import kotlin.math.abs
import kotlin.math.roundToInt
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONTokener
import java.util.concurrent.Executors
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import okhttp3.OkHttpClient
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView

@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {

    private var player: ExoPlayer? = null
    private lateinit var vistaExo: PlayerView
    private lateinit var raiz: FrameLayout
    private lateinit var prefs: SharedPreferences

    private var episodios: List<Episodio> = emptyList()
    private var itemTitulo = ""
    private var indiceEp = 0
    private var servidores: List<ServerLink> = emptyList()
    private var indiceServ = 0
    private var posInicial = 0L

    // Reintentos automáticos del servidor actual (SSL inválido / formato raro)
    private var autoClave = ""
    private var skipSslForzado = false
    private var forceM3u8Forzado = false
    private var reintentosAuto = 0

    // Cliente que NO verifica certificados. Solo se usa como reintento del servidor que falló por SSL.
    private val clienteSinSsl: OkHttpClient by lazy {
        val confiarTodo = object : X509TrustManager {
            override fun checkClientTrusted(c: Array<X509Certificate>, a: String) {}
            override fun checkServerTrusted(c: Array<X509Certificate>, a: String) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val ctx = SSLContext.getInstance("TLS")
        ctx.init(null, arrayOf<TrustManager>(confiarTodo), SecureRandom())
        OkHttpClient.Builder()
            .sslSocketFactory(ctx.socketFactory, confiarTodo)
            .hostnameVerifier { _, _ -> true }
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    // Servidores del episodio actual (para el selector)
    private var listaServidores: List<ServerLink> = emptyList()
    private var reproduciendo = false

    // Controles de arriba: volver (círculo) y botones oscuros a la derecha
    private lateinit var bAtras: TextView
    private lateinit var bPip: TextView
    private lateinit var barra: LinearLayout
    private lateinit var bAnterior: TextView
    private lateinit var bSiguiente: TextView
    private lateinit var bEscala: TextView
    private lateinit var bServidores: TextView
    private lateinit var bRetro: TextView
    private lateinit var bAdelante: TextView
    private var controlesVisibles = false
    private var barraWebVisible = false
    private val ocultadorBarra = Runnable {
        barraWebVisible = false
        actualizarBarra()
    }

    // Escala: solo 3 opciones (la misma para video directo y para servidores web)
    private val modosEscala = listOf(
        AspectRatioFrameLayout.RESIZE_MODE_FIT,   // Ajustar: se ve completo
        AspectRatioFrameLayout.RESIZE_MODE_ZOOM,  // Rellenar: llena la pantalla recortando bordes
        AspectRatioFrameLayout.RESIZE_MODE_FILL   // Alargar: estira el video a toda la pantalla
    )
    private val nombresEscala = listOf("Ajustar", "Rellenar", "Alargar")
    private var idxEscala = 0

    // Servidores web (embed) dentro de la misma pantalla
    private var web: WebView? = null
    private var modoWeb = false
    private var urlsWeb: List<ServerLink> = emptyList()
    private var indiceWeb = 0
    private var fallosWeb = 0
    private var escalaWebSoportada = false
    // Servidor web: primero se abre la página del reproductor directamente (con Referer); si falla,
    // se prueba dentro de un iframe y, si también falla, se pasa al siguiente servidor.
    private var webEnIframe = false
    private var hostWeb = ""
    // Primer video directo (.m3u8 / .mp4) que pidió la página web; se puede mandar al reproductor nativo
    @Volatile private var directoDetectado: ServerLink? = null
    // Sniffer web: los enlaces candidatos se validan en segundo plano antes de aceptarlos
    private val candidatosProbados = java.util.Collections.synchronizedSet(mutableSetOf<String>())
    private val validador = Executors.newFixedThreadPool(2)
    // Si el reproductor nativo falla con un enlace detectado, no se vuelve a cambiar solo en este servidor
    private var nativoDesdeWeb = false
    private var autoBloqueado = false
    // Script del bloqueador registrado en el WebView (se cambia entre modo normal y modo suave)
    private var scriptAds: androidx.webkit.ScriptHandler? = null
    private var avisoBloqueadoMostrado = false

    // ---------- Anuncios ----------
    // Dominios de publicidad: sus peticiones se bloquean dentro del reproductor web y sus videos nunca se
    // aceptan como "video directo" del reproductor nativo.
    private fun hostEsAnuncio(host: String?): Boolean = AdBlock.hostEsAnuncio(host)
    private fun mediaEsAnuncio(u: String): Boolean = AdBlock.urlEsAnuncio(u)
    // Videos ya descartados por ser anuncios (se comparan sin parámetros y en minúsculas)
    private val descartadosAnuncio = java.util.Collections.synchronizedSet(mutableSetOf<String>())
    private var anunciosOmitidos = 0
    // Los anuncios llegan a durar hasta 4 min: un video detectado en la web más corto que esto se descarta
    private val DURACION_MIN_EPISODIO_MS = 300_000L

    // Se llama cuando el reproductor nativo ya sabe la duración del video que le mandó el sniffer web
    private fun revisarAnuncio() {
        val exo = player ?: return
        if (!nativoDesdeWeb) return
        val dur = exo.duration
        if (dur == C.TIME_UNSET || dur <= 0 || dur >= DURACION_MIN_EPISODIO_MS) return
        val d = servidores.getOrNull(indiceServ) ?: return
        descartadosAnuncio.add(d.url.substringBefore('?').substringBefore('#').lowercase())
        exo.stop()
        exo.clearMediaItems()
        nativoDesdeWeb = false
        directoDetectado = null
        anunciosOmitidos++
        if (urlsWeb.isEmpty()) return
        // Tras varios anuncios seguidos se deja el reproductor web sin cambiar solo a nativo
        val demasiados = anunciosOmitidos > 3
        if (demasiados) autoBloqueado = true
        Toast.makeText(this, "Anuncio omitido: buscando el video real…", Toast.LENGTH_SHORT).show()
        mostrarWeb(urlsWeb, desdeFallo = demasiados)
    }
    private lateinit var bNativo: TextView
    private lateinit var bOmitir: TextView
    private var vistaCompleta: View? = null
    private var callbackCompleta: WebChromeClient.CustomViewCallback? = null

    private fun dp(v: Int) = Ui.dp(this, v)

    @Suppress("DEPRECATION")
    private fun pantallaInmersiva() {
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_FULLSCREEN or
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        )
    }

    // Al volver de un diálogo, del multitarea o de una notificación, se vuelven a esconder las barras
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) pantallaInmersiva()
    }

    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // Pantalla completa de verdad: el video también ocupa la zona de la muesca / cámara (sin bordes negros)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val lp = window.attributes
            lp.layoutInDisplayCutoutMode =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            window.attributes = lp
        }
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        pantallaInmersiva()

        prefs = getSharedPreferences("mistream", MODE_PRIVATE)
        AdBlock.cargarAprendidos(prefs)

        itemTitulo = intent.getStringExtra("item") ?: ""
        indiceEp = intent.getIntExtra("indice", 0)
        episodios = ModuloParser.episodiosDeJson(
            if (intent.getBooleanExtra("episodios_mem", false)) EpisodiosHolder.json
            else intent.getStringExtra("episodios") ?: "[]"
        )
        if (episodios.isEmpty() || indiceEp !in episodios.indices) {
            Toast.makeText(this, "Sin episodios", Toast.LENGTH_LONG).show()
            finish()
            return
        }

        idxEscala = prefs.getInt("escala_idx", 0).coerceIn(0, modosEscala.size - 1)

        raiz = FrameLayout(this)
        raiz.setBackgroundColor(Color.BLACK)
        // TextureView (res/layout/vista_exo_textura.xml): permite filtros de color/contraste/brillo
        vistaExo = layoutInflater.inflate(R.layout.vista_exo_textura, raiz, false) as PlayerView
        vistaExo.resizeMode = modosEscala[idxEscala]
        vistaExo.controllerHideOnTouch = true
        raiz.addView(vistaExo)

        // Volver: círculo oscuro arriba a la izquierda
        bAtras = TextView(this)
        bAtras.text = "←"
        bAtras.setTextColor(Color.parseColor("#C7D2FE"))
        bAtras.textSize = 22f
        bAtras.gravity = Gravity.CENTER
        val circ = GradientDrawable()
        circ.shape = GradientDrawable.OVAL
        circ.setColor(Color.parseColor("#B3181B2A"))
        bAtras.background = circ
        bAtras.setOnClickListener { finish() }
        val lpAtras = FrameLayout.LayoutParams(dp(46), dp(46))
        lpAtras.gravity = Gravity.TOP or Gravity.START
        lpAtras.setMargins(dp(16), dp(12), 0, 0)
        raiz.addView(bAtras, lpAtras)

        // Picture-in-Picture: círculo junto al de volver (solo si el teléfono lo soporta)
        bPip = TextView(this)
        bPip.text = "PiP"
        bPip.setTextColor(Color.parseColor("#C7D2FE"))
        bPip.textSize = 13f
        bPip.setTypeface(null, Typeface.BOLD)
        bPip.gravity = Gravity.CENTER
        val circPip = GradientDrawable()
        circPip.shape = GradientDrawable.OVAL
        circPip.setColor(Color.parseColor("#B3181B2A"))
        bPip.background = circPip
        bPip.setOnClickListener {
            if (!entrarPip()) {
                Toast.makeText(
                    this,
                    "No se pudo abrir Picture-in-Picture. Revisa que esté permitido para la app en Ajustes.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
        val lpPip = FrameLayout.LayoutParams(dp(46), dp(46))
        lpPip.gravity = Gravity.TOP or Gravity.START
        lpPip.setMargins(dp(16 + 46 + 10), dp(12), 0, 0)
        raiz.addView(bPip, lpPip)

        // Botones oscuros arriba a la derecha
        barra = LinearLayout(this)
        barra.orientation = LinearLayout.HORIZONTAL
        bAnterior = pill("‹ Anterior") {
            guardarPosicion()
            cargarEpisodio(indiceEp - 1)
        }
        bSiguiente = pill("Siguiente ›") {
            guardarPosicion()
            cargarEpisodio(indiceEp + 1)
        }
        bEscala = pill("Escala") { cambiarEscala() }
        val bEpisodios = pill("Episodios") { mostrarEpisodios() }
        bServidores = pill("Servidor") {
            if (listaServidores.isNotEmpty()) mostrarSelector()
        }
        bNativo = pill("▶ Nativo") { reproducirDetectado() }
        bNativo.visibility = View.GONE
        for (b in listOf(bAnterior, bSiguiente, bEscala, bEpisodios, bServidores, bNativo)) {
            val lpb = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lpb.leftMargin = dp(8)
            barra.addView(b, lpb)
        }
        val lpBarra = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        )
        lpBarra.gravity = Gravity.TOP or Gravity.END
        lpBarra.setMargins(0, dp(12), dp(16), 0)
        raiz.addView(barra, lpBarra)

        // Omitir opening: debajo de los botones de arriba (adelanta 87 segundos)
        bOmitir = pill("Omitir opening") { omitirOpening() }
        val lpOmitir = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        )
        lpOmitir.gravity = Gravity.TOP or Gravity.END
        lpOmitir.setMargins(0, dp(62), dp(16), 0)
        raiz.addView(bOmitir, lpOmitir)

        // Retroceder / adelantar 10 segundos (a los lados del centro de la pantalla)
        bRetro = botonSalto("↺ 10") { saltar(-10000) }
        val lpRetro = FrameLayout.LayoutParams(dp(76), dp(76))
        lpRetro.gravity = Gravity.CENTER_VERTICAL or Gravity.START
        lpRetro.setMargins(dp(150), 0, 0, 0)
        raiz.addView(bRetro, lpRetro)
        bAdelante = botonSalto("10 ↻") { saltar(10000) }
        val lpAdelante = FrameLayout.LayoutParams(dp(76), dp(76))
        lpAdelante.gravity = Gravity.CENTER_VERTICAL or Gravity.END
        lpAdelante.setMargins(0, 0, dp(150), 0)
        raiz.addView(bAdelante, lpAdelante)
        setContentView(raiz)
        cargarFiltros()
        crearIndicador()
        crearPanelSiguiente()
        crearPanelAjustes()
        configurarGestos()
        enlazarTuerca()
        aplicarFiltros()

        // Con video directo, los botones aparecen y desaparecen junto con los controles
        vistaExo.setControllerVisibilityListener(
            PlayerView.ControllerVisibilityListener { visibilidad ->
                controlesVisibles = visibilidad == View.VISIBLE
                if (controlesVisibles) enlazarTuerca()
                actualizarBarra()
            }
        )
        actualizarBarra()

        // Empieza a reproducir con muy poco búfer (arranca antes) y salta de 10 en 10 segundos
        val carga = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15000, 60000, 1000, 2000)
            .build()
        val exo = ExoPlayer.Builder(this)
            .setLoadControl(carga)
            // Arranca suponiendo una conexión modesta (calidad menor) y sube sola a los pocos segundos
            .setBandwidthMeter(
                androidx.media3.exoplayer.upstream.DefaultBandwidthMeter.Builder(this)
                    .setInitialBitrateEstimate(900_000L)
                    .build()
            )
            .setSeekBackIncrementMs(10000)
            .setSeekForwardIncrementMs(10000)
            .build()
        player = exo
        vistaExo.player = exo

        exo.addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                if (reintentarAuto(error)) return
                if (nativoDesdeWeb && urlsWeb.isNotEmpty()) {
                    nativoDesdeWeb = false
                    autoBloqueado = true
                    Toast.makeText(
                        this@PlayerActivity,
                        "El reproductor nativo falló: volviendo al servidor web",
                        Toast.LENGTH_SHORT
                    ).show()
                    mostrarWeb(urlsWeb, desdeFallo = true)
                    return
                }
                val nombre = servidores.getOrNull(indiceServ)?.nombre ?: ""
                Toast.makeText(
                    this@PlayerActivity,
                    "Falló $nombre: ${motivo(error)}",
                    Toast.LENGTH_LONG
                ).show()
                indiceServ++
                if (indiceServ < servidores.size) {
                    reproducir(servidores[indiceServ])
                } else {
                    Toast.makeText(
                        this@PlayerActivity,
                        "Ningún servidor funcionó. Prueba con el botón Servidor.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                actualizarPip()
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                actualizarPip()
            }

            override fun onPlaybackStateChanged(estado: Int) {
                actualizarPip()
                if (estado == Player.STATE_READY && nativoDesdeWeb) revisarAnuncio()
                if (estado == Player.STATE_ENDED) {
                    Progreso.marcarVisto(prefs, itemTitulo, episodios[indiceEp].titulo)
                    if (haySiguiente()) cargarEpisodio(indiceEp + 1)
                }
            }
        })

        cargarEpisodio(indiceEp)
        panelSiguiente.postDelayed(vigilanteSiguiente, 500)
    }

    // Botón oscuro redondeado con texto claro
    private fun pill(texto: String, accion: () -> Unit): TextView {
        val t = TextView(this)
        t.text = texto
        t.setTextColor(Color.parseColor("#C7D2FE"))
        t.textSize = 14f
        t.setTypeface(null, Typeface.BOLD)
        t.gravity = Gravity.CENTER
        t.maxLines = 1
        t.setPadding(dp(18), dp(11), dp(18), dp(11))
        t.background = Ui.fondo(this, Color.parseColor("#B3181B2A"), 30)
        t.setOnClickListener { accion() }
        return t
    }

    // Círculo oscuro con texto para los botones de ±10 segundos
    private fun botonSalto(texto: String, accion: () -> Unit): TextView {
        val t = TextView(this)
        t.text = texto
        t.setTextColor(Color.parseColor("#C7D2FE"))
        t.textSize = 16f
        t.setTypeface(null, Typeface.BOLD)
        t.gravity = Gravity.CENTER
        val c = GradientDrawable()
        c.shape = GradientDrawable.OVAL
        c.setColor(Color.parseColor("#B3181B2A"))
        t.background = c
        t.visibility = View.GONE
        t.setOnClickListener { accion() }
        return t
    }

    private fun saltar(ms: Long) {
        if (modoWeb) {
            // Servidores web: se manda la flecha izquierda/derecha al reproductor de la página.
            // Depende de cada reproductor; en la mayoría de los casos mueve 10 segundos.
            val tecla = if (ms < 0) KeyEvent.KEYCODE_DPAD_LEFT else KeyEvent.KEYCODE_DPAD_RIGHT
            web?.let {
                it.requestFocus()
                it.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, tecla))
                it.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, tecla))
            }
            mostrarBarraWeb()
            return
        }
        val exo = player ?: return
        val dur = exo.duration
        var destino = exo.currentPosition + ms
        if (destino < 0) destino = 0
        if (dur > 0 && destino > dur - 1000) destino = dur - 1000
        exo.seekTo(destino)
        vistaExo.showController()
    }

    // Adelanta 87 segundos (lo que suele durar un opening)
    private fun omitirOpening() {
        val salto = 87000L
        if (modoWeb) {
            val w = web ?: return
            // Primero se intenta mover el <video> de la página; si el reproductor está dentro de un
            // iframe no se puede, y entonces se manda la flecha derecha 9 veces (≈ 87-90 s a 10 s por toque)
            w.evaluateJavascript(
                "(function(){var v=document.querySelector('video');" +
                    "if(v&&isFinite(v.duration)){v.currentTime=Math.min(v.currentTime+87,v.duration-1);return 1}return 0})()"
            ) { r ->
                if (r != "1") {
                    w.requestFocus()
                    repeat(9) {
                        w.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT))
                        w.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_RIGHT))
                    }
                }
            }
            mostrarBarraWeb()
            return
        }
        val exo = player ?: return
        val dur = exo.duration
        var destino = exo.currentPosition + salto
        if (dur > 0 && destino > dur - 1000) destino = dur - 1000
        exo.seekTo(destino)
        vistaExo.showController()
    }

    private fun haySiguiente() = indiceEp < episodios.size - 1

    private fun clave() = Progreso.clavePos(itemTitulo, episodios[indiceEp].titulo)

    private fun actualizarBarra() {
        if (!::barra.isInitialized) return
        // En la ventana flotante (PiP) no se dibuja ningún botón
        val mostrar = !isInPictureInPictureMode && (if (modoWeb) barraWebVisible else controlesVisibles)
        val v = if (mostrar) View.VISIBLE else View.GONE
        barra.visibility = v
        bOmitir.visibility = v
        bAtras.visibility = v
        bPip.visibility = if (mostrar && soportaPip()) View.VISIBLE else View.GONE
        // Los ±10 s solo en el reproductor web: el nativo (ExoPlayer) ya trae los suyos
        val vSalto = if (mostrar && modoWeb && listaServidores.isNotEmpty()) View.VISIBLE else View.GONE
        bRetro.visibility = vSalto
        bAdelante.visibility = vSalto
        bAnterior.visibility = if (indiceEp > 0) View.VISIBLE else View.GONE
        bSiguiente.visibility = if (haySiguiente()) View.VISIBLE else View.GONE
        bServidores.visibility = if (listaServidores.size > 1) View.VISIBLE else View.GONE
        bNativo.visibility = if (modoWeb && directoDetectado != null) View.VISIBLE else View.GONE
        bEscala.text = "Escala: " + nombresEscala[idxEscala]
    }

    // Primer toque: salen los botones. Segundo toque: se esconden.
    private fun alternarBarraWeb() {
        if (barraWebVisible) {
            barra.removeCallbacks(ocultadorBarra)
            barraWebVisible = false
            actualizarBarra()
        } else {
            mostrarBarraWeb()
        }
    }

    // En servidores web los botones salen al tocar la pantalla y se ocultan solos
    private fun mostrarBarraWeb() {
        barraWebVisible = true
        actualizarBarra()
        barra.removeCallbacks(ocultadorBarra)
        barra.postDelayed(ocultadorBarra, 4000)
    }


    // ---------- Gestos laterales: brillo (izquierda) y volumen (derecha) ----------

    private lateinit var indicador: TextView
    private val ocultadorIndicador = Runnable { indicador.visibility = View.GONE }
    private var gestoModo = 0 // 0 = ninguno, 1 = brillo, 2 = volumen
    private var gestoBloqueado = false
    private var gestoX0 = 0f
    private var gestoY0 = 0f
    private var gestoValor0 = 0f
    private var panelCierra = false

    private fun crearIndicador() {
        indicador = TextView(this)
        indicador.setTextColor(Color.WHITE)
        indicador.textSize = 16f
        indicador.setTypeface(null, Typeface.BOLD)
        indicador.gravity = Gravity.CENTER
        indicador.setPadding(dp(16), dp(10), dp(16), dp(10))
        indicador.background = Ui.fondo(this, Color.parseColor("#CC181B2A"), 24)
        indicador.visibility = View.GONE
        raiz.addView(
            indicador,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            ).apply { gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP; topMargin = dp(24) }
        )
    }

    private fun mostrarIndicador(texto: String) {
        indicador.text = texto
        indicador.visibility = View.VISIBLE
        indicador.removeCallbacks(ocultadorIndicador)
        indicador.postDelayed(ocultadorIndicador, 900)
    }

    private fun brilloActual(): Float {
        val b = window.attributes.screenBrightness
        if (b >= 0f) return b
        return try {
            Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f
        } catch (e: Exception) {
            0.5f
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun configurarGestos() {
        val slop = ViewConfiguration.get(this).scaledTouchSlop
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        vistaExo.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    gestoModo = 0
                    gestoBloqueado = false
                    gestoX0 = ev.x
                    gestoY0 = ev.y
                    panelCierra = panelAjustes.visibility == View.VISIBLE
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    if (panelCierra) return@setOnTouchListener true
                    if (gestoModo == 0 && !gestoBloqueado) {
                        val dx = ev.x - gestoX0
                        val dy = ev.y - gestoY0
                        if (abs(dy) > slop && abs(dy) > abs(dx) * 1.5f) {
                            val zona = gestoX0 / v.width.coerceAtLeast(1)
                            when {
                                zona < 0.35f -> { gestoModo = 1; gestoValor0 = brilloActual() }
                                zona > 0.65f -> {
                                    gestoModo = 2
                                    val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                                    gestoValor0 = audio.getStreamVolume(AudioManager.STREAM_MUSIC) / max.toFloat()
                                }
                                else -> gestoBloqueado = true
                            }
                        } else if (abs(dx) > slop) {
                            gestoBloqueado = true
                        }
                    }
                    if (gestoModo == 0) return@setOnTouchListener false
                    // Recorrer ~75 % del alto de la pantalla = de 0 a 100 %
                    val delta = -(ev.y - gestoY0) / (v.height.coerceAtLeast(1) * 0.75f)
                    val nuevo = (gestoValor0 + delta).coerceIn(0f, 1f)
                    if (gestoModo == 1) {
                        val lp = window.attributes
                        lp.screenBrightness = nuevo.coerceAtLeast(0.02f)
                        window.attributes = lp
                        mostrarIndicador("Brillo  " + (nuevo * 100).roundToInt() + "%")
                    } else {
                        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (nuevo * max).roundToInt(), 0)
                        mostrarIndicador("Volumen  " + (nuevo * 100).roundToInt() + "%")
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val consumir = gestoModo != 0 || panelCierra
                    if (panelCierra && gestoModo == 0 && ev.actionMasked == MotionEvent.ACTION_UP) ocultarPanel()
                    gestoModo = 0
                    panelCierra = false
                    consumir
                }
                else -> false
            }
        }
    }

    // ---------- Mejorar imagen: color / contraste / brillo del video (tuerca del reproductor nativo) ----------

    private lateinit var panelAjustes: LinearLayout
    private var fSat = 1f
    private var fCon = 1f
    private var fBri = 1f
    private val barrasFiltro = ArrayList<Triple<SeekBar, TextView, () -> Unit>>()

    private fun cargarFiltros() {
        // Lectura tolerante: versiones anteriores guardaron estos valores como Int y getFloat() fallaba
        fun leer(clave: String): Float = (prefs.all[clave] as? Number)?.toFloat() ?: 1f
        fSat = leer("f_color")
        fCon = leer("f_contraste")
        fBri = leer("f_brillo")
    }

    private fun guardarFiltros() {
        prefs.edit().putFloat("f_color", fSat).putFloat("f_contraste", fCon).putFloat("f_brillo", fBri).apply()
    }

    // Color = saturación; contraste = escala alrededor del gris medio; brillo = desplazamiento
    private fun aplicarFiltros() {
        val v = vistaExo.videoSurfaceView ?: return
        if (abs(fSat - 1f) < 0.005f && abs(fCon - 1f) < 0.005f && abs(fBri - 1f) < 0.005f) {
            v.setLayerType(View.LAYER_TYPE_NONE, null)
            return
        }
        val cm = ColorMatrix()
        cm.setSaturation(fSat)
        val t = (-0.5f * fCon + 0.5f) * 255f + (fBri - 1f) * 110f
        cm.postConcat(
            ColorMatrix(
                floatArrayOf(
                    fCon, 0f, 0f, 0f, t,
                    0f, fCon, 0f, 0f, t,
                    0f, 0f, fCon, 0f, t,
                    0f, 0f, 0f, 1f, 0f
                )
            )
        )
        val paint = Paint()
        paint.colorFilter = ColorMatrixColorFilter(cm)
        v.setLayerType(View.LAYER_TYPE_HARDWARE, paint)
    }

    private fun crearPanelAjustes() {
        val naranja = ColorStateList.valueOf(Color.parseColor("#F57C24"))
        panelAjustes = LinearLayout(this)
        panelAjustes.orientation = LinearLayout.VERTICAL
        panelAjustes.background = Ui.fondo(this, Color.parseColor("#F2202020"), 8)
        panelAjustes.setPadding(dp(16), dp(10), dp(16), dp(12))
        panelAjustes.isClickable = true // que los toques no pasen al video
        panelAjustes.visibility = View.GONE

        fun fila(nombre: String, min: Float, max: Float, valor: () -> Float, poner: (Float) -> Unit) {
            val cab = LinearLayout(this)
            cab.orientation = LinearLayout.HORIZONTAL
            val n = TextView(this)
            n.text = nombre
            n.setTextColor(Color.WHITE)
            n.textSize = 15f
            n.setTypeface(null, Typeface.BOLD)
            val vl = TextView(this)
            vl.setTextColor(Color.parseColor("#B0B0B0"))
            vl.textSize = 13f
            cab.addView(n, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            cab.addView(vl)
            panelAjustes.addView(cab)

            val sb = SeekBar(this)
            sb.max = 200
            sb.progressTintList = naranja
            sb.thumbTintList = naranja
            sb.setPadding(dp(8), dp(4), dp(8), dp(4))
            fun refrescar() {
                sb.progress = (((valor() - min) / (max - min)) * 200f).roundToInt().coerceIn(0, 200)
                vl.text = "(" + String.format(java.util.Locale.US, "%.2f", valor()) + ")"
            }
            sb.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(b: SeekBar, p: Int, deUsuario: Boolean) {
                    if (!deUsuario) return
                    poner(min + (max - min) * p / 200f)
                    vl.text = "(" + String.format(java.util.Locale.US, "%.2f", valor()) + ")"
                    aplicarFiltros()
                }
                override fun onStartTrackingTouch(b: SeekBar) {}
                override fun onStopTrackingTouch(b: SeekBar) { guardarFiltros() }
            })
            refrescar()
            barrasFiltro.add(Triple(sb, vl, ::refrescar))
            panelAjustes.addView(
                sb,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(2) }
            )
        }
        fila("Color", 0f, 2f, { fSat }, { fSat = it })
        fila("Brillo", 0.5f, 1.5f, { fBri }, { fBri = it })
        fila("Contraste", 0.5f, 1.5f, { fCon }, { fCon = it })

        fun boton(texto: String, accion: () -> Unit): TextView {
            val t = TextView(this)
            t.text = texto
            t.setTextColor(Color.WHITE)
            t.textSize = 13f
            t.setTypeface(null, Typeface.BOLD)
            t.gravity = Gravity.CENTER
            t.maxLines = 1
            t.setPadding(dp(6), dp(8), dp(6), dp(8))
            t.background = Ui.fondo(this, Color.parseColor("#4D4D4D"), 6)
            t.setOnClickListener { accion() }
            return t
        }
        val reiniciar = boton("Reiniciar filtros") {
            fSat = 1f; fCon = 1f; fBri = 1f
            barrasFiltro.forEach { it.third() }
            guardarFiltros()
            aplicarFiltros()
        }
        panelAjustes.addView(
            reiniciar,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(6) }
        )

        // Lo que antes abría la tuerca: velocidad, audio y subtítulos
        val extra = LinearLayout(this)
        extra.orientation = LinearLayout.HORIZONTAL
        val opciones = listOf<Pair<String, () -> Unit>>(
            "Velocidad" to { ocultarPanel(); elegirVelocidad() },
            "Audio" to { ocultarPanel(); elegirPista(C.TRACK_TYPE_AUDIO, "Audio") },
            "Subtítulos" to { ocultarPanel(); elegirPista(C.TRACK_TYPE_TEXT, "Subtítulos") }
        )
        for ((i, o) in opciones.withIndex()) {
            extra.addView(
                boton(o.first, o.second),
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { if (i > 0) leftMargin = dp(6) }
            )
        }
        panelAjustes.addView(
            extra,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(6) }
        )

        raiz.addView(
            panelAjustes,
            FrameLayout.LayoutParams(dp(300), FrameLayout.LayoutParams.WRAP_CONTENT).apply {
                gravity = Gravity.END or Gravity.CENTER_VERTICAL
                rightMargin = dp(24)
            }
        )
    }

    // La tuerca del reproductor ahora abre este panel (el menú original se reemplaza)
    private fun enlazarTuerca() {
        try {
            val id = resources.getIdentifier("exo_settings", "id", packageName)
            if (id != 0) vistaExo.findViewById<View>(id)?.setOnClickListener { alternarPanel() }
        } catch (e: Exception) {
        }
    }

    private fun alternarPanel() {
        if (panelAjustes.visibility == View.VISIBLE) {
            ocultarPanel()
        } else {
            panelAjustes.visibility = View.VISIBLE
            vistaExo.hideController() // se esconden los controles para ver bien la imagen
        }
    }

    private fun ocultarPanel() {
        if (::panelAjustes.isInitialized) panelAjustes.visibility = View.GONE
    }

    private fun elegirVelocidad() {
        val exo = player ?: return
        val vals = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
        val nombres = arrayOf("0.5x", "0.75x", "Normal (1x)", "1.25x", "1.5x", "2x")
        val actual = vals.indexOfFirst { abs(it - exo.playbackParameters.speed) < 0.01f }
        AlertDialog.Builder(this)
            .setTitle("Velocidad")
            .setSingleChoiceItems(nombres, actual) { d, which ->
                exo.setPlaybackSpeed(vals[which])
                d.dismiss()
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    // Audio / subtítulos del video actual (sin usar el diálogo de media3, que pide un tema AppCompat)
    private fun elegirPista(tipo: Int, titulo: String) {
        val exo = player ?: return
        val pistas = ArrayList<Pair<androidx.media3.common.Tracks.Group, Int>>()
        val nombres = ArrayList<String>()
        var seleccion = -1
        if (tipo == C.TRACK_TYPE_TEXT) { nombres.add("Desactivados"); seleccion = 0 }
        for (g in exo.currentTracks.groups) {
            if (g.type != tipo) continue
            for (i in 0 until g.length) {
                if (!g.isTrackSupported(i)) continue
                val f = g.getTrackFormat(i)
                val lang = f.language?.let { java.util.Locale(it).displayLanguage } ?: ""
                nombres.add(f.label ?: lang.ifEmpty { "Pista " + (pistas.size + 1) })
                if (g.isTrackSelected(i)) seleccion = nombres.size - 1
                pistas.add(g to i)
            }
        }
        if (pistas.isEmpty()) {
            Toast.makeText(this, "Este video no tiene opciones de " + titulo.lowercase(), Toast.LENGTH_SHORT).show()
            return
        }
        val desfase = if (tipo == C.TRACK_TYPE_TEXT) 1 else 0
        AlertDialog.Builder(this)
            .setTitle(titulo)
            .setSingleChoiceItems(nombres.toTypedArray(), seleccion) { d, which ->
                val b = exo.trackSelectionParameters.buildUpon()
                if (tipo == C.TRACK_TYPE_TEXT && which == 0) {
                    b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                } else {
                    val (g, i) = pistas[which - desfase]
                    b.setTrackTypeDisabled(tipo, false)
                    b.setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i))
                }
                exo.trackSelectionParameters = b.build()
                d.dismiss()
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    // ---------- Escala: Ajustar / Rellenar / Alargar ----------

    // Servidores web: se le pide al <video> de la página que se ajuste (object-fit). Solo cambia el video:
    // la línea de tiempo y los botones del reproductor de la página no se agrandan ni se salen de cuadro.
    private fun modoCss(idx: Int): String = when (idx) {
        1 -> "cover"   // Rellenar
        2 -> "fill"    // Alargar
        else -> "contain" // Ajustar
    }

    // Script que se mete en la página del reproductor (y en sus iframes) antes de que cargue
    private val scriptEscala = """
(function(){
  if (window.__kuroEscala) return; window.__kuroEscala = true;
  var modo = 'contain', st = null;
  // Propiedades que se fuerzan en el <video>. Algunos reproductores (p. ej. Dmpro) le dan al <video>
  // el tamaño exacto del video con estilos en línea: ahí object-fit no basta, hay que estirar la caja.
  var PROPS = ['object-fit','width','height','max-width','max-height','min-width','min-height','top','left'];
  function css(){ return 'video{object-fit:' + modo + ' !important;}'; }
  function ponerEstilo(raiz, viejo){
    try {
      if (!viejo || !viejo.isConnected) {
        viejo = document.createElement('style');
        (raiz.head || raiz.documentElement || raiz).appendChild(viejo);
      }
      viejo.textContent = css();
    } catch(e) {}
    return viejo;
  }
  // Busca <video> también dentro de Shadow DOM abiertos (la regla del <head> no llega ahí)
  function videos(raiz, out){
    try {
      var vs = raiz.querySelectorAll('video');
      for (var i = 0; i < vs.length; i++) out.push(vs[i]);
      var todos = raiz.querySelectorAll('*');
      for (var j = 0; j < todos.length; j++) {
        var sr = todos[j].shadowRoot;
        if (sr) { sr.__kuroSt = ponerEstilo(sr, sr.__kuroSt); videos(sr, out); }
      }
    } catch(e) {}
    return out;
  }
  function ajustarVideo(v){
    var s = v.style;
    if (!v.__kuroOrig) {
      v.__kuroOrig = {};
      for (var i = 0; i < PROPS.length; i++) {
        v.__kuroOrig[PROPS[i]] = [s.getPropertyValue(PROPS[i]), s.getPropertyPriority(PROPS[i])];
      }
    }
    if (modo === 'contain') {
      // Ajustar: se deja el video como lo tenía el reproductor
      for (var k = 0; k < PROPS.length; k++) {
        var o = v.__kuroOrig[PROPS[k]];
        if (o[0]) s.setProperty(PROPS[k], o[0], o[1]); else s.removeProperty(PROPS[k]);
      }
      s.setProperty('object-fit', 'contain', 'important');
      return;
    }
    s.setProperty('object-fit', modo, 'important');
    s.setProperty('width', '100%', 'important');
    s.setProperty('height', '100%', 'important');
    s.setProperty('max-width', 'none', 'important');
    s.setProperty('max-height', 'none', 'important');
    s.setProperty('min-width', '0', 'important');
    s.setProperty('min-height', '0', 'important');
    var pos = '';
    try { pos = getComputedStyle(v).position; } catch(e) {}
    if (pos === 'absolute' || pos === 'fixed') {
      s.setProperty('top', '0', 'important');
      s.setProperty('left', '0', 'important');
    }
  }
  function aplicar(){
    st = ponerEstilo(document, st);
    var vs = videos(document, []);
    for (var i = 0; i < vs.length; i++) { try { ajustarVideo(vs[i]); } catch(e) {} }
  }
  function reenviar(){
    for (var i = 0; i < window.frames.length; i++) {
      try { window.frames[i].postMessage({kuroEscala: modo}, '*'); } catch(e) {}
    }
  }
  window.addEventListener('message', function(e){
    var d = e.data;
    if (d && typeof d === 'object' && d.kuroEscala) { modo = d.kuroEscala; aplicar(); reenviar(); }
  });
  aplicar();
  document.addEventListener('DOMContentLoaded', aplicar);
  setInterval(function(){ aplicar(); reenviar(); }, 1000);
})();
"""

    private fun cambiarEscala() {
        idxEscala = (idxEscala + 1) % modosEscala.size
        prefs.edit().putInt("escala_idx", idxEscala).apply()
        aplicarEscala()
        actualizarBarra()
        if (modoWeb) {
            if (!escalaWebSoportada && idxEscala != 0) {
                Toast.makeText(
                    this,
                    "La escala en servidores web necesita un WebView más nuevo (actualiza Android System WebView)",
                    Toast.LENGTH_LONG
                ).show()
            }
            mostrarBarraWeb()
        }
    }

    private fun aplicarEscala() {
        vistaExo.resizeMode = modosEscala[idxEscala]
        web?.evaluateJavascript(
            "window.postMessage({kuroEscala:'" + modoCss(idxEscala) + "'},'*');",
            null
        )
    }

    private fun mostrarEpisodios() {
        val titulos = episodios.map { it.titulo }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Episodios")
            .setSingleChoiceItems(titulos, indiceEp) { d, which ->
                d.dismiss()
                if (which != indiceEp) {
                    guardarPosicion()
                    cargarEpisodio(which)
                }
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    private fun detenerTodo() {
        player?.stop()
        player?.clearMediaItems()
        ocultarWeb()
    }

    private fun cargarEpisodio(i: Int) {
        if (i !in episodios.indices) return
        ocultarSiguiente()
        siguienteCancelado = false
        nativoDesdeWeb = false
        autoBloqueado = false
        anunciosOmitidos = 0
        descartadosAnuncio.clear()
        // En servidores web no se puede medir el avance: al pasar al siguiente se da por visto el anterior
        if (modoWeb && i == indiceEp + 1) {
            Progreso.marcarVisto(prefs, itemTitulo, episodios[indiceEp].titulo)
        }
        indiceEp = i
        detenerTodo()
        servidores = episodios[i].servidores
        indiceServ = 0
        listaServidores = emptyList()
        reproduciendo = false
        posInicial = Progreso.posicion(prefs, itemTitulo, episodios[i].titulo)
        Progreso.guardarUltimo(prefs, itemTitulo, episodios[i].titulo)
        if (servidores.isEmpty()) {
            Toast.makeText(this, "Sin servidores", Toast.LENGTH_LONG).show()
            actualizarBarra()
            return
        }
        if (servidores.size == 1 && servidores[0].tipo == "hub") {
            actualizarBarra()
            resolverHub(servidores[0], i)
            return
        }
        // Módulos con varios servidores: se descartan los de navegador, los caídos y los de relleno,
        // y primero va el que elegiste
        val sinNavegador = servidores.filter { it.tipo != "external" }
        if (sinNavegador.isEmpty()) {
            Toast.makeText(this, "Sin servidores", Toast.LENGTH_LONG).show()
            actualizarBarra()
            return
        }
        val yaListos = listos?.takeIf { it.first == i }?.second
        listos = null
        precargado = -1
        Thread {
            val buenos = yaListos ?: try {
                if (sinNavegador.size > 1) Servidores.filtrarFuncionales(sinNavegador) else sinNavegador
            } catch (e: Exception) {
                sinNavegador
            }
            runOnUiThread {
                if (isFinishing || indiceEp != i) return@runOnUiThread
                if (buenos.isEmpty()) {
                    Toast.makeText(this, "Sin servidores funcionando", Toast.LENGTH_LONG).show()
                    actualizarBarra()
                    return@runOnUiThread
                }
                val pref = prefs.getString("srv_pref", null)
                val ini = Servidores.indiceParecido(buenos, pref)
                listaServidores = if (ini > 0) listOf(buenos[ini]) + buenos.filterIndexed { k, _ -> k != ini } else buenos
                reproduciendo = true
                actualizarBarra()
                usarServidor(0)
            }
        }.start()
    }

    // En los últimos minutos deja listos los servidores y el comienzo del siguiente episodio
    private var precargado = -1                                  // episodio ya pedido
    private var listos: Pair<Int, List<ServerLink>>? = null     // servidores ya comprobados

    private fun prefetchSiguiente() {
        val i = indiceEp + 1
        val sig = episodios.getOrNull(i)?.servidores ?: return
        if (precargado == i || sig.isEmpty()) return
        precargado = i
        val pref = prefs.getString("srv_pref", null)
        Thread {
            try {
                val lista = if (sig.size == 1 && sig[0].tipo == "hub") {
                    MotorHub.resolverVideos(sig[0], prefs)
                } else {
                    val directos = sig.filter { it.tipo != "external" }
                    val buenos = if (directos.size > 1) Servidores.filtrarFuncionales(directos) else directos
                    if (buenos.isNotEmpty()) runOnUiThread { listos = Pair(i, buenos) }
                    buenos
                }
                val s = lista.getOrNull(Servidores.indiceParecido(lista, pref).coerceAtLeast(0))
                if (s != null && s.tipo != "embed" && s.tipo != "external") {
                    Precarga.descargar(
                        applicationContext, s,
                        if (s.skipSsl) OkHttpDataSource.Factory(clienteSinSsl)
                            .setDefaultRequestProperties(s.headers) else null
                    )
                }
            } catch (e: Exception) {
                // se cargará al llegar a ese episodio
            }
        }.start()
    }

    // Episodios de módulos AnimeHub: los servidores reales se piden al reproducir
    private fun resolverHub(marcador: ServerLink, i: Int) {
        Thread {
            try {
                val lista = MotorHub.resolverVideos(marcador, prefs)
                runOnUiThread {
                    if (isFinishing || indiceEp != i) return@runOnUiThread
                    listaServidores = lista
                    actualizarBarra()
                    if (lista.isEmpty()) {
                        Toast.makeText(this, "Sin servidores", Toast.LENGTH_LONG).show()
                        return@runOnUiThread
                    }
                    // Si ya elegiste un servidor antes y este episodio lo tiene, se usa solo
                    val pref = prefs.getString("srv_pref", null)
                    var idx = Servidores.indiceParecido(lista, pref)
                    if (idx < 0 && pref != null) {
                        // Ese servidor no está en este episodio: se busca otro del mismo idioma
                        val idioma = pref.substringAfterLast("|", "")
                        if (idioma.isNotEmpty()) {
                            idx = lista.indexOfFirst {
                                Servidores.normalizarIdioma(it.idioma, it.nombre) == idioma &&
                                    it.tipo != "embed" && it.tipo != "external"
                            }
                            if (idx < 0) {
                                idx = lista.indexOfFirst {
                                    Servidores.normalizarIdioma(it.idioma, it.nombre) == idioma
                                }
                            }
                        }
                    }
                    when {
                        idx >= 0 -> usarServidor(idx)
                        // Sin servidor elegido: Mp4upload primero; si no hay, el primero que no sea web (carga más rápido)
                        Servidores.esMp4upload(lista[0]) -> usarServidor(0)
                        lista[0].tipo != "embed" && lista[0].tipo != "external" -> usarServidor(0)
                        else -> mostrarSelector()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(
                        this,
                        "No se pudieron cargar los videos: " + (e.message ?: "error"),
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }.start()
    }

    private fun mostrarSelector() {
        Servidores.mostrarSelector(
            this, "Elegir servidor", listaServidores, prefs.getString("srv_pref", null),
            { which ->
                prefs.edit().putString("srv_pref", Servidores.claveVisible(listaServidores, which)).apply()
                usarServidor(which)
            },
            { if (!reproduciendo) finish() }
        )
    }

    private fun usarServidor(idx: Int) {
        if (idx !in listaServidores.indices) return
        val elegido = listaServidores[idx]
        // El servidor que usas queda guardado: al pasar al siguiente episodio se mantiene
        prefs.edit().putString("srv_pref", Servidores.claveVisible(listaServidores, idx)).apply()
        when (elegido.tipo) {
            "embed" -> {
                val webs = listaServidores.filter { it.tipo == "embed" }
                mostrarWeb(webs.filter { it === elegido } + webs.filter { it !== elegido })
            }
            else -> {
                val propios = listaServidores.filter { it.tipo != "embed" }
                servidores = propios.filter { it === elegido } + propios.filter { it !== elegido }
                indiceServ = 0
                reproduciendo = true
                reproducir(servidores[0])
            }
        }
    }

    // ---------- Servidores web (embed) dentro de esta pantalla ----------

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    private fun asegurarWeb(): WebView {
        web?.let { return it }
        val w = WebView(this)
        w.setBackgroundColor(Color.BLACK)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mediaPlaybackRequiresUserGesture = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        s.javaScriptCanOpenWindowsAutomatically = false
        s.setSupportMultipleWindows(false)
        // User-Agent de Chrome normal: muchos reproductores rechazan el "; wv" de los WebView
        s.userAgentString = s.userAgentString
            .replace("; wv", "")
            .replace(Regex("Version/\\d+(\\.\\d+)?\\s"), "")
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)

        // Para ajustar solo el video (sin tocar la línea de tiempo de la página)
        escalaWebSoportada = try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(w, scriptEscala, setOf("*"))
                scriptAds = WebViewCompat.addDocumentStartJavaScript(w, AdBlock.scriptActual(), setOf("*"))
                true
            } else false
        } catch (e: Exception) {
            false
        }

        // Un toque en la pantalla muestra los botones (y el toque sigue llegando al reproductor)
        w.setOnTouchListener { _, ev ->
            if (ev.action == MotionEvent.ACTION_UP) alternarBarraWeb()
            false
        }

        w.webViewClient = object : WebViewClient() {
            // Bloquea que la página nos saque a otros sitios (anuncios / redirecciones), pero deja pasar
            // las redirecciones y los cambios dentro del mismo sitio del reproductor.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val host = request.url.host ?: return true
                if (hostEsAnuncio(host)) return true
                if (host == "localhost" || request.isRedirect) return false
                return !mismoSitio(host, hostWeb)
            }

            // Se llama desde otro hilo: aquí solo se busca el video directo que pide la página
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                // Anuncios de terceros (videos, banners, scripts): se cortan antes de cargar
                if (!request.isForMainFrame && AdBlock.debeBloquear(request)) {
                    return AdBlock.respuestaVacia()
                }
                detectarDirecto(request)
                return null
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (!escalaWebSoportada && url != null && url != "about:blank") {
                    view.evaluateJavascript(AdBlock.scriptActual(), null)
                }
                // Si el servidor muestra "Ad Blocker Detected", se reintenta en modo suave
                if (url != null && url != "about:blank") {
                    view.postDelayed({ revisarBloqueoDetectado() }, 2500)
                    view.postDelayed({ revisarBloqueoDetectado() }, 6000)
                }
                // Busca en el HTML / <video> la URL real (hay reproductores que no la piden hasta dar play)
                if (url != null && url != "about:blank") {
                    view.postDelayed({ escanearPagina() }, 1200)
                    view.postDelayed({ escanearPagina() }, 4500)
                }
                // En modo directo no hay página propia que envíe la escala: se manda aquí
                if (!webEnIframe && url != null && url != "about:blank") {
                    view.evaluateJavascript(
                        "window.postMessage({kuroEscala:'" + modoCss(idxEscala) + "'},'*');",
                        null
                    )
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                if (esPaginaDelServidor(request) && errorResponse.statusCode >= 400) falloWeb()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (esPaginaDelServidor(request)) falloWeb()
            }

            // Si el proceso del WebView muere (poca memoria, reproductor pesado) y no se maneja,
            // Android cierra TODA la app y al reabrirla vuelves a las portadas.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                runOnUiThread {
                    try {
                        vistaCompleta?.let { raiz.removeView(it) }
                        vistaCompleta = null
                        callbackCompleta = null
                        raiz.removeView(view)
                        view.destroy()
                    } catch (e: Exception) {
                    }
                    web = null
                    modoWeb = false
                    barraWebVisible = false
                    vistaExo.visibility = View.VISIBLE
                    actualizarBarra()
                    if (!isFinishing) {
                        Toast.makeText(
                            this@PlayerActivity,
                            "El servidor web se cerró (poca memoria). Elige otro servidor.",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                }
                return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (vistaCompleta != null) {
                    callback.onCustomViewHidden()
                    return
                }
                vistaCompleta = view
                callbackCompleta = callback
                web?.visibility = View.GONE
                raiz.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
            }

            override fun onHideCustomView() {
                salirPantallaCompleta()
            }
        }
        // Va encima del reproductor y debajo de los botones
        raiz.addView(
            w,
            1,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        web = w
        return w
    }

    private fun mostrarWeb(lista: List<ServerLink>, desdeFallo: Boolean = false) {
        if (lista.isEmpty()) return
        if (!desdeFallo) autoBloqueado = false
        ocultarPanel()
        player?.pause()
        guardarPosicion()
        urlsWeb = lista
        indiceWeb = 0
        fallosWeb = 0
        webEnIframe = false
        reproduciendo = true
        modoWeb = true
        actualizarPip()
        vistaExo.visibility = View.GONE
        asegurarWeb().visibility = View.VISIBLE
        cargarWeb()
        mostrarBarraWeb()
    }

    private fun cargarWeb() {
        val srv = urlsWeb[indiceWeb]
        directoDetectado = null
        candidatosProbados.clear()
        hostWeb = Uri.parse(srv.url).host ?: ""
        aplicarModoAds()
        actualizarBarra()

        if (!webEnIframe) {
            // Modo directo: la página del reproductor se abre tal cual, con el Referer que mandó el módulo
            val cab = HashMap<String, String>()
            val ref = srv.headers["Referer"] ?: srv.headers["referer"] ?: ""
            if (ref.isNotEmpty()) cab["Referer"] = ref
            web?.loadUrl(srv.url, cab)
            return
        }

        // Respaldo: dentro de un iframe (sin sandbox, porque algunos reproductores lo detectan y se niegan)
        val seguro = srv.url.replace("&", "&amp;").replace("\"", "&quot;")
        val html = "<!DOCTYPE html><html><head>" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}" +
            "iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}</style>" +
            "</head><body><iframe id=\"f\" " +
            "src=\"" + seguro + "\" " +
            "allow=\"autoplay; fullscreen; encrypted-media; picture-in-picture\" " +
            "allowfullscreen></iframe>" +
            "<script>window.postMessage({kuroEscala:'" + modoCss(idxEscala) + "'},'*');</script>" +
            "</body></html>"
        // El iframe debe verse "dentro" del sitio del módulo: VOE, Filemoon, etc. bloquean la incrustación
        // si la página padre no es un dominio autorizado ("embedding from this domain is not allowed")
        val padre = (srv.headers["Referer"] ?: srv.headers["referer"] ?: "").ifEmpty { "https://localhost/" }
        web?.loadDataWithBaseURL(padre, html, "text/html", "utf-8", null)
    }

    // Elige el modo del bloqueador según el servidor: suave (sin cortar red) o completo
    private fun aplicarModoAds() {
        val w = web ?: return
        val suave = AdBlock.esSensible(hostWeb)
        val cambio = suave != AdBlock.suave
        AdBlock.suave = suave
        if (cambio && escalaWebSoportada) {
            try {
                scriptAds?.remove()
                scriptAds = WebViewCompat.addDocumentStartJavaScript(w, AdBlock.scriptActual(), setOf("*"))
            } catch (e: Exception) {
            }
        }
    }

    // Busca el aviso "Ad Blocker Detected" en la página; si sale, aprende el servidor y recarga en modo suave
    private fun revisarBloqueoDetectado() {
        val w = web ?: return
        if (!modoWeb || webEnIframe) return
        val js = "(function(){try{return /ad\\s*-?\\s*block(er)?\\s+detected|disable\\s+(your\\s+)?ad\\s*-?\\s*block/i" +
            ".test((document.body&&document.body.innerText)||'')}catch(e){return false}})()"
        w.evaluateJavascript(js) { r ->
            if (r != "true" || !modoWeb) return@evaluateJavascript
            if (!AdBlock.suave) {
                AdBlock.aprender(hostWeb, prefs)
                Toast.makeText(this, "Este servidor detecta el bloqueador: reintentando en modo compatible…", Toast.LENGTH_SHORT).show()
                cargarWeb()
            } else if (!avisoBloqueadoMostrado) {
                avisoBloqueadoMostrado = true
                Toast.makeText(this, "Este servidor exige desactivar el bloqueador: prueba otro servidor.", Toast.LENGTH_LONG).show()
            }
        }
    }

    // ¿Esta petición es la página del servidor (y no un recurso suelto)?
    private fun esPaginaDelServidor(request: WebResourceRequest): Boolean =
        if (webEnIframe) request.url.toString() == urlsWeb.getOrNull(indiceWeb)?.url
        else request.isForMainFrame

    private fun mismoSitio(a: String, b: String): Boolean {
        if (b.isEmpty()) return false
        fun base(h: String) = h.lowercase().split('.').takeLast(2).joinToString(".")
        return base(a) == base(b)
    }

    private fun falloWeb() {
        // Primer fallo del servidor: se reintenta dentro de un iframe antes de descartarlo
        if (!webEnIframe) {
            webEnIframe = true
            cargarWeb()
            return
        }
        webEnIframe = false
        fallosWeb++
        if (fallosWeb >= urlsWeb.size) {
            Toast.makeText(
                this,
                "Ningún servidor web abrió. Toca la pantalla y elige Servidor.",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        indiceWeb = (indiceWeb + 1) % urlsWeb.size
        cargarWeb()
    }

    private val excluirMedia = Regex("(thumb|poster|preview|sprite|sample|trailer|promo|banner|logo|favicon|\\bads?\\b|advert)")

    // Se ejecuta en un hilo de red del WebView: solo mira la URL y la manda a validar (sin bloquear la carga)
    private fun detectarDirecto(request: WebResourceRequest) {
        if (!modoWeb || directoDetectado != null) return
        val u = request.url.toString()
        val limpio = u.substringBefore('?').substringBefore('#').lowercase()
        val esHls = limpio.endsWith(".m3u8")
        val esMp4 = limpio.endsWith(".mp4") || limpio.endsWith(".webm")
        if (!esHls && !esMp4) return
        if (excluirMedia.containsMatchIn(limpio)) return
        if (mediaEsAnuncio(u) || descartadosAnuncio.contains(limpio)) return

        val cab = HashMap<String, String>()
        val h = request.requestHeaders
        h["Referer"]?.let { cab["Referer"] = it }
        h["Origin"]?.let { cab["Origin"] = it }
        h["User-Agent"]?.let { cab["User-Agent"] = it }
        if (!cab.containsKey("Referer")) {
            val emb = urlsWeb.getOrNull(indiceWeb)?.url
            val p = if (emb != null) Uri.parse(emb) else null
            if (p?.scheme != null && p.host != null) cab["Referer"] = p.scheme + "://" + p.host + "/"
        }
        proponerDirecto(u, esHls, cab)
    }

    // Valida el candidato (responde, es video, no es un clip corto/anuncio) y, si es bueno, lo acepta
    private fun proponerDirecto(u: String, esHls: Boolean, cab: Map<String, String>) {
        if (!modoWeb || directoDetectado != null) return
        if (candidatosProbados.size >= 12 || !candidatosProbados.add(u.substringBefore('#'))) return
        val nombre = urlsWeb.getOrNull(indiceWeb)?.nombre ?: "Servidor"
        val candidato = ServerLink("$nombre (nativo)", u, if (esHls) "hls" else "mp4", HashMap(cab))
        val indiceAlProbar = indiceWeb
        validador.execute {
            val bueno = try { Servidores.esDirectoValido(candidato) } catch (e: Exception) { false }
            if (!bueno) return@execute
            runOnUiThread {
                if (isFinishing || !modoWeb || directoDetectado != null || indiceWeb != indiceAlProbar) {
                    return@runOnUiThread
                }
                directoDetectado = candidato
                actualizarBarra()
                mostrarBarraWeb()
                if (prefs.getBoolean("auto_nativo", true) && !autoBloqueado) {
                    reproducirDetectado()
                }
            }
        }
    }

    private val jsExtraerMedia = """(function(){try{
        var h=(document.documentElement.outerHTML||'').replace(/\\\//g,'/');
        var o=[],m,re=/https?:\/\/[^"'\s\\<>)]+?\.(?:m3u8|mp4)(?:\?[^"'\s\\<>)]*)?/gi;
        while((m=re.exec(h))&&o.length<8)o.push(m[0]);
        var v=document.querySelectorAll('video,source');
        for(var i=0;i<v.length;i++){var s=v[i].currentSrc||v[i].src;if(s&&/^https?:/.test(s))o.push(s);}
        return JSON.stringify(o);}catch(e){return '[]';}})()"""

    // Revisa el HTML y los <video> de la página: algunos servidores (p. ej. Uqload) dejan la URL real
    // escrita en el reproductor y no la piden hasta que se da play
    private fun escanearPagina() {
        val w = web ?: return
        if (!modoWeb || directoDetectado != null) return
        w.evaluateJavascript(jsExtraerMedia) { crudo ->
            if (!modoWeb || directoDetectado != null) return@evaluateJavascript
            try {
                val texto = JSONTokener(crudo ?: "null").nextValue() as? String ?: return@evaluateJavascript
                val arr = JSONArray(texto)
                val pagina = Uri.parse(w.url ?: urlsWeb.getOrNull(indiceWeb)?.url ?: "")
                for (i in 0 until arr.length()) {
                    val u = arr.optString(i, "")
                    if (u.isBlank()) continue
                    val limpio = u.substringBefore('?').substringBefore('#').lowercase()
                    if (excluirMedia.containsMatchIn(limpio)) continue
                    if (mediaEsAnuncio(u) || descartadosAnuncio.contains(limpio)) continue
                    val cab = HashMap<String, String>()
                    if (pagina.scheme != null && pagina.host != null) {
                        cab["Referer"] = pagina.scheme + "://" + pagina.host + "/"
                    }
                    proponerDirecto(u, limpio.endsWith(".m3u8"), cab)
                }
            } catch (e: Exception) {
            }
        }
    }

    private fun reproducirDetectado() {
        val d = directoDetectado ?: return
        nativoDesdeWeb = true
        servidores = listOf(d)
        indiceServ = 0
        reproduciendo = true
        reproducir(d)
    }

    private fun ocultarWeb() {
        modoWeb = false
        actualizarPip()
        barraWebVisible = false
        web?.let {
            it.loadUrl("about:blank")
            it.visibility = View.GONE
        }
        salirPantallaCompleta()
        vistaExo.visibility = View.VISIBLE
        actualizarBarra()
    }

    private fun salirPantallaCompleta() {
        val v = vistaCompleta ?: return
        raiz.removeView(v)
        vistaCompleta = null
        val cb = callbackCompleta
        callbackCompleta = null
        cb?.onCustomViewHidden()
        if (modoWeb) web?.visibility = View.VISIBLE
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (vistaCompleta != null) {
            salirPantallaCompleta()
        } else if (::panelAjustes.isInitialized && panelAjustes.visibility == View.VISIBLE) {
            ocultarPanel()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    // ---------- ExoPlayer ----------

    private fun guardarPosicion() {
        val exo = player ?: return
        // Sin nada cargado (por ejemplo, justo al cambiar de episodio) no se toca el progreso
        if (modoWeb || exo.mediaItemCount == 0 || indiceEp !in episodios.indices) return
        Progreso.actualizar(
            prefs, itemTitulo, episodios[indiceEp].titulo,
            exo.currentPosition, exo.duration
        )
    }

    private fun motivo(e: PlaybackException): String {
        val c = e.cause
        return when {
            c is HttpDataSource.InvalidResponseCodeException -> when (c.responseCode) {
                403 -> "403 acceso denegado (¿faltan headers?)"
                404 -> "404 no existe"
                else -> "HTTP ${c.responseCode}"
            }
            c is HttpDataSource.HttpDataSourceException -> "sin conexión o servidor caído"
            else -> e.errorCodeName
        }
    }

    // Antes de saltar al siguiente servidor, se reintenta el mismo una vez con skipSSL o forceM3U8
    private fun reintentarAuto(error: PlaybackException): Boolean {
        val s = servidores.getOrNull(indiceServ) ?: return false
        if (modoWeb || s.tipo == "embed" || reintentosAuto >= 2) return false

        val causas = generateSequence(error as Throwable) { it.cause }.take(8).toList()
        val errorSsl = causas.any { it is SSLException || it is CertificateException }
        val errorFormato = error.errorCode in setOf(
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
            PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED,
            PlaybackException.ERROR_CODE_PARSING_MANIFEST_UNSUPPORTED
        )

        val aviso = when {
            errorSsl && !skipSslForzado && !s.skipSsl -> {
                skipSslForzado = true
                "Certificado inválido: reintentando sin verificar SSL"
            }
            errorFormato && !forceM3u8Forzado && !s.forceM3u8 && s.tipo != "hls" && s.tipo != "dash" -> {
                forceM3u8Forzado = true
                "Formato no reconocido: reintentando como HLS"
            }
            else -> return false
        }
        reintentosAuto++
        Toast.makeText(this, aviso, Toast.LENGTH_SHORT).show()
        reproducir(s)
        return true
    }

    private fun reproducir(servidor: ServerLink) {
        val exo = player ?: return
        if (modoWeb) ocultarWeb()

        // Servidor distinto: se borran los reintentos del anterior
        if (servidor.url != autoClave) {
            autoClave = servidor.url
            skipSslForzado = false
            forceM3u8Forzado = false
            reintentosAuto = 0
        }
        val sinSsl = servidor.skipSsl || skipSslForzado
        val comoHls = servidor.forceM3u8 || forceM3u8Forzado

        val fuenteDatos: androidx.media3.datasource.DataSource.Factory =
            if (sinSsl) {
                OkHttpDataSource.Factory(clienteSinSsl)
                    .setDefaultRequestProperties(servidor.headers)
            } else {
                DefaultHttpDataSource.Factory()
                    .setAllowCrossProtocolRedirects(true)
                    .setDefaultRequestProperties(servidor.headers)
            }

        val mime = when {
            comoHls -> MimeTypes.APPLICATION_M3U8
            servidor.tipo == "hls" -> MimeTypes.APPLICATION_M3U8
            servidor.tipo == "dash" -> MimeTypes.APPLICATION_MPD
            servidor.tipo == "mp4" -> MimeTypes.VIDEO_MP4
            else -> null
        }

        val builder = MediaItem.Builder().setUri(servidor.url)
        if (mime != null) builder.setMimeType(mime)

        if (servidor.subtitulos.isNotEmpty()) {
            builder.setSubtitleConfigurations(
                servidor.subtitulos.map {
                    MediaItem.SubtitleConfiguration.Builder(Uri.parse(it.url))
                        .setMimeType(
                            if (it.url.endsWith(".srt", true)) MimeTypes.APPLICATION_SUBRIP
                            else MimeTypes.TEXT_VTT
                        )
                        .setLanguage(it.idioma)
                        .setLabel(it.nombre)
                        .build()
                }
            )
        }

        val fuente = DefaultMediaSourceFactory(Precarga.lectura(this, fuenteDatos))
            .createMediaSource(builder.build())
        exo.setMediaSource(fuente, posInicial)
        exo.prepare()
        exo.playWhenReady = true
    }

    // ---------- Siguiente episodio automático (como Netflix) ----------
    // Cuando faltan los últimos segundos (donde suele estar el ending) sale una cuenta atrás de 10 s
    // y se pasa solo al siguiente episodio. "Cancelar" la quita hasta el próximo episodio.

    private lateinit var panelSiguiente: LinearLayout
    private lateinit var txtSiguiente: TextView
    private var ticksSiguiente = -1          // medios segundos que faltan; -1 = sin cuenta
    private var siguienteCancelado = false
    private val vigilanteSiguiente = object : Runnable {
        override fun run() {
            revisarSiguiente()
            panelSiguiente.postDelayed(this, 500)
        }
    }

    // Segundos antes del final en los que empieza la cuenta (por defecto 90 ≈ duración de un ending)
    private fun segundosFinal(): Int = prefs.getInt("outro_seg", 105)

    private var outroDe = -1       // episodio consultado
    private var outroMs = -1L      // inicio real del outro, si se conoce

    private fun buscarOutro(dur: Long) {
        val i = indiceEp
        if (outroDe == i) return
        outroDe = i
        outroMs = -1L
        val titulo = itemTitulo
        val numero = Regex("\\d+").findAll(episodios[i].titulo).lastOrNull()?.value?.toIntOrNull() ?: (i + 1)
        Thread {
            val ms = Outro.inicio(titulo, numero, dur, prefs)
            runOnUiThread { if (outroDe == i) outroMs = ms }
        }.start()
    }

    private fun crearPanelSiguiente() {
        panelSiguiente = LinearLayout(this)
        panelSiguiente.orientation = LinearLayout.HORIZONTAL
        panelSiguiente.gravity = Gravity.CENTER_VERTICAL
        panelSiguiente.setPadding(dp(18), dp(8), dp(8), dp(8))
        panelSiguiente.background = Ui.fondo(this, Color.parseColor("#E6181B2A"), 28)
        panelSiguiente.visibility = View.GONE

        txtSiguiente = TextView(this)
        txtSiguiente.setTextColor(Color.WHITE)
        txtSiguiente.textSize = 15f
        txtSiguiente.setTypeface(null, Typeface.BOLD)
        panelSiguiente.addView(txtSiguiente)

        val bCancelar = pill("Cancelar") {
            siguienteCancelado = true
            ocultarSiguiente()
        }
        val bVer = pill("Ver ahora") { pasarSiguienteAhora() }
        for (b in listOf(bCancelar, bVer)) {
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.leftMargin = dp(10)
            panelSiguiente.addView(b, lp)
        }

        val lpPanel = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        )
        lpPanel.gravity = Gravity.BOTTOM or Gravity.END
        lpPanel.setMargins(0, 0, dp(24), dp(84))
        raiz.addView(panelSiguiente, lpPanel)
    }

    private fun ocultarSiguiente() {
        ticksSiguiente = -1
        if (::panelSiguiente.isInitialized) panelSiguiente.visibility = View.GONE
    }

    private fun pasarSiguienteAhora() {
        ocultarSiguiente()
        if (!haySiguiente()) return
        // Se vio hasta los créditos: se da por visto
        Progreso.marcarVisto(prefs, itemTitulo, episodios[indiceEp].titulo)
        cargarEpisodio(indiceEp + 1)
    }

    // Se ejecuta cada medio segundo (solo con el reproductor nativo)
    private fun revisarSiguiente() {
        val exo = player
        val umbral = segundosFinal() * 1000L
        val dur = exo?.duration ?: C.TIME_UNSET
        // Faltan 4 minutos o menos: se prepara el siguiente
        if (exo != null && !modoWeb && haySiguiente() && dur != C.TIME_UNSET && dur > 0 &&
            exo.currentPosition > 0 && dur - exo.currentPosition <= 4 * 60 * 1000L
        ) prefetchSiguiente()
        if (exo != null && !modoWeb && dur != C.TIME_UNSET && dur > 5 * 60 * 1000L &&
            exo.currentPosition > 0
        ) buscarOutro(dur)
        // Videos cortos (menos de ~5 min) no tienen ending que saltar
        if (exo == null || modoWeb || !haySiguiente() || siguienteCancelado ||
            exo.mediaItemCount == 0 || dur == C.TIME_UNSET || dur <= umbral * 3
        ) {
            if (ticksSiguiente != -1) ocultarSiguiente()
            return
        }
        val restante = dur - exo.currentPosition
        val real = if (outroDe == indiceEp) outroMs else -1L
        val antes = if (real > 0) exo.currentPosition < real else restante > umbral
        if (antes || restante <= 0) {
            // Fuera de la zona del ending (por ejemplo, si se retrocede): se reinicia
            if (ticksSiguiente != -1) ocultarSiguiente()
            return
        }
        if (ticksSiguiente == -1) {
            ticksSiguiente = 20      // 10 segundos
        } else if (exo.playWhenReady && exo.playbackState == Player.STATE_READY) {
            ticksSiguiente--   // en pausa o cargando, la cuenta espera
        }
        if (ticksSiguiente <= 0) {
            pasarSiguienteAhora()
            return
        }
        txtSiguiente.text = "Siguiente episodio en ${(ticksSiguiente + 1) / 2}"
        panelSiguiente.visibility = if (isInPictureInPictureMode) View.GONE else View.VISIBLE
    }

    // ---------- Picture-in-Picture ----------

    private val accionPipId = "com.mistream.app.PIP_ACCION"
    private var receptorPipActivo = false

    // Botones de la ventana flotante: retroceder 10 s / pausa-play / adelantar 10 s
    private val receptorPip = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != accionPipId) return
            val exo = player ?: return
            when (intent.getIntExtra("cod", 0)) {
                1 -> exo.seekTo((exo.currentPosition - 10000).coerceAtLeast(0))
                2 -> if (exo.playWhenReady) exo.pause() else exo.play()
                3 -> {
                    val dur = exo.duration
                    var destino = exo.currentPosition + 10000
                    if (dur > 0 && destino > dur - 1000) destino = dur - 1000
                    exo.seekTo(destino.coerceAtLeast(0))
                }
            }
            actualizarPip()
        }
    }

    private fun soportaPip(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    // ¿Hay algo reproduciéndose que valga la pena dejar flotando al salir de la app?
    private fun puedeAutoPip(): Boolean {
        if (isFinishing) return false
        if (modoWeb) return reproduciendo
        val exo = player ?: return false
        return exo.mediaItemCount > 0 && exo.playWhenReady &&
            exo.playbackState != Player.STATE_ENDED && exo.playbackState != Player.STATE_IDLE
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun accionPip(icono: Int, titulo: String, cod: Int): RemoteAction {
        val intent = Intent(accionPipId).setPackage(packageName).putExtra("cod", cod)
        val pi = PendingIntent.getBroadcast(
            this, cod, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return RemoteAction(Icon.createWithResource(this, icono), titulo, titulo, pi)
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun construirParamsPip(): PictureInPictureParams {
        val b = PictureInPictureParams.Builder()
        var ancho = 16f
        var alto = 9f
        val vs = player?.videoSize
        if (!modoWeb && vs != null && vs.width > 0 && vs.height > 0) {
            ancho = vs.width * vs.pixelWidthHeightRatio
            alto = vs.height.toFloat()
        }
        // Android solo acepta proporciones entre 1:2.39 y 2.39:1
        val r = (ancho / alto).coerceIn(0.42f, 2.39f)
        b.setAspectRatio(Rational((r * 1000).toInt(), 1000))
        if (!modoWeb && player != null) {
            val sonando = player?.playWhenReady == true && player?.playbackState != Player.STATE_ENDED
            b.setActions(
                listOf(
                    accionPip(android.R.drawable.ic_media_rew, "Retroceder 10 s", 1),
                    if (sonando) accionPip(android.R.drawable.ic_media_pause, "Pausa", 2)
                    else accionPip(android.R.drawable.ic_media_play, "Reproducir", 2),
                    accionPip(android.R.drawable.ic_media_ff, "Adelantar 10 s", 3)
                )
            )
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android 12+: entra solo al gestionar "salir a inicio" mientras se reproduce
            b.setAutoEnterEnabled(puedeAutoPip())
            b.setSeamlessResizeEnabled(!modoWeb)
        }
        return b.build()
    }

    // Mantiene al día la proporción, los botones y la entrada automática
    @SuppressLint("NewApi")
    private fun actualizarPip() {
        if (!soportaPip() || isFinishing) return
        try {
            setPictureInPictureParams(construirParamsPip())
        } catch (e: Exception) {
            // si el sistema no lo permite ahora, se reintenta en el siguiente cambio
        }
    }

    @SuppressLint("NewApi")
    private fun entrarPip(): Boolean {
        if (!soportaPip() || isInPictureInPictureMode) return false
        ocultarPanel()
        return try {
            enterPictureInPictureMode(construirParamsPip())
        } catch (e: Exception) {
            false
        }
    }

    // Android 8 a 11: se pide al salir de la app (en 12+ ya entra solo)
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT in Build.VERSION_CODES.O until Build.VERSION_CODES.S && puedeAutoPip()) {
            entrarPip()
        }
    }

    override fun onPictureInPictureModeChanged(enPip: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(enPip, newConfig)
        if (enPip) {
            vistaExo.useController = false
            vistaExo.hideController()
            registrarReceptorPip()
            if (modoWeb) web?.onResume()
        } else {
            vistaExo.useController = true
            quitarReceptorPip()
            pantallaInmersiva()
        }
        actualizarBarra()
    }

    private fun registrarReceptorPip() {
        if (receptorPipActivo) return
        val filtro = IntentFilter(accionPipId)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(receptorPip, filtro, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(receptorPip, filtro)
        }
        receptorPipActivo = true
    }

    private fun quitarReceptorPip() {
        if (!receptorPipActivo) return
        try { unregisterReceiver(receptorPip) } catch (e: Exception) { /* ya estaba quitado */ }
        receptorPipActivo = false
    }

    override fun onPause() {
        super.onPause()
        // En la ventana flotante la página web debe seguir reproduciendo
        if (!isInPictureInPictureMode) web?.onPause()
    }

    override fun onResume() {
        super.onResume()
        web?.onResume()
    }

    override fun onStop() {
        super.onStop()
        guardarPosicion()
        player?.pause()
        // Si la ventana flotante se cierra con la X (o se apaga la pantalla), se cierra el reproductor
        if (isInPictureInPictureMode) finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::panelSiguiente.isInitialized) panelSiguiente.removeCallbacks(vigilanteSiguiente)
        quitarReceptorPip()
        validador.shutdownNow()
        player?.release()
        player = null
        web?.let {
            raiz.removeView(it)
            it.destroy()
        }
        web = null
    }
}
