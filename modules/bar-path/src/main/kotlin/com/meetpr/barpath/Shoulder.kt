package com.meetpr.barpath

import kotlin.math.*

internal class Shoulder(
    val turn: Double, val loss: Double, val idle: Int, val h: Double = 0.0, val a: Double = 0.0, val b: Double = 0.0
) {
    // shoulderDisplacement
    fun displacement(x: Double): Double {
        val z = b*x
        return a*x*x*x*(1-1.5*z+.6*z*z)
    }
}

// fitShoulder
internal fun Series.fitShoulder(times: DoubleArray, positions: DoubleArray, kind: String): Shoulder? {
    val smooth = kind == "smooth"
    val count = times.size
    var sum = 0.0
    var squares = 0.0
    var best: Shoulder? = null
    for (v in positions) { sum += v; squares += v*v }

    // fitShoulder.fit
    fun fit(turn: Double) {
        var idle = 0
        val span = times.last()-turn
        if (span <= 0) return
        var u0 = 0.0
        var u1 = 0.0
        var u2 = 0.0
        var y0 = 0.0
        var y1 = 0.0
        var y2 = 0.0
        var p0 = 0.0
        var p1 = 0.0
        var p2 = 0.0
        var p3 = 0.0
        var p4 = 0.0
        for (i in times.indices) {
            val x = (times[i]-turn)/span
            if (times[i] <= turn+CLOCK_EPS_S) { idle++; continue }
            val u = if (smooth) x*x*x else x*x
            val v = u*x
            val w = v*x
            val y = positions[i]
            u0 += u
            u1 += v
            u2 += w
            y0 += u*y
            y1 += v*y
            y2 += w*y
            p0 += u*u
            p1 += u*v
            p2 += v*v
            p3 += v*w
            p4 += w*w
        }
        if (idle < 2 || count-idle < 4) return
        if (kind == "lead") {
            val gain = (y0-u0*sum/count)/(p0-u0*u0/count)
            if (!(gain > 0)) return
            val level = (sum-gain*u0)/count
            val error = max(0.0, squares-level*sum-gain*y0)
            val current = best
            if (current == null || error < current.loss) best = Shoulder(turn, error, idle, level, gain/(span*span))
            return
        }
        if (!smooth) {
            for (cubic in listOf(false, true)) {
                val s = if (cubic) u1 else u2
                val sy = if (cubic) y1 else y2
                val uu = p0-u0*u0/count
                val uv = (if (cubic) p1 else p2)-u0*s/count
                val vv = (if (cubic) p2 else p4)-s*s/count
                val m = y0-u0*sum/count
                val g = sy-s*sum/count
                val det = uu*vv-uv*uv
                if (det <= 0) continue
                var c = (m*vv-g*uv)/det
                var d = (g*uu-m*uv)/det
                if (d > 0) { d = 0.0; c = m/uu }
                if (!(c > 0 && c+d > 0)) continue
                val h = (sum-c*u0-d*s)/count
                val loss = max(0.0, squares-h*sum-c*y0-d*sy)
                val current = best
                if (current == null || loss < current.loss) best = Shoulder(turn, loss, idle)
            }
            return
        }
        var local = Double.POSITIVE_INFINITY
        var bestZ: Double? = null

        // fitShoulder.fit.solve
        fun solve(z: Double) {
            val e = -1.5*z
            val f = .6*z*z
            val s = u0+e*u1+f*u2
            val sy = y0+e*y1+f*y2
            val ss = p0+2*e*p1+(2*f+e*e)*p2+2*e*f*p3+f*f*p4
            val a = (sy-sum*s/count)/(ss-s*s/count)
            if (!(a > 0)) return
            val h = (sum-a*s)/count
            val loss = max(0.0, squares-h*sum-a*sy)
            if (loss < local) { local = loss; bestZ = z }
            val current = best
            if (current == null || loss < current.loss) best = Shoulder(turn, loss, idle, h, a/(span*span*span), z/span)
        }
        for (j in 0..12) solve(.7*j/12)
        for (scale in listOf(12, 96, 768)) {
            val center = bestZ ?: break
            for (j in -7..7) {
                val z = center+.7*j/(scale*8)
                if (z in 0.0.. .7) solve(z)
            }
        }
    }
    controls.check()
    for (j in (if (kind == "lead") -40 else -23)..5) fit(j*.01)
    val center = best?.turn ?: return null
    for (j in -8..8) fit(center+j*.01/8)
    return best
}

internal class Early(val count: Int, val loss: Double)

// supportsShoulder
internal fun supportsShoulder(times: DoubleArray, positions: DoubleArray, quad: Shoulder, ramp: Shoulder, early: Early?): Boolean {
    val n = times.size
    if (ramp.idle < 3 || ramp.loss > (n-4)*1e-6) return false
    var residual = ramp.loss
    var reference = quad.loss
    var df = n-4
    var ratio = .5
    if (early != null) {
        var check = 0.0
        for (i in 0 until early.count) {
            val x = max(0.0, times[i]-ramp.turn)
            val e = positions[i]-ramp.h-ramp.displacement(x)
            check += e*e
        }
        if (check >= early.loss) return false
        val common = min(ramp.idle, quad.idle)
        var sum = 0.0
        var ss = 0.0
        for (i in 0 until common) { sum += positions[i]; ss += positions[i]*positions[i] }
        val floor = max(0.0, ss-sum*sum/common)
        residual = max(0.0, residual-floor)
        reference -= floor
        df = n-common-2
        ratio = .7
    }
    return residual < ratio*reference && (residual == 0.0 || df*StrictMath.log(reference/residual) >= 9)
}
