package com.mistream.app

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

// Lista "Continuar viendo", del más reciente al más antiguo
object Continuar {
    fun leer(prefs: SharedPreferences): List<JSONObject> = try {
        val a = JSONArray(prefs.getString("continuar", "[]"))
        (0 until a.length()).map { a.getJSONObject(it) }
    } catch (e: Exception) {
        emptyList()
    }

    private fun guardar(prefs: SharedPreferences, lista: List<JSONObject>) {
        prefs.edit().putString("continuar", JSONArray(lista).toString()).apply()
    }

    fun registrar(prefs: SharedPreferences, titulo: String, portada: String, descripcion: String, modulo: String, id: String) {
        if (titulo.isBlank()) return
        val nuevo = JSONObject().put("t", titulo).put("p", portada).put("d", descripcion)
            .put("m", modulo).put("id", id)
        val resto = leer(prefs).filterNot { it.optString("t") == titulo && it.optString("m") == modulo }
        guardar(prefs, (listOf(nuevo) + resto).take(20))
    }

    fun quitar(prefs: SharedPreferences, titulo: String, modulo: String) =
        guardar(prefs, leer(prefs).filterNot { it.optString("t") == titulo && it.optString("m") == modulo })
}
