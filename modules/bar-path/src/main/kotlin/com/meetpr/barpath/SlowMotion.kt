package com.meetpr.barpath

import kotlin.math.*

// motionFloor
internal fun Series.motionFloor() = max(.00075, 4*sigma)

// movingBeforeTurn
internal fun Series.movingBeforeTurn(k: Int, sign: Int, turn: Double, direction: Int = 1, last: Int = Int.MAX_VALUE): Boolean {
    var edge = k
    while (edge > left[k] && edge < right[k] && sign*(t[edge]-turn) > CLOCK_EPS_S) edge -= sign
    val limit = motionFloor()
    var back = 0.0
    var largest = 0.0
    var j = edge-sign
    while (j in left[k]..right[k] && j <= last) {
        val dt = sign*(t[edge]-t[j])
        if (dt > WINDOW_SECONDS+CLOCK_EPS_S) break
        val step = direction*sign*(raw[j+sign]-raw[j])
        val rise = direction*sign*(raw[edge]-raw[j])
        back += max(0.0, -step)
        largest = max(largest, step)
        if (abs(j-edge) >= 3 && dt >= .06-CLOCK_EPS_S && rise > limit && back*4 < rise && largest < .8*rise) return true
        j -= sign
    }
    return false
}

internal class Trend(val slope: Double, val se: Double)

// positionTrend
internal fun positionTrend(t: DoubleArray, y: DoubleArray, first: Int, last: Int, sigma: Double): Trend? {
    val dir = if (first <= last) 1 else -1
    val n = abs(last-first)+1
    var sx = 0.0
    var sy = 0.0
    var xx = 0.0
    var xy = 0.0
    for (j in 0 until n) {
        val i = first+j*dir
        val x = t[i]-t[first]
        val p = y[i]-y[first]
        sx += x
        sy += p
        xx += x*x
        xy += x*p
    }
    val ss = xx-sx*sx/n
    return if (ss > 0) Trend((xy-sx*sy/n)/ss, sigma/sqrt(ss)) else null
}

// slowLead
private fun Series.slowLead(k: Int, sign: Int, main: Turn): Turn? {
    val y = raw
    var first = k
    var last = k-sign
    val on = MIN_SPEED_ON
    while (first > left[k] && first < right[k] && sign*(t[k]-t[first-sign]) < .55-CLOCK_EPS_S &&
        V[first-sign] > -on*DWELL_STILL_RATIO && V[first-sign] < on) first -= sign
    if (first == k) return null
    while (last != first && sign*(t[k]-t[last]) < .03-CLOCK_EPS_S) last -= sign
    if (sign*(last-first) < 6 || sign*(t[last]-t[first]) < .20-CLOCK_EPS_S) return null
    val count = abs(last-first)+1
    val times = DoubleArray(count) { sign*(t[first+sign*it]-t[k]) }
    val positions = DoubleArray(count) { sign*(y[first+sign*it]-y[k]) }
    val fit = fitShoulder(times, positions, "lead") ?: return null
    if (fit.idle < 3 || -fit.turn < .16 || fit.turn-times[0] < .06-CLOCK_EPS_S) return null
    val duration = times.last()-fit.turn
    val speed = 2*fit.a*duration
    val height = y[k]+sign*fit.h
    if (speed > .5*on || duration < .12-CLOCK_EPS_S) return null
    val gain = fit.a*duration*duration
    val noise = max(sigma, sqrt(fit.loss/(count-3)))
    if (noise > .00045 || gain < max(.001, 4*noise)) return null
    var idleMean = 0.0
    var motionMean = 0.0
    for (i in 0 until fit.idle) idleMean += positions[i]/fit.idle
    for (i in fit.idle until count-1) motionMean += positions[i]/(count-1-fit.idle)
    val se = noise*sqrt(1.0/fit.idle+1.0/(count-1-fit.idle))
    if (motionMean-idleMean < max(.00025, 2.5*se) || positions.last()-idleMean < max(.001, 3*noise)) return null
    val fast = sign*(main.t-t[k])
    if (main.mode == "asymmetric" && (if (sign > 0) main.l else main.r) == 0.0 &&
        fast-fit.turn > WINDOW_SECONDS+CLOCK_EPS_S && abs(main.y-height) < .00125) {
        var idle = 0
        while (idle < count && times[idle] < fit.turn-CLOCK_EPS_S) idle++
        var stop = count-1
        while (stop > idle && times[stop] > fast+CLOCK_EPS_S) stop--
        var mid = stop
        while (mid > idle && times[stop]-times[mid] < .06-CLOCK_EPS_S) mid--
        var begin = mid
        while (begin > idle && times[mid]-times[begin] < .06-CLOCK_EPS_S) begin--
        val early = positionTrend(times, positions, begin, mid, noise)
        val late = positionTrend(times, positions, mid, stop, noise)
        val sustained = early != null && late != null && late.slope+1e-9 >= max(early.slope, fit.a*duration)
        if (!sustained) {
            val lastIdle = first+sign*(idle-1)
            var from: Int? = null
            val level = y[k]+sign*positions[stop]
            val rising = movingBeforeTurn(k, sign, main.t)
            var opposite = false
            var valley = Double.POSITIVE_INFINITY
            var w = lastIdle
            while (w in left[k]..right[k]) {
                if (sign*(t[lastIdle]-t[w]) > .40+CLOCK_EPS_S || abs(V[w]) > on*DWELL_STILL_RATIO ||
                    abs(y[w]-height) > .002) break
                valley = min(valley, max(sign*y[w], sign*y[w+sign]))
                if (abs(y[w]-level) > .0006) { from = null; opposite = false }
                else {
                    if (from != null && sign*(y[w]+y[w+sign])*.5-valley > motionFloor() &&
                        min(sign*y[w], sign*y[w+sign])-valley > .0006) opposite = true
                    if (from == null) from = w
                    if (sign*(t[from]-t[w]) >= .06-CLOCK_EPS_S && abs(w-from) >= 2 && (!rising || opposite)) return null
                }
                w -= sign
            }
        }
    }
    if (fit.h+fit.a*fit.turn*fit.turn > maxOf(.00065, 3*noise, .3*gain)) return null
    val trend = positionTrend(times, positions, 0, fit.idle-1, noise) ?: return null
    val spread = times[fit.idle-1]-times[0]
    if (abs(trend.slope) > max(.0005/spread, 3*trend.se)) return null
    val turn = t[k]+sign*fit.turn
    if (movingBeforeTurn(k, sign, turn)) return null
    return Turn(turn, height, "asymmetric")
}

// slowReversal
private fun Series.slowReversal(k: Int, sign: Int): Turn? {
    val y = raw
    var last = k-sign
    var first = last
    val limit = .5*MIN_SPEED_ON
    while (first > left[k] && first < right[k]) {
        val prev = first-sign
        val dt = sign*(t[first]-t[prev])
        val dy = sign*(y[first]-y[prev])
        if (dy <= 0) break
        if (sign*(t[k]-t[prev]) > .40+CLOCK_EPS_S) return null
        if (dy > limit*dt) {
            if (first != last || sign*(t[k]-t[prev]) > .05+CLOCK_EPS_S) return null
            last = prev
        }
        first = prev
    }
    if (abs(last-first) < 4 || sign*(t[last]-t[first]) < WINDOW_SECONDS/2-CLOCK_EPS_S) return null
    var check = last
    while (check != first && sign*(t[k]-t[check]) < .06-CLOCK_EPS_S) check -= sign
    if (sign*(y[check]-y[first]) < max(.001, 6*sigma)) return null
    if (sign*(y[k]-y[last]) <= 0 || sign*(t[k]-t[last]) > .05+CLOCK_EPS_S) return null
    var before = first
    var spread = 0.0
    while (before > left[k] && before < right[k] &&
        (abs(before-first) < 3 || sign*(t[first]-t[before]) < .06-CLOCK_EPS_S)) {
        if (sign*(y[before-sign]-y[before]) <= 0) return null
        before -= sign
        spread = max(spread, abs(y[before]-y[first]))
    }
    if (abs(before-first) < 3 || sign*(t[first]-t[before]) < .06-CLOCK_EPS_S || spread < .001) return null
    return Turn(t[first], y[first], "asymmetric")
}

// smoothStart
internal fun Series.smoothStart(i: Int, sign: Int, initial: Turn, duration: Double): Turn {
    var main = initial
    if (duration < WINDOW_SECONDS+.05) return main
    val y = raw
    val lo = left[i]
    val hi = right[i]
    var k = i
    val on = MIN_SPEED_ON
    val still = on*DWELL_STILL_RATIO
    val radius = WINDOW_SECONDS-.02
    while (k > lo && k < hi && V[k] < on && abs(t[k]-t[i]) < radius-CLOCK_EPS_S) k += sign
    while (k > lo && k < hi && V[k-sign] >= on && abs(t[k]-t[i]) < radius-CLOCK_EPS_S) k -= sign
    if (k <= lo || k >= hi || V[k] < on) return main
    val lead = slowLead(k, sign, main) ?: slowReversal(k, sign)
    if (lead != null && abs(lead.y-main.y) <= .003) return lead
    if (main.mode == "parabola" && sign*(t[k]-main.t) > WINDOW_SECONDS/2) {
        val retry = fitStationaryTurn(k, sign, main, false, true)
        if (retry != null && sign*(retry.t-main.t) > 0 && abs(retry.y-main.y) < .003 &&
            !movingBeforeTurn(k, sign, retry.t)) main = retry
    }
    var before = k
    while (before > lo && before < hi && abs(t[before-sign]-t[k]) <= radius+CLOCK_EPS_S &&
        V[before-sign] <= on && V[before-sign] >= -still) before -= sign
    if (abs(k-before) < 3) return main
    val boundary = main.boundary(sign > 0)
    var early: Early? = null
    val narrow = min(.20, .135*max(1.0, duration))
    val wide = min(.40, .5*duration-abs(t[k]-boundary))

    // smoothStart.evaluate
    fun evaluate(span: Double, extended: Boolean): Turn? {
        var last = k
        while (last > lo && last < hi && sign*(t[last+sign]-t[k]) <= span+CLOCK_EPS_S && V[last+sign] > 0) last += sign
        if (last <= lo || last >= hi || abs(last-k) < 3) return null
        val after = last+sign
        if (sign*(t[after]-t[last]) > .05+CLOCK_EPS_S || V[after] < 0) return null
        val times = DoubleArray(abs(last-before)) { sign*(t[before+sign*(it+1)]-t[k]) }
        val positions = DoubleArray(times.size) { sign*(y[before+sign*(it+1)]-y[k]) }
        val quad = fitShoulder(times, positions, "ordinary") ?: return null
        if (!extended) early = Early(times.size, quad.loss)
        if (extended && times.size == early?.count) return null
        val ramp = fitShoulder(times, positions, "smooth") ?: return null
        if (!supportsShoulder(times, positions, quad, ramp, if (extended) early else null)) return null
        val turn = t[k]+sign*ramp.turn
        val extend = sign*(boundary-turn)
        if (!(extend > 0 && extend <= WINDOW_SECONDS/2)) return null
        if (sign*(turn-t[before]) < .065-CLOCK_EPS_S || sign*(t[last]-turn) < .10-CLOCK_EPS_S) return null
        var idleSS = 0.0
        for (j in 0 until ramp.idle) {
            val offset = positions[j]-ramp.h
            idleSS += offset*offset
        }
        if (idleSS > ramp.idle*1e-6 || movingBeforeTurn(k, sign, turn)) return null
        val a = ramp.a
        val b = ramp.b
        val dt = sign*(t[after]-turn)
        val z = b*dt
        val peak = if (b > 0) min((3-sqrt(3.0))/(6*b), dt) else dt
        val accel = 6*a*peak*(1-b*peak)*(1-2*b*peak)
        if (z > .8 || 3*a*dt*dt*(1-z)*(1-z) < on || accel > ACCEL_LIMIT) return null
        val height = y[k]+sign*ramp.h
        val disp = ramp.displacement(dt)
        val noise = 2*max(.00125, 2*sigma)
        if (disp < .005 || abs(y[before]-height) > noise ||
            abs(sign*(y[after]-height)-disp) > v8Hypot(noise, .2*disp)) return null
        return Turn(turn, height, "asymmetric")
    }
    evaluate(narrow, false)?.let { return it }
    return if (early != null && wide > narrow) evaluate(wide, true) ?: main else main
}
