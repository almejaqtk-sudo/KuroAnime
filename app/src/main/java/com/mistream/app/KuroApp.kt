package com.mistream.app

import android.app.Application
import android.content.Context

class KuroApp : Application() {
    override fun onCreate() {
        super.onCreate()
        contexto = applicationContext
        // Cuenta las veces que se entra a la app (para renovar el banner)
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            private var visibles = 0
            private var rotando = false
            override fun onActivityStarted(a: android.app.Activity) {
                if (visibles++ == 0 && !rotando) sesion++
            }
            override fun onActivityStopped(a: android.app.Activity) {
                visibles--
                rotando = a.isChangingConfigurations
            }
            override fun onActivityCreated(a: android.app.Activity, b: android.os.Bundle?) {}
            override fun onActivityResumed(a: android.app.Activity) {}
            override fun onActivityPaused(a: android.app.Activity) {}
            override fun onActivitySaveInstanceState(a: android.app.Activity, b: android.os.Bundle) {}
            override fun onActivityDestroyed(a: android.app.Activity) {}
        })
        CrashLog.instalar(applicationContext)
        // Arranca el motor de módulos en segundo plano para que el primer módulo no espere
        val prefs = getSharedPreferences("mistream", MODE_PRIVATE)
        Thread {
            try {
                if (Repositorio.leerInstalados(prefs).isNotEmpty()) MotorHub.precalentar()
            } catch (e: Exception) {
                // si falla, se arranca cuando haga falta
            }
        }.start()
    }

    companion object {
        lateinit var contexto: Context
        var sesion = 0
    }
}
