package com.meetpr.barpath

import kotlin.math.*

internal class Image(val w: Int, val h: Int, val values: FloatArray, val factor: Int = 1) {
    // downsample2: promote before every operation, round only at each output write.
    fun downsample2(c: Controls): Image {
        val dw = w/2
        val dh = h/2
        val out = FloatArray(dw*dh)
        for (j in 0 until dh) {
            if (j%16 == 0) c.check()
            val y = 2*j
            val ym = max(y-1, 0)*w
            val y0 = y*w
            val yp = (y+1)*w
            for (i in 0 until dw) {
                val x = 2*i
                val xm = max(x-1, 0)
                val top = values[ym+xm].toDouble()+2.0*values[ym+x]+values[ym+x+1]
                val mid = values[y0+xm].toDouble()+2.0*values[y0+x]+values[y0+x+1]
                val bot = values[yp+xm].toDouble()+2.0*values[yp+x]+values[yp+x+1]
                out[j*dw+i] = ((top+2*mid+bot)/16).toFloat()
            }
        }
        return Image(dw, dh, out, factor*2)
    }
}

internal data class Candidate(
    val x: Double, val y: Double, val r: Double, val aspect: Double, val score: Double, val index: Int = 0
)
private class MovingEdge(val x: Int, val y: Int, val u: Double, val v: Double, val weight: Double)

// plateCandidates
internal fun Controls.plateCandidates(gray: ByteArray, w: Int, h: Int, change: ByteArray): List<Candidate> {
    val grad = Gradients(w, h)
    grad.sobelBox(this) { gray.gray(it) }
    val gx = grad.gx
    val gy = grad.gy
    val edges = mutableListOf<MovingEdge>()
    // plateCandidates: squared gradient
    fun power(i: Int) = gx[i].toDouble()*gx[i]+gy[i].toDouble()*gy[i]
    for (y in 2 until h-2) {
        if (y%16 == 0) check()
        for (x in 2 until w-2) {
            val i = y*w+x
            if (change.gray(i) < 12) continue
            val u = gx[i].toDouble()
            val v = gy[i].toDouble()
            val m = power(i)
            if (m < 32*32) continue
            val step = if (abs(u) > abs(v)) 1 else w
            if (m < power(i-step) || m <= power(i+step)) continue
            edges.add(MovingEdge(x, y, u, v, min(1.0, sqrt(m)/160)))
        }
    }
    if (edges.size < 24) return emptyList()
    val side = min(w, h)
    val low = max(8, (side/16.0).pixel())
    val high = side/3
    if (low > high) return emptyList()
    val gw = (w+1)/2
    val cells = gw*((h+1)/2)
    val votes = FloatArray((high-low+1)*cells)
    val peaks = mutableListOf<Candidate>()
    for (aspect in doubleArrayOf(1.0, .86, .70, .56)) {
        check()
        votes.fill(0f)
        for ((j, e) in edges.withIndex()) {
            if (j%128 == 0) check()
            val norm = sqrt(aspect*aspect*e.u*e.u+e.v*e.v)
            val dx = aspect*aspect*e.u/norm
            val dy = e.v/norm
            for (sign in 1 downTo -1 step 2) for (r in low..high) {
                val cx = e.x+sign*dx*r
                val cy = e.y+sign*dy*r
                if (cy < r || cy >= h-r || cx < r*aspect || cx >= w-r*aspect) break
                val cell = floor(cy/2).toInt()*gw+floor(cx/2).toInt()
                val i = (r-low)*cells+cell
                votes[i] = (votes[i].toDouble()+e.weight).toFloat()
            }
        }
        for (i in votes.indices) {
            if (i%16384 == 0) check()
            if (votes[i] < 4) continue
            val cell = i%cells
            peaks.add(Candidate((cell%gw)*2+.5, (cell/gw)*2+.5, (low+i/cells).toDouble(), aspect, votes[i].toDouble()))
        }
    }

    // plateCandidates.score
    fun score(x: Double, y: Double, r: Double, aspect: Double): Double {
        if (x-aspect*r < 1 || x+aspect*r >= w-1 || y-r < 1 || y+r >= h-1) return 0.0
        var signed = 0.0
        var total = 0.0
        var moving = 0
        for ((c, s) in suggestionDirections) {
            val i = (y+r*s).pixel()*w+(x+aspect*r*c).pixel()
            val radial = (gx[i]*c+gy[i]*s).coerceIn(-160.0, 160.0)
            signed += radial
            total += abs(radial)
            if (change.gray(i) >= 12) moving++
        }
        if (total < 64*32 || moving < 16) return 0.0
        return abs(signed)*sqrt(r*moving/64)
    }
    check()
    peaks.sortByDescending { it.score }
    check()
    val found = mutableListOf<Candidate>()
    for (p in peaks.take(64)) {
        check()
        if (found.any { v8Hypot(it.x-p.x, it.y-p.y) < p.r/4 && abs(it.r-p.r) < p.r/4 }) continue
        var best = p.copy(score=0.0)
        for (a in doubleArrayOf(p.aspect, p.aspect-.05, p.aspect+.05)) {
            if (a > 1.02) continue
            for (dr in -2..2) for (dy in -1..1) for (dx in -1..1) {
                val v = score(p.x+dx, p.y+dy, p.r+dr, a)
                if (v > best.score) best = Candidate(p.x+dx, p.y+dy, p.r+dr, a, v)
            }
        }
        if (best.score > 0) found.add(best)
        if (found.size >= 6) break
    }
    return found
}

// suggestCircle
internal fun Controls.suggestCircle(s: Source, frame: (Int) -> ByteArray, indices: List<Int>): SuggestedCircle? {
    val count = min(15, indices.size)
    if (count < 2) return null

    // suggestCircle: copy before the frame provider reuses its buffer
    fun read(index: Int): Image {
        val bytes = frameAt(s, frame, index)
        return Image(s.width, s.height, FloatArray(bytes.size) {
            if (it%65536 == 0) check()
            bytes.gray(it).toFloat()
        })
    }
    val frames = mutableListOf<Pair<Int, ByteArray>>()
    var w = s.width
    var h = s.height
    var scale = 1
    for (j in 0 until count) {
        val i = indices[(j.toDouble()*indices.lastIndex/(count-1)).pixel()]
        var image = read(i)
        while (max(image.w, image.h) > 384) image = image.downsample2(this)
        w = image.w
        h = image.h
        scale = image.factor
        // Uint8ClampedArray: ties to even.
        frames.add(i to ByteArray(w*h) { round(image.values[it].toDouble()).toInt().coerceIn(0, 255).toByte() })
    }
    val change = ByteArray(w*h) { i ->
        if (i%4096 == 0) check()
        var lo = 255.0
        var hi = 0.0
        for ((_, gray) in frames) {
            lo = min(lo, gray.gray(i))
            hi = max(hi, gray.gray(i))
        }
        (hi-lo).toInt().toByte()
    }
    val all = mutableListOf<Candidate>()
    for ((i, gray) in frames) {
        check()
        for (p in plateCandidates(gray, w, h, change)) all.add(p.copy(index=i))
    }
    var best: Candidate? = null
    var value = 0.0
    for (p in all) {
        check()
        var support = 0.0
        for (q in all) {
            if (q.index == p.index || abs(q.r-p.r) > p.r*.15 || abs(q.x-p.x) > p.r || abs(q.y-p.y) < p.r/2) continue
            support = max(support, q.score)
        }
        val v = p.score*sqrt(support)
        if (v > value) { best = p; value = v }
    }
    if (best == null) return null
    var image = read(best.index)
    while (image.factor*2 < scale) image = image.downsample2(this)
    val ratio = scale/image.factor
    val outer = outerEllipse(image, best.x*ratio, best.y*ratio, best.r*ratio, best.aspect)
    if (outer.r*image.factor > s.width/2.0 || outer.score == 0.0) return null
    return SuggestedCircle(
        time = s.times[best.index], x = outer.x*image.factor/s.width, y = outer.y*image.factor/s.height,
        radius = outer.r*image.factor/s.width, aspect = min(1.0, outer.aspect)
    )
}

// outerEllipse
private fun Controls.outerEllipse(image: Image, cx: Double, cy: Double, r: Double, aspect: Double): Candidate {
    val w = image.w
    val h = image.h
    val g = Gradients(w, h)
    val limitR = minOf(w/2.0, h/2.0, cy+r/4, h-cy+r/4)
    val reach = ceil(1.1*limitR+r/4)+7
    g.sobelBox(this, (cx-reach).toInt(), (cy-reach).toInt(), (cx+reach).toInt(), (cy+reach).toInt()) {
        image.values[it].toDouble()
    }

    // outerEllipse.perimeter
    fun perimeter(x: Double, y: Double, radius: Double, a: Double): Double {
        if (x-a*radius < 1 || x+a*radius > w-2 || y-radius < 1 || y+radius > h-2) return 0.0
        var total = 0.0
        var arc = 0.0
        var support = 0.0
        for (j in suggestionDirections.indices) {
            val (c, s) = suggestionDirections[j]
            val i = (y+radius*s).pixel()*w+(x+radius*a*c).pixel()
            val gx = g.gx[i].toDouble()
            val gy = g.gy[i].toDouble()
            val dot = gx*c+gy*a*s
            val power = (gx*gx+gy*gy)*(c*c+a*a*s*s)
            val v = if (power < 32*32) 0.0 else (dot/96).coerceIn(-1.0, 1.0)*(dot*dot/power)
            total += abs(v)
            arc += abs(v)
            if (j%8 == 7) { support += min(4.0, arc); arc = 0.0 }
        }
        return (support+total)*radius
    }
    var p = Candidate(cx, cy, r, aspect, 0.0)
    val step = max(1, (r/25).pixel())
    val limit = 2*step
    var a = max(.50, aspect-.16)
    while (a <= min(1.02, aspect+.16)) {
        check()
        var radius = floor(.88*r)
        while (radius <= 1.4*r) {
            for (dy in -limit..limit step step) for (dx in -limit..limit step step) {
                val score = perimeter(cx+dx, cy+dy, radius, a)
                if (score > p.score) p = Candidate(cx+dx, cy+dy, radius, a, score)
            }
            radius += step
        }
        a += .04
    }
    val profile = mutableListOf<Candidate>()
    val stride = max(1, (r/32).pixel())
    var radius = p.r+1
    while (radius <= limitR+stride) {
        var peak = p.copy(score=0.0)
        a = max(CIRCLE_ASPECT_MIN, aspect-.16)
        while (a <= min(1.02, aspect+.16)) {
            check()
            val dx = min(r/4, radius*a-r*aspect+step)
            for (dy in -limit..limit step stride) {
                var x = cx-floor(dx/stride)*stride
                while (x <= cx+dx) {
                    val score = g.rimVotes(x, cy+dy, radius, a, 1).votes
                    if (score > peak.score) peak = Candidate(x, cy+dy, radius, a, score)
                    x += stride
                }
            }
            a += stride/radius
        }
        profile.add(peak)
        radius += stride
    }
    for (i in profile.size-2 downTo 1) {
        check()
        val q = profile[i]
        if (q.score < 2.0/3 || q.score <= profile[i-1].score || q.score < profile[i+1].score) continue
        val width = q.r*min(1.0, q.aspect)
        if (width <= p.r*min(1.0, p.aspect) ||
            profile.subList(0, i).any { it.score > q.score && it.r*min(1.0, it.aspect) >= width }) continue
        val support = g.rimVotes(q.x, q.y, q.r, q.aspect, 2).votes
        val outside = g.rimVotes(q.x, q.y, q.r+max(3, (.08*q.r).pixel()), q.aspect, 2).votes
        if (support > .5 && support >= CIRCLE_SEED_ANCHORED_LOCAL_CONTRAST_MIN*outside) return q
    }
    return p
}
