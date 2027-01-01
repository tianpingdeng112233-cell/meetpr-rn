package com.meetpr.barpath

import kotlin.math.*

// isRackShift
private fun Series.isRackShift(peak: Int, stop: Int, span: Double, rise: Double, drop: Double): Boolean {
    val shift = abs(X[stop]-X[peak])
    if (!(drop >= .5*rise && rise > .005 && rise < .25*span && shift > max(.2*span, 1.5*rise))) return false
    var length = 0.0
    for (k in peak until stop) length += abs(X[k+1]-X[k])
    return shift >= .8*length
}

// continuedFinish
internal fun Series.continuedFinish(index: Int, main: Turn, bottom: Turn, ecc: Run?): Turn {
    val y = raw
    val lo = left[index]
    val hi = right[index]
    val at = main.boundary(false)
    val i = nearestTimeIndex(index, at)
    if (i <= lo || i >= hi || abs(t[i]-at) > .05) return main
    val anchor = min(index, i)
    var begin = anchor
    var end = anchor
    while (begin > lo && t[anchor]-t[begin-1] <= .07) begin--
    while (end < hi && t[end+1]-t[anchor] <= 2*T_MERGE+.04) end++
    val peak = argExtreme(y, begin, end, true)
    if (peak == hi || peak-begin < 4 || t[peak]-at < -.25) return main
    val tol = max(.0015, 4*sigma)
    var trough = peak
    var p = peak
    for (k in peak-1 downTo lo+1) {
        if (t[peak]-t[k] > 2*T_MERGE+.015) break
        if (y[k] < y[trough]) trough = k
        if (y[k] >= y[k-1] && y[k] > y[k+1] && y[k]-y[trough] >= tol) { p = k; break }
    }
    if (p == peak || t[peak]-t[p] < .12 || t[trough]-t[p] > T_MERGE ||
        t[p]-at > .07 || (main.mode != "quiet" && at-t[p] > .07)) return main
    val gain = y[peak]-y[p]
    val drop = y[p]-y[trough]
    if (gain <= max(.005, 6*sigma) || gain > D_MERGE || drop > D_MERGE ||
        missingBetween(t[p], t[peak]) || !continuousTurn(p, peak)) return main
    if (ecc != null && ecc.i0 < index) {
        var early = peak
        while (early < hi && t[early+1]-t[peak] <= T_MERGE) early++
        var stop = early
        while (stop < hi && t[stop+1]-t[peak] <= 2*T_MERGE) stop++
        if (abs(X[early]-X[p]) > D_MERGE && !missingBetween(t[p], t[stop]) &&
            isRackShift(p, stop, y[peak]-bottom.y, gain, y[peak]-y[stop])) {
            val prior = measuredTurn(p, -1) ?: return main
            return Turn(prior.t, prior.y, "asymmetric")
        }
    }
    var variation = 0.0
    for (j in p+1..peak) {
        if (abs(X[j]-X[p]) > D_MERGE) return main
        if (j > trough) variation += abs(y[j]-y[j-1])
    }
    if (variation > 1.5*(gain+drop)) return main
    var check = peak
    while (check < hi && t[check]-t[peak] < .12) check++
    if (check-peak < 2 || y[peak]-y[check] < tol || abs(X[check]-X[p]) > D_MERGE) return main
    val turn = measuredTurn(peak, -1) ?: return main
    if (turn.t <= t[trough] || turn.t >= t[hi] || abs(turn.t-t[peak]) > .055 ||
        turn.y-y[p] < .005 || abs(turn.y-y[peak]) > tol) return main
    return Turn(turn.t, turn.y, "asymmetric")
}

// observedRackTurn
private fun Series.observedRackTurn(edge: Int, index: Int, at: Double): Boolean {
    val half = WINDOW_SECONDS/2
    val lo = left[index]
    var first = nearestTimeIndex(index, at)
    while (first > lo && t[first-1] >= at-half) first--
    for (i in first until edge) {
        controls.check()
        if (t[i] > at+half) break
        if (i <= lo || raw[i] < raw[i-1] || raw[i] <= raw[i+1] || abs(V[i]) > vOff) continue
        var j = i
        var low = i
        while (j < edge && t[j+1]-t[i] <= half && abs(V[j+1]) <= vOff) {
            j++
            if (j%64 == 0) controls.check()
            if (raw[j] < raw[low]) low = j
        }
        if (t[j]-t[i] < RACK_STOP_S || low-i < 2 || Y[low] >= Y[i] || raw[i]-raw[low] <= motionFloor()) continue
        var length = 0.0
        for (k in i+1..edge) {
            if (k%64 == 0) controls.check()
            if (t[k]-t[i] > 2*T_MERGE) break
            length += abs(X[k]-X[k-1])
            val shift = abs(X[k]-X[i])
            if (k >= j && shift > D_MERGE && shift >= .8*length && !missingBetween(t[i], t[k])) return true
        }
    }
    return false
}

// observedEdge
internal fun Series.observedEdge(edge: Int, index: Int, at: Double, level: Double, sign: Int, slow: Boolean): Boolean {
    if (slow) {
        if (sign < 0 && observedRackTurn(edge, index, at)) return true
        val band = max(.0015, 3*sigma)
        var furthest = Double.NEGATIVE_INFINITY
        var peak = index
        var k = index
        while (k != edge-sign) {
            if (k%64 == 0) controls.check()
            val beyond = sign*(level-Y[k])
            if (beyond < furthest-band) break
            if (sign < 0 && furthest-beyond > motionFloor() && movingBeforeTurn(peak, -1, t[peak], -1, k)) break
            if (beyond > furthest) peak = k
            if (beyond > band) return false
            furthest = max(furthest, beyond)
            k -= sign
        }
    }
    val boundary = if (sign > 0) right[edge] else left[edge]
    val width = WINDOW_SECONDS/3
    var history = false
    var reverse = 0.0
    if (edge != boundary && sign*(at-t[edge+sign]) > CLOCK_EPS_S &&
        sign*(at-t[edge]) <= WINDOW_SECONDS+width+CLOCK_EPS_S) {
        var last = edge+sign
        while (last != boundary && sign*(t[last+sign]-at) <= CLOCK_EPS_S) last += sign
        reverse = sign*(raw[edge]-raw[last])
        val span = sign*(t[last]-t[edge])
        if (abs(last-edge) >= 2 && span >= .06-CLOCK_EPS_S) {
            history = true
            val trend = positionTrend(t, raw, edge, last, sigma)
            if (trend != null && trend.slope > max(.0001/span, 2*trend.se)) return false
        }
    }
    if ((t[index]-t[edge])*sign > WINDOW_SECONDS+CLOCK_EPS_S) return true
    var near = 0.0
    var far = 0.0
    var a = 0
    var b = 0
    var spread = 0.0
    var covered = 0.0
    var active = false
    var j = edge
    while (j != boundary) {
        val dt = (t[j]-t[edge])*sign
        if (dt >= 2*width-CLOCK_EPS_S) break
        if (V[j] >= vOn) active = true
        if (covered < width/3-CLOCK_EPS_S) {
            spread = max(spread, abs(raw[j]-raw[edge]))
            covered = dt
        }
        if (dt < width-CLOCK_EPS_S) { near += raw[j]; a++ } else { far += raw[j]; b++ }
        j += sign
    }
    if (a < 2 || b < 2) return true
    near /= a
    far /= b
    val tol = max(.00075, 2*sigma)
    if ((far-near)*sign <= tol) return true
    if (!history && sigma >= .0001 && reverse <= 2*sigma) return false
    if (spread < .0001) return true
    if ((level-near)*sign > tol) return false
    return (at-t[edge])*sign > width+CLOCK_EPS_S || active && V[edge] <= 0
}

// lockBeforeExit
internal fun Series.lockBeforeExit(ecc: Run, con: Run): Run? {
    val hi = right[con.i0]
    if (hi >= con.i1 || gaps.exits.none { it > t[hi] && it < t[hi+1] }) return null
    var start = ecc.i0
    while (start > left[ecc.i0] && t[ecc.i0]-t[start-1] <= .75) start--
    val departure = Y[argExtreme(Y, start, ecc.i0, true)]
    for (i in hi-1 downTo con.i0+1) {
        if (t[hi]-t[i] > .75) break
        if (V[i] > vOff || V[i-1] <= vOff || abs(Y[i]-departure) > D_MERGE) continue
        var j = i
        while (j < hi && V[j+1] <= vOff) j++
        val peak = argExtreme(Y, i-1, j, true)
        if (t[j]-t[i] < RACK_STOP_S || Y[peak]-Y[j] < max(.005, 3*sigma)) continue
        val shift = abs(X[hi]-X[peak])
        val rise = Y[hi]-Y[peak]
        if (rise <= 0 || shift <= max(2*D_MERGE, 1.5*rise)) continue
        var path = 0.0
        for (k in peak until hi) path += abs(X[k+1]-X[k])
        if (shift >= .8*path) return Run(1, con.i0, peak, true)
    }
    return null
}

// beforeRack
internal fun Series.beforeRack(con: Run, home: Double): Run {
    val end = con.i1
    val span = Y[end]-Y[con.i0]
    if (span <= 0 || Y[end] <= home) return con
    var stop = end
    while (stop < n-1 && t[stop+1]-t[end] <= .30) stop++
    val drop = Y[end]-Y[stop]
    var first = end
    while (first > con.i0 && t[end]-t[first-1] <= .75) first--
    if (missingBetween(t[first], t[stop])) return con
    for (i in first+1 until end) {
        if (Y[i] < home-D_MERGE || t[end]-t[i] < .15 || V[i] > vOff || V[i-1] <= vOff) continue
        var j = i
        while (j < end && t[j+1]-t[i] <= .15 && V[j+1] <= vOff) j++
        if (t[j]-t[i] < RACK_STOP_S) continue
        val peak = argExtreme(Y, i-1, j, true)
        if (isRackShift(peak, stop, span, Y[end]-Y[peak], drop)) return Run(1, con.i0, peak, true)
    }
    return con
}
