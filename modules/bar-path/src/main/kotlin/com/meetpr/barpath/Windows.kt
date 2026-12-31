package com.meetpr.barpath

import kotlin.math.*

internal class Edge(val t: Double, val y: Double)
internal class Phase(val iBot: Int, val iTop: Int, val start: Edge, val end: Edge) {
    val rom = end.y-start.y
    val duration = end.t-start.t
    val mean = rom/duration
}

// travelAsymmetry
internal fun travelAsymmetry(a: Double, b: Double) = abs(a-b)/max(a, b)

// eccentricEdge
private fun Series.eccentricEdge(turn: Turn, i: Int, time: Double, dir: Int): Double {
    if (turn.mode != "quiet" || dir*(t[i]-time) <= 0) return time
    val start = nearestTimeIndex(i, time)
    var j = start
    val tol = (1.5*sigma).coerceIn(.0005, .001)
    while (j in left[i]..right[i] && abs(t[j]-time) <= WINDOW_SECONDS/2 && abs(raw[j]-turn.y) <= tol) j += dir
    if (j !in left[i]..right[i] || abs(j-start) < 2 || dir*(j-i) <= 0 ||
        dir*(turn.y-raw[j]) <= tol || missingBetween(t[min(start, j)], t[max(start, j)])) return time
    return t[j-dir]
}

internal class Eccentric(val start: Double, val end: Double, val rom: Double)

// computeRepMetrics: eccentric phase
internal fun Series.eccentric(ecc: Run, con: Run, phase: Phase): Eccentric? {
    val top = argExtreme(Y, ecc.i0, ecc.i1, true)
    val bot = argExtreme(Y, ecc.i0, ecc.i1, false)
    if (bot <= top) return null
    val reb = estimateTurnLevel(bot, false)
    val ret = estimateTurnLevel(top, true)
    var rom = ret.y-reb.y
    var a = ret.boundary(true)
    var b = reb.boundary(false)
    if (b-a in T_PHASE_MIN..T_PHASE_MAX) {
        val early = eccentricEdge(ret, top, a, 1)
        val late = eccentricEdge(reb, bot, b, -1)
        if (late-early >= T_PHASE_MIN) { a = early; b = late }
        if (ecc.i0 < con.i0 && b > phase.start.t) { b = phase.start.t; rom = ret.y-phase.start.y }
        if (ecc.i0 > con.i0 && a < phase.end.t) { a = phase.end.t; rom = phase.end.y-reb.y }
        if (b-a < T_PHASE_MIN) return null
    }
    return if (b > a && rom > 0) Eccentric(a, b, rom) else null
}

// lockoutTail
internal fun Series.lockoutTail(phase: Phase, eccentric: Double, peak: Double): Int? {
    val ta = phase.start.t
    val tb = phase.end.t
    val bottom = phase.start.y
    val top = phase.end.y
    val last = phase.iTop
    if (missingBetween(ta, tb)) return null
    val limit = max(vOff, peak*LOCKOUT_PEAK_RATIO)
    val noise = max(.0015, 3*sigma)
    for (i in phase.iBot+1 until last) {
        if (i%64 == 0) controls.check()
        if (t[i] >= tb) break
        val rise = Y[i]-bottom
        val extra = top-Y[i]
        if (t[i] <= ta || rise < eccentric*LOCKOUT_RETURN_RATIO || V[i-1] < limit || V[i] >= limit ||
            extra > (top-bottom)*LOCKOUT_TRAVEL_RATIO || extra/(tb-t[i]) > LOCKOUT_MEAN_RATIO*rise/(t[i]-ta)) continue
        var j = i
        var high = raw[i]
        while (j < last && t[j]-t[i] < WINDOW_SECONDS/2-CLOCK_EPS_S) j++
        if (t[j] >= tb || top-Y[j] <= noise) continue
        val deceleration = (V[i-1]-V[i])/(t[i]-t[i-1])
        var continued = V[i] > 0 && deceleration*(t[j]-t[i]) > V[i]
        for (k in i+1..last) {
            if (t[k] > tb) break
            high = max(high, raw[k])
            if (high-raw[k] > noise) { continued = false; break }
            if (V[k] > 0 && V[k] >= V[k-1]) continued = true
        }
        if (continued) return i
    }
    return null
}

// pullWindow
internal fun Series.pullWindow(phase: Phase, drop: Double?): Phase? {
    val start = phase.start
    val end = phase.end
    var first = phase.iBot
    var last = phase.iTop
    val half = WINDOW_SECONDS/2
    while (first > 0 && t[first-1] >= start.t) first--
    while (last+1 < n && t[last+1] <= end.t) last++
    while (first < last && t[first] < start.t) first++
    if (t[last]-end.t <= half || missingBetween(end.t, t[last])) while (last > first && t[last] > end.t) last--
    if (last <= first) return null
    var ss = 0.0
    for (k in first+1..last) {
        val measured = (raw[k]-raw[k-1])/(t[k]-t[k-1])
        val residual = measured-(V[k]+V[k-1])/2
        ss += residual*residual
    }
    val variance = ss/(last-first)
    val weight = 1/(1+variance/(PULL_NOISE_MPS*PULL_NOISE_MPS))
    val speed = DoubleArray(last-first+1)
    var l = first
    var r = first
    for (i in first..last) {
        if (i%128 == 0) controls.check()
        while (l < i && t[i]-t[l] > half+CLOCK_EPS_S) l++
        while (r < last && t[r+1]-t[i] <= half+CLOCK_EPS_S) r++
        val span = t[r]-t[l]
        var slope = if (span > 0) (Y[r]-Y[l])/span else V[i]
        if (span > 0 && t[last]-t[first] >= 2*half) {
            val center = min(max(t[i], t[first]+half), t[last]-half)
            val shift = center-(t[l]+t[r])/2
            slope += weight*shift*(V[r]-V[l])/span
        }
        speed[i-first] = slope
    }
    val peak = argExtreme(V, first, last, true)
    if (speed[peak-first] <= V_PULL) return null
    var lo = peak
    var hi = peak
    while (lo > first && speed[lo-1-first] > V_PULL) lo--
    while (hi < last && speed[hi+1-first] > V_PULL) hi++
    val reliable = drop != null && drop > 0 && travelAsymmetry(drop, end.y-start.y) <= ECC_ASYMMETRY
    val floor = if (reliable) end.y-drop else start.y
    val band = max(D_MERGE, 3*sigma)
    var i = lo-1
    while (i >= first) {
        if (speed[i-first] > V_PULL && Y[i] > floor+band) {
            if (!reliable) return null
            lo = i
            while (lo > first && speed[lo-1-first] > V_PULL) lo--
            i = lo
        }
        i--
    }
    i = hi+1
    while (i <= last) {
        if (speed[i-first] > V_PULL && Y[i] < end.y-band) {
            if (!reliable) return null
            hi = i
            while (hi < last && speed[hi+1-first] > V_PULL) hi++
            i = hi
        }
        i++
    }
    // pullWindow.edge
    fun edge(a: Int, b: Int): Edge {
        val u = (speed[a-first]-V_PULL)/(speed[a-first]-speed[b-first])
        return Edge(t[a]+u*(t[b]-t[a]), Y[a]+u*(Y[b]-Y[a]))
    }
    val on = if (lo == first) start else edge(lo, lo-1)
    val off = if (hi == last) end else edge(hi, hi+1)
    if (off.y-on.y < ROM_MIN_M || off.t-on.t < T_PHASE_MIN) return null
    return Phase(lo, hi, on, off)
}

// firstSustainedStart / lastSustainedEnd
private fun Series.sustainedIndex(a: Int, b: Int, threshold: Double, first: Boolean): Int {
    var start = -1
    var best = -1
    for (i in a..b) {
        if (V[i] >= threshold) {
            if (start < 0) start = i
            if (t[i]-t[start] >= V_DEVICE_SUSTAIN_S) {
                if (first) return start
                best = i
            }
        } else start = -1
    }
    return best
}

// rampEdge
private fun rampEdge(edge: Edge, turn: Turn?, sign: Int, threshold: Double): Edge {
    if (turn?.mode != "asymmetric") return edge
    val c = (if (sign > 0) turn.r else turn.l) ?: return edge
    val dt = threshold/(2*c)
    val time = turn.t+dt*sign
    if (!(dt > 0 && dt <= V_DEVICE_SUSTAIN_S && abs(time-edge.t) <= V_DEVICE_SUSTAIN_S)) return edge
    return Edge(time, turn.y+sign*c*dt*dt)
}

// thresholdEdge
private fun Series.thresholdEdge(i: Int, j: Int, threshold: Double): Edge {
    val edge = Edge(t[i], Y[i])
    if (!(V[j] < threshold && V[i] > threshold)) return edge
    val dt = t[j]-t[i]
    if (abs(dt) <= 0 || abs(dt) > WINDOW_SECONDS/2 || gaps.times.any { (it-t[i])*(it-t[j]) <= 0 }) return edge
    val u = (V[i]-threshold)/(V[i]-V[j])
    val v = 1-u
    return Edge(t[i]+u*dt, Y[i]+(u*u*(1+2*v)*(Y[j]-Y[i])+dt*u*v*(v*V[i]-u*V[j])))
}

// computeRepMetrics: MCVdevice
internal fun Series.deviceWindow(p: Phase, rb: Turn?, rt: Turn?, upFirst: Boolean, trimmed: Boolean): Phase? {
    var ds = sustainedIndex(p.iBot, p.iTop, V_DEVICE_ON, true)
    var de = sustainedIndex(p.iBot, p.iTop, V_DEVICE_OFF, false)
    val sustained = ds >= 0 && de > ds
    if (!sustained) {
        ds = p.iBot
        de = p.iTop
        while (ds < p.iTop && V[ds] < V_DEVICE_ON) ds++
        while (de > ds && V[de] < V_DEVICE_OFF) de--
    }
    if (de <= ds || t[de]-t[ds] <= 1e-9) return null
    var on = thresholdEdge(ds, if (sustained && ds > 0) ds-1 else ds, V_DEVICE_ON)
    var off = thresholdEdge(de, if (sustained && de+1 < n && (!trimmed || de < p.iTop)) de+1 else de, V_DEVICE_OFF)
    if (sustained) {
        on = rampEdge(on, rb, 1, V_DEVICE_ON)
        off = rampEdge(off, rt, -1, V_DEVICE_OFF)
    }
    if (upFirst && on.t < p.start.t) on = p.start
    if (upFirst && off.t > p.end.t) off = p.end
    return if (off.t > on.t && off.y > on.y && !missingBetween(on.t, off.t)) Phase(ds, de, on, off) else null
}
