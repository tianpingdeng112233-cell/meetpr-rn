package com.meetpr.barpath

import kotlin.math.*

internal data class Run(val dir: Int, val i0: Int, val i1: Int, val beforeRack: Boolean = false)

// buildRuns
internal fun Series.buildRuns(): MutableList<Run> {
    val runs = mutableListOf<Run>()
    var state = 0
    var start = 0
    for (i in V.indices) {
        if (i%256 == 0) controls.check()
        val next = when {
            state == 0 && V[i] <= -vOn -> -1
            state == 0 && V[i] >= vOn -> 1
            state == -1 && V[i] > -vOff || state == 1 && V[i] < vOff -> 0
            else -> state
        }
        if (next != state) {
            if (i > start) runs.add(Run(state, start, i-1))
            state = next
            start = i
        }
    }
    runs.add(Run(state, start, n-1))
    return runs
}

// observedPause
private fun Series.observedPause(r: Run, dir: Int): Double? {
    val a = r.i0
    val b = r.i1
    val mid = (t[a]+t[b])/2
    if (b-a < 4 || b+1 > right[a] || a-1 < left[a]) return null
    var lo = a
    var hi = b
    while (lo < b && t[lo]-t[a] < .025) lo++
    while (hi > a && t[b]-t[hi] < .025) hi--
    if (hi-lo < 3 || t[hi]-t[lo] < .10) return null
    val range = raw[argExtreme(raw, lo, hi, true)]-raw[argExtreme(raw, lo, hi, false)]
    if (range > (3*sigma).coerceIn(.0002, .0006)) return null

    // observedPause.edge
    fun edge(i: Int, step: Int): Double? {
        val start = nearestTimeIndex(i, mid)
        var k = start
        while (k in left[a]..right[a] && step*(t[k]-t[i]) <= .15) k += step
        k -= step
        val count = abs(k-start)+1
        if (count < 6 || missingBetween(t[min(start, k)], t[max(start, k)])) return null
        val times = DoubleArray(count) { step*(t[start+it*step]-t[i]) }
        val positions = DoubleArray(count) { dir*step*(raw[start+it*step]-raw[start]) }
        val fit = fitShoulder(times, positions, "ordinary") ?: return null
        if (abs(fit.turn) > .06 || fit.loss > count*StrictMath.pow(max(.0003, 2*sigma), 2.0)) return null
        return t[i]+step*fit.turn
    }
    val start = edge(a, -1) ?: return null
    return (edge(b, 1) ?: return null)-start
}

// mergeSameDirection
internal fun Series.mergeSameDirection(runs: MutableList<Run>) {
    var changed = true
    while (changed) {
        controls.check()
        changed = false
        for (k in 1 until runs.lastIndex) {
            if (k%128 == 0) controls.check()
            val r = runs[k]
            if (r.dir != 0) continue
            val prev = runs[k-1]
            val next = runs[k+1]
            if (prev.dir == 0 || prev.dir != next.dir) continue
            var dur = t[r.i1]-t[r.i0]
            val disp = abs(Y[r.i1]-Y[r.i0])
            if (abs(dur-T_MERGE) <= .065 && disp < D_MERGE && right[prev.i1] >= next.i0 &&
                t[r.i0]-t[prev.i1] <= .10 && t[next.i0]-t[r.i1] <= .10 && !missingBetween(t[prev.i1], t[next.i0])) {
                observedPause(r, prev.dir)?.let {
                    if (it < T_MERGE-.0025) dur = it
                    else if (it >= T_MERGE-.002) dur = max(T_MERGE, it)
                }
            }
            if (dur < T_MERGE && disp < D_MERGE) {
                runs[k-1] = Run(prev.dir, prev.i0, next.i1)
                runs.subList(k, k+2).clear()
                changed = true
                break
            }
        }
    }
}

// snapIndex
internal fun Series.snapIndex(i: Int, wantMax: Boolean): Int {
    val tol = max(2*sigma, 1e-12)
    var a = i
    var b = i
    while (a > 0 && t[i]-t[a-1] <= SNAP_WINDOW_S+CLOCK_EPS_S) a--
    while (b < n-1 && t[b+1]-t[i] <= SNAP_WINDOW_S+CLOCK_EPS_S) b++
    val best = Y[argExtreme(Y, a, b, wantMax)]
    var pick = i
    var dist = Int.MAX_VALUE
    for (j in a..b) {
        if (if (wantMax) Y[j] < best-tol else Y[j] > best+tol) continue
        val d = abs(j-i)
        if (d < dist) { dist = d; pick = j }
    }
    return pick
}

// findHomeLevel
internal fun Series.findHomeLevel(): Double {
    val lo = Y.min()
    val range = Y.max()-lo
    if (range <= 1e-9) return lo
    val points = mutableListOf<Pair<Double, Double>>()
    for (i in t.indices) {
        if (i%256 == 0) controls.check()
        var dt = 0.0
        if (left[i] < i) dt += t[i]-t[i-1]
        if (right[i] > i) dt += t[i+1]-t[i]
        if (dt > 0) points.add(Y[i] to dt/2)
    }
    if (points.isEmpty()) return Y[0]
    points.sortWith { a, b -> (a.first-b.first).sign.toInt() }
    val width = min(range/4, maxOf(D_MERGE, 2*max(2*sigma, .005), range/100))
    var start = 0
    var total = 0.0
    var sum = 0.0
    var best = 0.0
    var home = lo
    for ((y, w) in points) {
        total += w
        sum += y*w
        while (y-points[start].first > width+1e-12) {
            val drop = points[start++]
            total -= drop.second
            sum -= drop.first*drop.second
        }
        if (total > best+1e-12) { best = total; home = sum/total }
    }
    return home
}

// roundTripHome
internal fun Series.roundTripHome(runs: List<Run>): Double? {
    if (incompleteRaw || right[0] != n-1 || gaps.times.isNotEmpty() || gaps.holes.isNotEmpty()) return null
    val (a, b) = runs
    if (a.dir != -b.dir || a.i1 > b.i0 || abs(Y[a.i1]-Y[b.i0]) > D_MERGE ||
        abs(Y[a.i1]-Y[a.i0]) < ROM_MIN_M || abs(Y[b.i1]-Y[b.i0]) < ROM_MIN_M) return null
    var turn = a.i1
    for (j in a.i1+1..b.i0) if (a.dir*(raw[j]-raw[turn]) > 0) turn = j
    if (abs(raw[turn]-Y[a.i1]) > D_MERGE || abs(raw[turn]-Y[b.i0]) > D_MERGE) return null
    var low = Double.POSITIVE_INFINITY
    var high = -low
    val still = MIN_SPEED_ON*DWELL_STILL_RATIO
    var rested = false
    for (j in a.i1..b.i0) {
        if (abs(V[j]) > still) continue
        if (abs(raw[j]-raw[turn]) > .005) return null
        rested = true
    }
    if (!rested) return null
    for (sign in listOf(1, -1)) {
        val edge = if (sign == 1) 0 else n-1
        val stop = if (sign == 1) a.i0 else b.i1
        var supported = false
        var furthest = Double.NEGATIVE_INFINITY
        var i = edge
        while (true) {
            if (i%256 == 0) controls.check()
            val pos = a.dir*raw[i]
            if (!pos.isFinite() || furthest-pos > .005) return null
            furthest = max(furthest, pos)
            if (!supported) {
                if (i == stop || abs(V[i]) > still) return null
                low = min(low, raw[i])
                high = max(high, raw[i])
                supported = abs(i-edge) >= 4 && sign*(t[i]-t[edge]) >= WINDOW_SECONDS-CLOCK_EPS_S
            }
            if (i == turn) break
            i += sign
        }
        if (!supported || high-low > .005) return null
    }
    val level = (low+high)/2
    if (abs(Y[a.i0]-level) > D_MERGE || abs(Y[b.i1]-level) > D_MERGE) return null
    return level
}
