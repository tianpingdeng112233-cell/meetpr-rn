package com.meetpr.barpath

import kotlin.math.*

internal class Template(val pixels: DoubleArray, val ox: Double, val oy: Double)
internal class Match(val x: Double, val y: Double, val q: Double, val psr: Double = 0.0)

// Math.round: roundToInt ties toward positive infinity, including -2.5 -> -2.
internal fun Double.pixel() = roundToInt()

// faceMask
internal class FaceMask(val w: Int, val h: Int, val radius: Int, aspect: Double) {
    val half = floor(aspect*radius).toInt()
    private val dx: IntArray
    private val dy: IntArray
    private val offset: IntArray
    init {
        val widths = IntArray(2*radius+1) { j ->
            floor(aspect*sqrt((radius*radius-(j-radius)*(j-radius)).toDouble())).toInt()
        }
        val n = widths.sumOf { 2*it+1 }
        val stride = max(1, n/3500)
        dx = IntArray((n+stride-1)/stride)
        dy = IntArray(dx.size)
        offset = IntArray(dx.size)
        var k = 0
        for (j in -radius..radius) {
            val span = widths[j+radius]
            for (i in -span..span) {
                if (k % stride == 0) {
                    dx[k/stride] = i
                    dy[k/stride] = j
                    offset[k/stride] = j*w+i
                }
                k++
            }
        }
    }

    // template / correlation
    private fun padded(x: Int, y: Int, i: Int) =
        (y+dy[i]).coerceIn(0, h-1)*w + (x+dx[i]).coerceIn(0, w-1)

    // template
    fun template(gray: ByteArray, x: Double, y: Double): Template? {
        val u = x.pixel()
        val v = y.pixel()
        val n = offset.size
        val pixels = DoubleArray(n) { gray.gray(padded(u, v, it)) }
        val sum = pixels.sum()
        var energy = 0.0
        for (i in pixels.indices) {
            pixels[i] -= sum/n
            energy += pixels[i]*pixels[i]
        }
        if (energy < n*(MIN_PATCH_STD*MIN_PATCH_STD)) return null
        val norm = sqrt(energy)
        for (i in pixels.indices) pixels[i] /= norm
        return Template(pixels, x-u, y-v)
    }

    // correlation
    private fun correlation(gray: ByteArray, pixels: DoubleArray, x: Int, y: Int): Double {
        val base = y*w+x
        val inside = x >= half && x+half < w && y >= radius && y+radius < h
        var sum = 0.0
        var ss = 0.0
        var dot = 0.0
        for (i in pixels.indices) {
            val v = gray.gray(if (inside) base+offset[i] else padded(x, y, i))
            sum += v
            ss += v*v
            dot += v*pixels[i]
        }
        val energy = ss-sum*sum/pixels.size
        return if (energy < pixels.size*(MIN_PATCH_STD*MIN_PATCH_STD)) 0.0 else dot/sqrt(energy)
    }

    // matchFace
    fun matchFace(gray: ByteArray, tpl: Template, x: Double, y: Double, rx: Int, ry: Int): Match {
        val left = (x-tpl.ox).pixel()-rx
        val top = (y-tpl.oy).pixel()-ry
        val cols = 2*rx+1
        val rows = 2*ry+1
        val scores = DoubleArray(cols*rows)
        var best = 0
        for (k in scores.indices) {
            scores[k] = correlation(gray, tpl.pixels, left+k%cols, top+k/cols)
            if (scores[k] > scores[best]) best = k
        }
        val center = ry*cols+rx
        if (scores[center] >= ANCHOR_FULL && scores[center] >= scores[best]-(1-KEEP_KEY)) {
            best = center
            for (j in -1..1) for (i in -1..1) {
                val k = center+j*cols+i
                if (scores[k] > scores[best]) best = k
            }
        }
        val u = best%cols
        val v = best/cols
        val q = scores[best]
        // subpixelParabola
        fun sub(d: Int): Double {
            val cm = scores[best-d]
            val cp = scores[best+d]
            val denom = cm-2*q+cp
            if (denom >= -1e-12) return 0.0
            val delta = .5*(cm-cp)/denom
            return if (abs(delta) <= .5) delta else 0.0
        }
        return Match(left+u+tpl.ox+(if (u in 1 until cols-1) sub(1) else 0.0),
            top+v+tpl.oy+(if (v in 1 until rows-1) sub(cols) else 0.0), q, computePSR(scores, cols, u, v))
    }

    // computePSR (exclude=2)
    private fun computePSR(scores: DoubleArray, cols: Int, u: Int, v: Int): Double {
        var sum = 0.0
        var count = 0
        for (i in scores.indices) {
            if (abs(i%cols-u) <= 2 && abs(i/cols-v) <= 2) continue
            sum += scores[i]
            count++
        }
        if (count < 8) return 0.0
        val mean = sum/count
        var ss = 0.0
        for (i in scores.indices) {
            if (abs(i%cols-u) <= 2 && abs(i/cols-v) <= 2) continue
            val d = scores[i]-mean
            ss += d*d
        }
        val sd = sqrt(ss/count)
        return if (sd > 1e-6) (scores[v*cols+u]-mean)/sd else 0.0
    }

    // hasTexture
    fun hasTexture(gray: ByteArray, x: Double, y: Double): Boolean {
        var xx = 0.0
        var yy = 0.0
        var xy = 0.0
        for (i in dx.indices) {
            val u = x.pixel()+dx[i]
            val v = y.pixel()+dy[i]
            if (u <= 0 || v <= 0 || u >= w-1 || v >= h-1 ||
                abs(dx[i])+1 > half || abs(dy[i])+1 > radius) continue
            val k = v*w+u
            val gx = gray.gray(k+1)-gray.gray(k-1)
            val gy = gray.gray(k+w)-gray.gray(k-w)
            xx += gx*gx
            yy += gy*gy
            xy += gx*gy
        }
        return xx*yy > xy*xy
    }

    // horizontalOcclusion
    fun horizontalOcclusion(key: Template, candidate: Template): Boolean {
        val rows = DoubleArray(2*radius+1)
        var total = 0.0
        for (i in dy.indices) {
            val delta = candidate.pixels[i]-key.pixels[i]
            val e = delta*delta
            rows[dy[i]+radius] += e
            total += e
        }
        val height = (rows.size+4)/5
        var band = 0.0
        for (i in rows.indices) {
            band += rows[i]
            if (i >= height) band -= rows[i-height]
            if (band > total/2) return true
        }
        return false
    }
}

// circleHasContrast
internal fun circleHasContrast(gray: ByteArray, w: Int, h: Int, x: Double, y: Double, r: Double): Boolean {
    var n = 0
    var sum = 0.0
    var ss = 0.0
    for (j in ceil(y-r).toInt()..min(h-1, (y+r).toInt())) {
        val offset = j-y
        val half = sqrt(max(0.0, r*r-offset*offset))
        for (i in max(0, ceil(x-half).toInt())..min(w-1, (x+half).toInt())) {
            val v = gray.gray(j*w+i)
            n++
            sum += v
            ss += v*v
        }
    }
    return ss-sum*sum/n >= n*(MIN_PATCH_STD*MIN_PATCH_STD)
}
