package com.mistream.app

import android.content.SharedPreferences
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

// Bloqueador de publicidad para los reproductores web (embeds) de KuroAnime.
// Tiene 3 capas:
//  1) Red: corta peticiones a dominios / rutas de anuncios antes de que carguen (shouldInterceptRequest).
//  2) Navegación: impide popups y redirecciones a sitios de anuncios.
//  3) Script dentro de la página (y sus iframes): bloquea window.open, clics que sacan del sitio,
//     iframes/scripts de anuncios y SALTA los videos de anuncio (prerolls / midrolls) del reproductor.
object AdBlock {

    // Dominios de publicidad (se busca dentro del host)
    const val PATRON_HOSTS =
        "(doubleclick|googlesyndication|googleadservices|googletagservices|googletagmanager|adservice|adsystem|imasdk|" +
            "exoclick|exosrv|exdynsrv|juicyads|trafficjunky|trafficfactory|popads|popcash|propellerads|adsterra|clickadu|" +
            "hilltopads|mgid|taboola|outbrain|adnxs|adtng|admaven|bidgear|pubmatic|onclickmads|a-ads|magsrv|realsrv|" +
            "tsyndicate|plugrush|adcash|adspyglass|clickaine|richads|monetag|vidoomy|ero-advertising|trafficstars|" +
            "ad-delivery|adform|criteo|rubiconproject|amazon-adsystem|adsrvr|serving-sys|smartadserver|openx|" +
            "adskeeper|adsco\\.re|ad-maven|highperformanceformat|profitablecpmrate|profitablegate|effectivegatecpm|" +
            "highcpmgate|cpmrevenuegate|revenuenetwork|displayvertising|onclkds|pushance|notifpush|kueezrtb|" +
            "yllix|clksite|popunder|popmyads|ads-twitter|adscore|adtelligent|lijit|casalemedia|mookie1|bidswitch|" +
            "contextweb|33across|sharethrough|teads|spotx|springserve|tremorhub|videoplaza|adsafeprotected|" +
            "moatads|scorecardresearch|quantserve|adserver|adtrack|" +
            "traffic(?:stars|jam|haus)|ero-?ads|cdn4ads|zeropark|evadav|pushnami|pushhouse|" +
            "bongacams|chaturbate|stripchat|livejasmin|camsoda)"

    // Rutas que delatan anuncios de video (VAST, preroll...) en cualquier host
    const val PATRON_RUTA =
        "(^|[/._-])(ads?|adserver|adserving|advert\\w*|preroll|pre-roll|midroll|mid-roll|postroll|vast|vpaid|vmap|" +
            "banners?|sponsor\\w*|popunder|pop-under|adbreak|ad_break|interstitial)([/._-]|$)"

    // Mismo patrón, con las barras duplicadas para ir dentro de un string de JavaScript
    private val PATRON_HOSTS_JS = PATRON_HOSTS.replace("\\", "\\\\")

    private val hosts = Regex(PATRON_HOSTS, RegexOption.IGNORE_CASE)
    private val ruta = Regex(PATRON_RUTA, RegexOption.IGNORE_CASE)

    // ---------- Modo suave ----------
    // Algunos servidores (p. ej. GUpload) detectan el bloqueador: piden un script/imagen "señuelo" de anuncios
    // y, si la petición falla, llega vacía o el elemento aparece oculto, muestran "Ad Blocker Detected".
    // En esos servidores se usa el modo suave: NO se cortan peticiones ni se ocultan elementos (eso es lo que
    // delata), pero siguen activos el bloqueo de popups, los clics hacia otros sitios y la navegación a anuncios.
    @Volatile var suave = false

    // Servidores que se sabe que detectan el bloqueador (se busca dentro del host)
    private val sensibles = Regex("(gupload)", RegexOption.IGNORE_CASE)
    // Dominios que la app aprendió sola al ver el aviso "Ad Blocker Detected" (se guardan en preferencias)
    private val aprendidos = java.util.Collections.synchronizedSet(mutableSetOf<String>())

    private fun baseDe(host: String) = host.lowercase().split('.').takeLast(2).joinToString(".")

    fun cargarAprendidos(p: SharedPreferences) {
        aprendidos.addAll(p.getStringSet("adb_sensibles", emptySet()) ?: emptySet())
    }

    fun aprender(host: String, p: SharedPreferences) {
        if (host.isEmpty()) return
        aprendidos.add(baseDe(host))
        p.edit().putStringSet("adb_sensibles", HashSet(aprendidos)).apply()
    }

    fun esSensible(host: String?): Boolean =
        !host.isNullOrEmpty() && (sensibles.containsMatchIn(host) || aprendidos.contains(baseDe(host)))

    fun scriptActual(): String = if (suave) SCRIPT_SUAVE else SCRIPT

    fun hostEsAnuncio(host: String?): Boolean = !host.isNullOrEmpty() && hosts.containsMatchIn(host)

    fun urlEsAnuncio(u: String): Boolean {
        val uri = try { Uri.parse(u) } catch (e: Exception) { return false }
        return hostEsAnuncio(uri.host) || ruta.containsMatchIn(uri.path ?: "")
    }

    // ¿Se debe cortar esta petición? (se llama desde el hilo de red del WebView)
    fun debeBloquear(request: WebResourceRequest): Boolean {
        // Modo suave: no se corta nada de la red (así el servidor no detecta el bloqueador)
        if (suave) return false
        val url = request.url
        if (hostEsAnuncio(url.host)) return true
        // La página principal del reproductor nunca se corta por su ruta; solo recursos sueltos
        if (request.isForMainFrame) return false
        val path = (url.path ?: "").lowercase()
        // Segmentos de video / audio normales nunca se tocan por la regla de ruta (evita falsos positivos)
        if (path.endsWith(".ts") || path.endsWith(".m4s") || path.endsWith(".vtt") || path.endsWith(".srt") ||
            path.endsWith(".woff") || path.endsWith(".woff2") || path.endsWith(".ttf")
        ) return false
        return ruta.containsMatchIn(path)
    }

    // Respuesta vacía para lo bloqueado
    fun respuestaVacia(): WebResourceResponse =
        WebResourceResponse(
            "text/plain", "utf-8", 204, "No Content", emptyMap(),
            ByteArrayInputStream(ByteArray(0))
        )

    // Script que se inyecta al inicio de cada documento (y de sus iframes)
    val SCRIPT: String = """
(function(){
  if (window.__kuroAds) return; window.__kuroAds = true;
  var AD_RE = new RegExp('${PATRON_HOSTS_JS}', 'i');
  function base(h){ return (h||'').toLowerCase().split('.').slice(-2).join('.'); }

  // 1) Popups / popunders
  try {
    var falsa = { closed:true, close:function(){}, focus:function(){}, blur:function(){},
                  postMessage:function(){}, document:{ write:function(){}, close:function(){} } };
    window.open = function(){ return falsa; };
  } catch(e) {}

  // 2) Clics en enlaces que sacan del sitio del reproductor (capa transparente de anuncios)
  function frenar(ev){
    try {
      var n = ev.target;
      while (n && n.nodeType === 1 && n.tagName !== 'A') n = n.parentNode;
      if (!n || n.tagName !== 'A' || !n.href) return;
      var u = new URL(n.href, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      if (AD_RE.test(u.hostname) || base(u.hostname) !== base(location.hostname)) {
        ev.preventDefault();
      }
    } catch(e) {}
  }
  document.addEventListener('click', frenar, true);
  document.addEventListener('auxclick', frenar, true);

  // 3) Quita iframes / scripts / enlaces de anuncios apenas aparecen
  function limpiar(n){
    try {
      if (!n || n.nodeType !== 1) return;
      var t = n.tagName;
      if ((t === 'IFRAME' || t === 'SCRIPT' || t === 'IMG' || t === 'EMBED' || t === 'OBJECT') ) {
        var s = n.src || n.data || '';
        if (s && AD_RE.test(s)) { n.remove(); return; }
      }
      if (t === 'A' && n.href && AD_RE.test(n.href)) { n.remove(); return; }
      if (n.querySelectorAll) {
        var l = n.querySelectorAll('iframe[src],script[src],a[href],embed[src],object[data]');
        for (var i = 0; i < l.length; i++) {
          var x = l[i], u = x.src || x.href || x.data || '';
          if (u && AD_RE.test(u)) x.remove();
        }
      }
    } catch(e) {}
  }
  try {
    new MutationObserver(function(ms){
      for (var i = 0; i < ms.length; i++) {
        var a = ms[i].addedNodes;
        for (var j = 0; j < a.length; j++) limpiar(a[j]);
      }
    }).observe(document, { childList:true, subtree:true });
  } catch(e) {}

  // 4) Saltar videos de anuncio (preroll / midroll) del reproductor
  var CLASES = /(jw-flag-ads|jw-state-ad|vjs-ad-playing|vjs-ad-loading|vjs-ad-|ad-showing|ima-ad-container|plyr--ad|ad-playing|ads-playing|video-ads|jwplayer-ad|fp-ad|ad_playing|adplaying|is-ad|advert)/i;
  var SKIP = '.videoAdUiSkipButton,.ytp-ad-skip-button,.jw-skip,.vjs-skip-button,.ima-skip-button,.skip-ad,.skip-button,.adskip,[class*="skip-ad"],[id*="skip-ad"],[class*="skipAd"],[class*="ad-skip"]';
  var OCULTAR = '.ima-ad-container,.jw-ads-view,.vjs-ad-overlay,[class*="ad-overlay"],[id*="ad-overlay"],[class*="video-ad-"],[id^="ad-"],[class*="popunder"],[class*="pop-under"]';

  function enAnuncio(v){
    var n = v;
    for (var i = 0; i < 8 && n; i++, n = n.parentElement) {
      var c = n.className;
      if (c && typeof c === 'string' && CLASES.test(c)) return true;
    }
    var s = v.currentSrc || v.src || '';
    return !!(s && AD_RE.test(s));
  }

  function revisar(){
    try {
      var vs = document.querySelectorAll('video');
      for (var i = 0; i < vs.length; i++) {
        var v = vs[i];
        if (enAnuncio(v)) {
          if (!v.__kuroSilenciado) { v.__kuroSilenciado = true; v.__kuroMudoAntes = v.muted; }
          v.muted = true;
          try { v.playbackRate = 16; } catch(e) {}
          if (isFinite(v.duration) && v.duration > 0) {
            try { v.currentTime = Math.max(0, v.duration - 0.05); } catch(e) {}
          }
          try { v.play(); } catch(e) {}
        } else if (v.__kuroSilenciado) {
          v.__kuroSilenciado = false;
          v.muted = !!v.__kuroMudoAntes;
          try { v.playbackRate = 1; } catch(e) {}
        }
      }
      var b = document.querySelectorAll(SKIP);
      for (var j = 0; j < b.length; j++) { try { b[j].click(); } catch(e) {} }
      var o = document.querySelectorAll(OCULTAR);
      for (var k = 0; k < o.length; k++) { try { o[k].style.setProperty('display','none','important'); } catch(e) {} }
    } catch(e) {}
  }
  setInterval(revisar, 350);
})();
"""

    // Versión suave del script: solo popups y clics que sacan del sitio (no se nota desde la página)
    val SCRIPT_SUAVE: String = """
(function(){
  if (window.__kuroAdsSuave) return; window.__kuroAdsSuave = true;
  var AD_RE = new RegExp('${PATRON_HOSTS_JS}', 'i');
  function base(h){ return (h||'').toLowerCase().split('.').slice(-2).join('.'); }
  try {
    var falsa = { closed:true, close:function(){}, focus:function(){}, blur:function(){},
                  postMessage:function(){}, document:{ write:function(){}, close:function(){} } };
    window.open = function(){ return falsa; };
  } catch(e) {}
  function frenar(ev){
    try {
      var n = ev.target;
      while (n && n.nodeType === 1 && n.tagName !== 'A') n = n.parentNode;
      if (!n || n.tagName !== 'A' || !n.href) return;
      var u = new URL(n.href, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      if (AD_RE.test(u.hostname) || base(u.hostname) !== base(location.hostname)) {
        ev.preventDefault();
      }
    } catch(e) {}
  }
  document.addEventListener('click', frenar, true);
  document.addEventListener('auxclick', frenar, true);
  // Quita el destello azul al tocar la pantalla
  try {
    var st = document.createElement('style');
    st.textContent = '*{-webkit-tap-highlight-color:transparent!important}';
    (document.head || document.documentElement).appendChild(st);
  } catch(e) {}
})();
"""
}
