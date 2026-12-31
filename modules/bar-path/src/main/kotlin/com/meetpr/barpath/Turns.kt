package com.meetpr.barpath

import kotlin.math.*

internal data class Turn(
    val t: Double, val y: Double, val mode: String = "raw", val t0: Double = t, val t1: Double = t,
    val loss: Double = 0.0, val l: Double? = null, val r: Double? = null
) {
    // turnBoundaryTime
    fun boundary(start: Boolean) = if (start) t1 else t0
}

// argExtreme
internal fun argExtreme(y: DoubleArray, a: Int, b: Int, wantMax: Boolean): Int {
    var best = a
    for (i in a+1..b) if (if (wantMax) y[i] > y[best] else y[i] < y[best]) best = i
    return best
}

// nearestTimeIndex
internal fun Series.nearestTimeIndex(start: Int, time: Double): Int {
    var i = start
    while (i > 0 && abs(t[i-1]-time) < abs(t[i]-time)) i--
    while (i+1 < n && abs(t[i+1]-time) < abs(t[i]-time)) i++
    return i
}

// refineExtremum
private fun Series.refineExtremum(y: DoubleArray, i: Int, wantMax: Boolean, span: Double, bounded: Boolean): Turn {
    val lo = if (bounded) left[i] else 0
    val hi = if (bounded) right[i] else n-1
    var a = i
    var b = i
    while (a > lo && t[i]-t[a-1] <= span+CLOCK_EPS_S) a--
    while (b < hi && t[b+1]-t[i] <= span+CLOCK_EPS_S) b++
    val m = b-a+1
    val fallback = Turn(t[i], y[i])
    if (m < 4) return fallback
    var s1 = 0.0
    var s2 = 0.0
    var s3 = 0.0
    var s4 = 0.0
    var b0 = 0.0
    var b1 = 0.0
    var b2 = 0.0
    for (k in a..b) {
        val x = (t[k]-t[i])/span
        val x2 = x*x
        s1 += x
        s2 += x2
        s3 += x2*x
        s4 += x2*x2
        b0 += y[k]
        b1 += x*y[k]
        b2 += x2*y[k]
    }
    val inv = invertSquare(doubleArrayOf(m.toDouble(), s1, s2, s1, s2, s3, s2, s3, s4), 3) ?: return fallback
    val c0 = inv[0]*b0+inv[1]*b1+inv[2]*b2
    val c1 = inv[3]*b0+inv[4]*b1+inv[5]*b2
    val c2 = inv[6]*b0+inv[7]*b1+inv[8]*b2
    var ss = 0.0
    for (k in a..b) {
        val x = (t[k]-t[i])/span
        val r = y[k]-(c0+c1*x+c2*x*x)
        ss += r*r
    }
    val sig = sqrt(ss/max(1, m-3))
    val xs = -c1/(2*c2)
    if ((if (wantMax) c2 < 0 else c2 > 0) && abs(xs) <= 1 && abs(c2) >= 3*sig) {
        val ys = c0+c1*xs+c2*xs*xs
        if (ys.isFinite()) return Turn(t[i]+xs*span, ys, "parabola")
    }
    a = i
    b = i
    while (a > lo && t[i]-t[a-1] <= .5 && abs(y[a-1]-y[i]) <= 4*sig) a--
    while (b < hi && t[b+1]-t[i] <= .5 && abs(y[b+1]-y[i]) <= 4*sig) b++
    return if (b > a) Turn(t[i], median(y.copyOfRange(a, b+1)), "plateau", t[a], t[b]) else fallback
}

// estimateTurnLevel
internal fun Series.estimateTurnLevel(i: Int, wantMax: Boolean): Turn {
    val refined = refineExtremum(Y, i, wantMax, .12, true)
    if (abs(V[i]) > vOn) return refined
    var a = i
    var b = i
    var miss = 0
    while (a > left[i] && t[i]-t[a-1] <= 2+CLOCK_EPS_S) {
        if (abs(V[a-1]) <= vOn) miss = 0 else if (++miss > 2) break
        a--
    }
    a += min(miss, 2)
    miss = 0
    while (b < right[i] && t[b+1]-t[i] <= 2+CLOCK_EPS_S) {
        if (abs(V[b+1]) <= vOn) miss = 0 else if (++miss > 2) break
        b++
    }
    b -= min(miss, 2)
    if (b <= a || t[b]-t[a] < .15) return refined
    val buf = Y.copyOfRange(a, b+1)
    val level = median(buf)
    if (refined.mode == "parabola" && buf.count { abs(it-level) <= max(3*sigma, .0005) }.toDouble()/buf.size < .65)
        return refined
    val tol = max(1.5*sigma, .0005)
    var qa = a
    var qb = b
    while (qa < b && abs(Y[qa]-level) > tol) qa++
    while (qb > a && abs(Y[qb]-level) > tol) qb--
    if (qb < qa) { qa = a; qb = b }
    return Turn(t[i], level, "quiet", t[qa], t[qb])
}

// firstEquivalentPeak
internal fun Series.firstEquivalentPeak(first: Int, peak: Int): Pair<Int, Boolean> {
    val tol = (3*sigma).coerceIn(.005, D_MERGE/2)
    var trough = Y[peak]
    var minV = 0.0
    for (j in peak-1 downTo first+1) {
        if (t[peak]-t[j] > .5) break
        trough = min(trough, Y[j])
        minV = min(minV, V[j])
        if (Y[j] >= Y[j-1] && Y[j] > Y[j+1] && Y[j]-trough >= max(.003, 3*sigma) && minV < -vOff) {
            val rise = Y[peak]-Y[j]
            return (if (rise < tol && rise < Y[j]-trough) j else peak) to true
        }
    }
    return peak to false
}

// measuredTurn
internal fun Series.measuredTurn(i: Int, sign: Int): Turn? {
    val span = maxOf(.067, t[min(i+2, n-1)]-t[i], t[i]-t[max(i-2, 0)])+1e-6
    if (span > WINDOW_SECONDS/2 || missingBetween(t[i]-2*span, t[i]+2*span)) return null
    var a = i
    var b = i
    while (a > 0 && t[i]-t[a-1] <= span) a--
    while (b < n-1 && t[b+1]-t[i] <= span) b++
    val j = argExtreme(raw, a, b, sign < 0)
    val alt = refineExtremum(raw, j, sign < 0, span, false)
    return if (alt.mode == "parabola") alt else Turn(t[j], raw[j])
}

// continuousTurn
internal fun Series.continuousTurn(a: Int, b: Int): Boolean {
    val tol = max(.0006, 3*sigma)
    for (j in a until b) {
        if (j%32 == 0) controls.check()
        if (t[j+1]-t[j] > .10+1e-9) return false
        var lo = raw[j]
        var hi = lo
        for (k in j+1..b) {
            lo = min(lo, raw[k])
            hi = max(hi, raw[k])
            if (hi-lo > tol) break
            val begin = if (j > a) (t[j-1]+t[j])/2 else t[j]
            val end = if (k < b) (t[k]+t[k+1])/2 else t[k]
            if (end-begin >= T_MERGE-1e-9) return false
        }
    }
    return true
}

// pairedBottom
internal fun Series.pairedBottom(ecc: Run?, i: Int, main: Turn): Turn {
    if (ecc == null || ecc.i0 >= i || t[ecc.i1] > t[i]+SNAP_WINDOW_S) return main
    val at = main.boundary(true)
    val y = raw
    if (ecc.i1 < left[i] || at-t[ecc.i1] > 2*T_MERGE) return main
    var first = min(ecc.i1, i)
    while (first > left[i] && t[first-1] >= t[min(ecc.i1, i)]-.1) first--
    val b = argExtreme(Y, first, i, false)
    if (b == first || b == left[i] || at-t[b] < .05 || at-t[b] > 2*T_MERGE) return main
    val minRise = max(.0015, 4*sigma)
    val turn = measuredTurn(b, 1) ?: return main
    if (at-turn.t < .05 || main.y-turn.y < max(.003, minRise) || main.y-turn.y > D_MERGE) return main
    var pre = b
    var post = b
    while (pre > left[i] && t[pre] > turn.t-.09) pre--
    while (post < right[i] && t[post] < turn.t+.09) post++
    if (y[pre]-turn.y < minRise || y[post]-turn.y < .5*minRise) return main
    val end = nearestTimeIndex(i, at)
    if (end > right[i] || missingBetween(t[pre], t[end])) return main
    var check = end
    while (check > b && at-t[check] < .06) check--
    if (check-b < 3 || t[check]-t[b] < .09) return main
    var extent = 0.0
    var length = 0.0
    var high = b
    var last = b
    for (j in b+1..check) {
        val dz = y[j]-turn.y
        if (dz > D_MERGE || dz < -minRise) return main
        if (j == check || abs(y[j]-y[last]) > 3*sigma) { length += abs(y[j]-y[last]); last = j }
        if (dz > extent) { high = j; extent = dz }
    }
    if (extent < max(.005, 6*sigma) || at-t[high] > T_MERGE ||
        length > extent*1.75 || !continuousTurn(b, end)) return main
    var limit = end
    while (limit < right[i] && t[limit+1]-at <= .067 && y[limit+1] <= y[high] && t[limit+1]-t[limit] <= .1) limit++
    val valley = argExtreme(y, high, limit, false)
    if (y[high]-y[valley] <= max(.0006, 5*sigma) || y[valley] < turn.y-minRise ||
        missingBetween(t[high], t[valley])) return main
    return Turn(turn.t, turn.y, "asymmetric")
}
