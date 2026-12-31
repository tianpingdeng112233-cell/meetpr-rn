package com.meetpr.barpath

import kotlin.math.*

data class Adjustment(val startSeconds: Double, val endSeconds: Double, val startCM: Double, val endCM: Double)

internal class Metrics(
    val phase: Phase, val observed: Phase, var eccentric: Eccentric?, val device: Phase?,
    val tStart: Double, val tEnd: Double, val peakV: Double, val gapCount: Int, val qualityMedian: Double?,
    val order: String, val pullUncertain: Boolean, val adjustment: Adjustment?, val tail: Double?
) {
    var boundaryLimited = false
    var homeDwell = 0.0
    var pauseDuration = 0.0
    var dwellDetected = 0.0
    var stickV: Double? = null
    val rom = phase.rom
}

// movmean(V, 3, blocks)
private fun Series.movmean(i: Int, lo: Int, hi: Int): Double {
    val a = max(lo, i-1)
    val b = min(hi, i+1)
    var sum = 0.0
    for (j in a..b) sum += V[j]
    return sum/(b-a+1)
}

// computeRepMetrics (barpath-v5, delta = 0)
internal fun Series.computeRepMetrics(ecc: Run?, con: Run, upFirst: Boolean): Metrics? {
    var bot = argExtreme(Y, con.i0, con.i1, false)
    val decision = firstEquivalentPeak(bot, argExtreme(Y, con.i0, con.i1, true))
    var top = decision.first
    var rb = estimateTurnLevel(bot, false)
    var rt = estimateTurnLevel(top, true)
    val tol = max(.001, 3*sigma)
    if (rb.mode == "quiet" && rb.t1 < t[bot] && rb.y-Y[bot] > tol) rb = measuredTurn(bot, 1) ?: rb
    if (decision.second || rt.mode == "quiet" && rt.t0 > t[top] && Y[top]-rt.y > tol) rt = measuredTurn(top, -1) ?: rt
    val slow = (bot..top).none { V[it] >= 2.5*MIN_SPEED_ON }
    rb = supportedTurn(bot, 1, rb, slow)
    rt = supportedTurn(top, -1, rt, slow)
    if (!slow) {
        val duration = t[top]-t[bot]
        rb = smoothStart(bot, 1, rb, duration)
        rt = smoothStart(top, -1, rt, duration)
        rb = pairedBottom(ecc, bot, rb)
        if (!con.beforeRack) rt = continuedFinish(top, rt, rb, ecc)
        else if (rt.mode == "quiet" && rt.t0 > t[top]+.07) rt = measuredTurn(top, -1) ?: rt
    }
    if (rb.mode == "asymmetric") bot = nearestTimeIndex(bot, rb.t)
    if (rt.mode == "asymmetric") top = nearestTimeIndex(top, rt.t)
    val original = Phase(bot, top, Edge(rb.boundary(true), rb.y), Edge(rt.boundary(false), rt.y))
    if (original.rom <= 0 || top <= bot || original.duration <= 0) return null
    val lowering = ecc?.let { eccentric(it, con, original) }
    var phase = original

    // computeRepMetrics.concentricPeak
    fun concentricPeak(): Double {
        var peak = Double.NEGATIVE_INFINITY
        for (i in con.i0..con.i1) {
            if (i%256 == 0) controls.check()
            if (t[i] >= phase.start.t-1e-9 && t[i] <= phase.end.t+1e-9) peak = max(peak, movmean(i, left[i], right[i]))
        }
        return peak
    }
    var peak = concentricPeak()
    var adjustment: Adjustment? = null
    var uncertain = false
    var begin: Turn? = rb
    var finish: Turn? = rt
    if (upFirst && !missingBetween(phase.start.t, phase.end.t)) {
        val win = pullWindow(phase, lowering?.rom)
        if (win == null || lowering != null && win.end.t > lowering.start) uncertain = true
        else if (win.start.t != phase.start.t || win.end.t != phase.end.t) {
            adjustment = Adjustment(win.start.t-phase.start.t, phase.end.t-win.end.t,
                100*(win.start.y-phase.start.y), 100*(phase.end.y-win.end.y))
            if (adjustment.startSeconds > 0) { bot = win.iBot; begin = null }
            if (adjustment.endSeconds != 0.0) { top = win.iTop; finish = null }
            phase = Phase(bot, top, win.start, win.end)
            peak = concentricPeak()
        }
    }
    var tail: Double? = null
    if (lowering != null && ecc.i0 < con.i0) {
        val cut = lockoutTail(phase, lowering.rom, peak)
        if (cut != null) {
            tail = phase.end.t-t[cut]
            phase = Phase(bot, cut, phase.start, Edge(t[cut], Y[cut]))
            finish = null
            peak = concentricPeak()
        }
    }
    val device = deviceWindow(phase, begin, finish, upFirst, tail != null)
    var k0 = min(con.i0, ecc?.i0 ?: con.i0)
    var k1 = max(con.i1, ecc?.i1 ?: con.i1)
    val start = min(phase.start.t, lowering?.start ?: phase.start.t)
    val end = max(phase.end.t, lowering?.end ?: phase.end.t)
    while (k0 > 0 && t[k0-1] >= start) k0--
    while (k1+1 < n && t[k1+1] <= end) k1++
    return Metrics(phase, if (adjustment == null) phase else original, lowering, device,
        min(start, t[k0]), max(end, t[k1]), if (peak.isFinite()) peak else phase.mean,
        gaps.times.count { it >= phase.start.t && it <= phase.end.t },
        if (k1 >= k0) median(q.copyOfRange(k0, k1+1)) else null,
        if (upFirst) "con-first" else "ecc-first", uncertain, adjustment, tail)
}

// dwellEdge
private fun Series.dwellEdge(from: Int, limit: Int, still: Double, dir: Int): Int {
    var last = from
    var run = 0
    var i = from
    while (if (dir > 0) i < limit else i > limit) {
        i += dir
        if (abs(V[i]) < still) { last = i; run = 0 }
        else if (++run > 2) break
    }
    return last
}

// dwellAround
private fun Series.dwellAround(i: Int): Double =
    max(0.0, t[dwellEdge(i, n-1, vOff, 1)]-t[dwellEdge(i, 0, vOff, -1)])

// stickingVelocity / movmean(V,3) without blocks
private fun Series.stickingVelocity(phase: Phase): Double? {
    val first = phase.iBot
    val last = phase.iTop
    val rom = Y[last]-Y[first]
    if (last <= first || rom <= 0) return null
    val band = (Y[first]+.15*rom)..(Y[first]+.85*rom)
    var best = Double.POSITIVE_INFINITY
    for (i in first..last) {
        if (i%256 == 0) controls.check()
        if (Y[i] !in band) continue
        best = min(best, movmean(i, 0, n-1))
    }
    return best.takeIf { it.isFinite() }
}

// computeRepMetrics.dwellDetected / segmentReps
internal fun Series.stationaryMetrics(m: Metrics, turn: Int, depart: Int) {
    val still = vOn*DWELL_STILL_RATIO
    val a = m.phase.iBot
    val b = m.phase.iTop
    m.dwellDetected = (t[dwellEdge(a, b, still, 1)]-t[a])+(t[b]-t[dwellEdge(b, a, still, -1)])
    m.pauseDuration = dwellAround(turn)
    m.homeDwell = dwellAround(depart)
    m.stickV = stickingVelocity(m.phase)
}
