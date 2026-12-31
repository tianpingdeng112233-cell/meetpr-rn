package com.meetpr.barpath

import kotlin.math.*

internal class Gradients(val w: Int, val h: Int) {
    val gx = FloatArray(w*h)
    val gy = FloatArray(w*h)

    // sobelBox: coordinates use JS |0, not Math.round.
    inline fun sobelBox(controls: Controls, x0: Int = 1, y0: Int = 1, x1: Int = w-2, y1: Int = h-2, gray: (Int) -> Double) {
        for (y in max(1, y0)..min(h-2, y1)) {
            if (y % 32 == 0) controls.check()
            for (x in max(1, x0)..min(w-2, x1)) {
                val p = y*w+x
                val a = gray(p-w-1)
                val b = gray(p-w)
                val c = gray(p-w+1)
                val d = gray(p-1)
                val f = gray(p+1)
                val g = gray(p+w-1)
                val hh = gray(p+w)
                val k = gray(p+w+1)
                gx[p] = ((c+2*f+k)-(a+2*d+g)).toFloat()
                gy[p] = ((g+2*hh+k)-(a+2*b+c)).toFloat()
            }
        }
    }
}

// interpolateGradient
private fun FloatArray.interpolateGradient(w: Int, k: Int, x: Double, y: Double): Double {
    val a = this[k].toDouble() + x*(this[k+1].toDouble()-this[k])
    val b = this[k+w].toDouble() + x*(this[k+w+1].toDouble()-this[k+w])
    return a+y*(b-a)
}

internal class Hub(var x: Double, var y: Double, var aligned: Boolean = false)
internal class Rim(val radius: Double, val aspect: Double) {
    var votes = 0.0
    var strength = 0.0
    var signed = 0.0
}

// circleAngleInFold
private val folds = Array(3) { fold ->
    rimDirections.filterIndexed { i, _ -> fold == 0 || (i*12/96)%2 == fold-1 }
}

// rimVotes
internal fun Gradients.rimVotes(x: Double, y: Double, r: Double, aspect: Double, fold: Int = 0): Rim {
    val rim = Rim(r, aspect)
    if (x-r*aspect < 1 || x+r*aspect >= w-2 || y-r < 1 || y+r >= h-2) {
        rim.votes = Double.NaN
        return rim
    }
    for ((c, s) in folds[fold]) {
        val u = x+r*aspect*c
        val v = y+r*s
        val i = v.toInt()*w+u.toInt()
        val dx = u-floor(u)
        val dy = v-floor(v)
        val g = gx.interpolateGradient(w, i, dx, dy)
        val b = gy.interpolateGradient(w, i, dx, dy)
        val normal = g*c+b*aspect*s
        val power = normal*normal/(c*c+aspect*aspect*s*s)
        if (power >= 32*32 && power >= .75*(g*g+b*b)) {
            val weight = min(1.0, sqrt(power)/64)
            rim.votes += weight
            rim.strength += sqrt(power)
            rim.signed += sign(normal)*weight
        }
    }
    rim.votes /= folds[fold].size
    return rim
}

// inspectRim
internal fun inspectRim(gray: ByteArray, p: Plan, hub: Hub): Rim? {
    val grad = Gradients(p.source.width, p.source.height)
    val reach = ceil(1.25*p.r)+2
    val x = p.cx
    val y = p.cy
    grad.sobelBox(p.controls, (x-reach).toInt(), (y-reach).toInt(), (x+reach).toInt(), (y+reach).toInt()) { gray.gray(it) }
    grad.locateHub(p, hub)
    var best: Rim? = null
    for (j in (1.25*p.r).toInt() downTo ceil(.75*p.r).toInt()) {
        p.controls.check()
        if (best != null && best.radius-j > 2) break
        for (i in j downTo ceil(CIRCLE_ASPECT_MIN*j).toInt()) {
            val candidate = grad.rimVotes(x, y, j.toDouble(), i.toDouble()/j)
            val votes = candidate.votes
            if (votes >= .7 && (best == null || votes > best.votes ||
                    votes == best.votes && candidate.strength > best.strength)) best = candidate
        }
    }
    return best
}

// locateHub
private fun Gradients.locateHub(p: Plan, hub: Hub) {
    val r = p.r
    val x = p.cx
    val y = p.cy
    val reach = min(2*r/9, FACE_MIN_AXIS_PX/2.0)
    val limit = min((r/3).toInt(), FACE_MIN_AXIS_PX)
    var best = 0.0
    for (j in ceil(y-reach).toInt()..(y+reach).toInt()) {
        p.controls.check()
        for (i in ceil(x-reach).toInt()..(x+reach).toInt()) {
            val distance = v8Hypot(x-i, y-j)
            if (distance > reach) continue
            var score = 0.0
            var first = 0
            var paired = false
            for (d in 3..limit) {
                val ring = rimVotes(i.toDouble(), j.toDouble(), d.toDouble(), MASK_ASPECT)
                score += ring.signed*ring.signed
                if (abs(ring.signed) >= .7*96) {
                    if (first == 0) first = d
                    if (d-first > 2) paired = true
                }
            }
            if (distance > reach/2) {
                val weight = StrictMath.cos(PI*(distance/reach-.5))
                score *= weight*weight
            }
            if (score > best) {
                best = score
                hub.x = i.toDouble()
                hub.y = j.toDouble()
                hub.aligned = paired && distance <= r/9
            }
        }
    }
}
