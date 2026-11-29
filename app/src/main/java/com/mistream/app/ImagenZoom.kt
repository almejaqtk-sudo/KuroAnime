package com.mistream.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.widget.ImageView
import kotlin.math.min

// Visor de imagen a pantalla completa: pellizcar para acercar, arrastrar, doble toque para acercar/alejar,
// un toque (sin zoom) para cerrar.
@SuppressLint("ViewConstructor")
class ImagenZoom(context: Context, private val alCerrar: () -> Unit) : ImageView(context) {

    private val m = Matrix()
    private val v = FloatArray(9)
    private var escalaBase = 1f

    private val escalador = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(d: ScaleGestureDetector): Boolean {
            val actual = escalaActual()
            val nueva = (actual * d.scaleFactor).coerceIn(escalaBase, escalaBase * 6f)
            val f = nueva / actual
            m.postScale(f, f, d.focusX, d.focusY)
            aplicar()
            return true
        }
    })

    private val gestos = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent) = true

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            alCerrar()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            val actual = escalaActual()
            val objetivo = if (actual > escalaBase * 1.5f) escalaBase else escalaBase * 2.5f
            val f = objetivo / actual
            m.postScale(f, f, e.x, e.y)
            aplicar()
            return true
        }

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
            if (escalador.isInProgress) return false
            m.postTranslate(-dx, -dy)
            aplicar()
            return true
        }
    })

    init {
        scaleType = ScaleType.MATRIX
        setBackgroundColor(Color.BLACK)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        ajustar()
    }

    // Cada imagen nueva (la vista previa y luego la de alta calidad) se ajusta a la pantalla
    override fun setImageDrawable(drawable: Drawable?) {
        super.setImageDrawable(drawable)
        @Suppress("SENSELESS_COMPARISON")
        if (m != null) ajustar()
    }

    override fun setImageBitmap(bm: Bitmap?) {
        super.setImageBitmap(bm)
    }

    private fun ajustar() {
        val d = drawable ?: return
        if (width == 0 || height == 0 || d.intrinsicWidth <= 0 || d.intrinsicHeight <= 0) return
        val dw = d.intrinsicWidth.toFloat()
        val dh = d.intrinsicHeight.toFloat()
        escalaBase = min(width / dw, height / dh)
        m.reset()
        m.postScale(escalaBase, escalaBase)
        m.postTranslate((width - dw * escalaBase) / 2f, (height - dh * escalaBase) / 2f)
        imageMatrix = m
    }

    private fun escalaActual(): Float {
        m.getValues(v)
        return v[Matrix.MSCALE_X]
    }

    // Que la imagen no se salga de la pantalla al arrastrar
    private fun aplicar() {
        val d = drawable ?: return
        val r = RectF(0f, 0f, d.intrinsicWidth.toFloat(), d.intrinsicHeight.toFloat())
        m.mapRect(r)
        var dx = 0f
        var dy = 0f
        if (r.width() <= width) dx = (width - r.width()) / 2f - r.left
        else if (r.left > 0f) dx = -r.left
        else if (r.right < width) dx = width - r.right
        if (r.height() <= height) dy = (height - r.height()) / 2f - r.top
        else if (r.top > 0f) dy = -r.top
        else if (r.bottom < height) dy = height - r.bottom
        m.postTranslate(dx, dy)
        imageMatrix = m
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        escalador.onTouchEvent(e)
        gestos.onTouchEvent(e)
        return true
    }
}
