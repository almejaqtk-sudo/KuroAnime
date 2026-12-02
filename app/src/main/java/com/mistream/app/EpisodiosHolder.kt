package com.mistream.app

/**
 * Guarda en memoria la lista de episodios que se le pasa al reproductor.
 * Pasarla por el Intent falla con series largas (cientos de episodios): el Intent supera el límite
 * de ~1 MB de Android (TransactionTooLarge) y el sistema mata la app al abrir el reproductor.
 */
object EpisodiosHolder {
    @Volatile
    var json: String = "[]"
}
