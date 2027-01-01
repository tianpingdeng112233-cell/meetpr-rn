package com.meetpr.barpath

import kotlin.math.*

private class Reversal(val pair: Int, val i: Int, var amp: Double)

// segmentReps: ordered diagnostic objects have different keys by rejection type.
private fun Series.rejectCandidate(reason: String, at: Double, extra: Pair<String, Any>? = null) {
    rejected.add(buildMap {
        put("reason", reason)
        put("at", at)
        if (extra != null) put(extra.first, extra.second)
    })
}

// segmentReps: turns
private fun Series.turns(moving: List<Run>, home: Double) = (0 until moving.lastIndex).mapNotNull { p ->
    if (p%128 == 0) controls.check()
    val i = moving[p].i1
    if (moving[p].dir == moving[p+1].dir) null else Reversal(p, i, abs(Y[i]-home))
}

// segmentReps: rejoin, microCut, UNRACK
private fun Series.connectedRuns(all: List<Run>, home: Double, band: Double): List<Run> {
    val connected = mutableListOf<Run>()
    for (back in all.indices.reversed()) {
        if (back%128 == 0) controls.check()
        val up = all[back]
        val next = connected.lastOrNull()
        val down = connected.getOrNull(connected.lastIndex-1)
        if (up.dir == 1 && next?.dir == 1 && down?.dir == -1 &&
            abs(Y[down.i1]-home) <= max(band, .40*min(Y[next.i1]-home, Y[down.i0]-Y[down.i1])) &&
            Y[up.i1] > home+D_MERGE && Y[next.i1] > Y[up.i1]+D_MERGE &&
            Y[next.i0] >= Y[up.i1]-D_MERGE && !missingBetween(t[up.i1], t[next.i0])) {
            connected[connected.lastIndex] = Run(1, up.i0, next.i1)
        } else connected.add(up)
    }
    val cut = max(.5*band, 3*sigma)
    val moving = connected.asReversed().filter { abs(Y[it.i1]-Y[it.i0]) >= cut }
    val joined = mutableListOf<Run>()
    for (curr in if (moving.size < 2) all else moving) {
        val prev = joined.lastOrNull()
        if (prev != null && prev.dir == curr.dir && t[curr.i0]-t[prev.i1] < T_MERGE &&
            (home-Y[prev.i1])*curr.dir > D_MERGE) {
            var low = Y[prev.i1]
            var high = low
            for (i in prev.i1..curr.i0) { low = min(low, Y[i]); high = max(high, Y[i]) }
            if (high-low < D_MERGE) {
                joined[joined.lastIndex] = Run(curr.dir, prev.i0, curr.i1)
                continue
            }
        }
        joined.add(curr)
    }
    if (joined.size >= 3 && joined[0].dir == 1) {
        val liftOff = joined[0]
        val lower = if (joined[1].dir == -1 && joined[2].dir == -1) 2 else 1
        val descent = joined[lower]
        val press = joined.getOrNull(lower+1)
        if (press != null && descent.dir == -1 && press.dir == 1 &&
            abs(Y[liftOff.i0]-home) <= D_MERGE && Y[descent.i0] > home+D_MERGE &&
            Y[descent.i1] < home-D_MERGE && Y[press.i1] > home+D_MERGE &&
            Y[descent.i0]-Y[descent.i1] >= ROM_MIN_M && Y[press.i1]-Y[press.i0] >= ROM_MIN_M &&
            t[descent.i0]-t[liftOff.i1] > T_MERGE && abs(X[descent.i0]-X[liftOff.i0]) >= 2*D_MERGE &&
            !missingBetween(t[liftOff.i0], t[press.i1])) {
            rejectCandidate("UNRACK", t[liftOff.i0])
            return joined.drop(lower)
        }
    }
    return joined
}

// segmentReps: candidate acceptance gates
private fun Series.accept(m: Metrics): Boolean {
    val ecc = m.eccentric
    val duration = m.phase.duration
    val hole = gaps.holes.firstOrNull { it.start < m.phase.end.t && it.end > m.phase.start.t }
    when {
        m.rom < ROM_MIN_M -> rejectCandidate("ROM_MIN", m.tStart, "ROM" to m.rom)
        duration !in T_PHASE_MIN..T_PHASE_MAX -> rejectCandidate("CON_DURATION", m.tStart, "d" to duration)
        ecc != null && ecc.end-ecc.start !in T_PHASE_MIN..T_PHASE_MAX ->
            rejectCandidate("ECC_DURATION", m.tStart, "d" to ecc.end-ecc.start)
        m.peakV > V_MAX_REP -> rejectCandidate("V_MAX", m.tStart)
        m.gapCount > 0 -> rejectCandidate("GAP_IN_CONCENTRIC", m.tStart, "frames" to m.gapCount)
        hole != null -> rejectCandidate("TIME_GAP_IN_CONCENTRIC", hole.start)
        else -> {
            val p = m.observed
            val lo = left[p.iBot]
            val hi = right[p.iBot]
            val slow = m.peakV < 2.5*MIN_SPEED_ON
            val atLeft = p.iBot == lo || p.start.t <= t[lo]+1e-9 ||
                !observedEdge(lo, p.iBot, p.start.t, p.start.y, 1, slow)
            if (atLeft || p.iTop >= hi || p.end.t >= t[hi]-1e-9 || !observedEdge(hi, p.iTop, p.end.t, p.end.y, -1, slow)) {
                rejectCandidate("UNOBSERVED_ENDPOINT", if (atLeft) t[lo] else t[hi])
                return false
            }
            val support = WINDOW_SECONDS+CLOCK_EPS_S
            m.boundaryLimited = min(p.start.t-t[lo], t[hi]-p.end.t) < WINDOW_SECONDS/2 ||
                missingBetween(p.start.t-support, p.start.t) || missingBetween(p.end.t, p.end.t+support)
            if (ecc != null) {
                val asym = travelAsymmetry(ecc.rom, m.rom)
                if (asym > ECC_ASYMMETRY) {
                    rejectCandidate("ECC_ASYMMETRIC_DISCARDED", m.tStart, "asym" to asym)
                    m.eccentric = null
                }
            }
            return true
        }
    }
    return false
}

// segmentReps
internal fun Series.segmentReps(): List<Metrics> {
    val runs = buildRuns()
    val rawMoves = runs.count { it.dir != 0 }
    mergeSameDirection(runs)
    val all = runs.filter { it.dir != 0 }.map {
        controls.check()
        val a = snapIndex(it.i0, it.dir == -1)
        val b = snapIndex(it.i1, it.dir != -1)
        if (b > a) Run(it.dir, a, b) else it
    }
    if (all.isEmpty()) return emptyList()
    var home = findHomeLevel()
    val initial = turns(all, home)
    if (initial.isEmpty()) return emptyList()
    val bandPre = .40*percentile(initial.map { it.amp }.toDoubleArray(), .75)
    val moving = connectedRuns(all, home, bandPre)
    val turns = turns(moving, home)
    if (turns.isEmpty()) return emptyList()
    var band = maxOf(.40*percentile(turns.map { it.amp }.toDoubleArray(), .75), 3*sigma, .02)
    if (rawMoves == 2 && all.size == 2 && turns.size == 1 && turns[0].amp < band) {
        roundTripHome(all)?.let {
            home = it
            reviewHome = true
            turns[0].amp = abs(Y[turns[0].i]-home)
            band = maxOf(.40*turns[0].amp, 3*sigma, .02)
        }
    }
    val candidates = turns.filter {
        if (it.amp < band) rejectCandidate("HOME_BAND", t[it.i], "amp" to it.amp)
        it.amp >= band
    }
    var usedUpTo = -1
    val survivors = mutableListOf<Metrics>()
    for (tp in candidates) {
        controls.check()
        if (tp.pair <= usedUpTo) { rejectCandidate("OVERLAP", t[tp.i]); continue }
        val a = moving[tp.pair]
        val b = moving[tp.pair+1]
        val upFirst = a.dir == 1
        var con = if (upFirst) a else b
        val ecc = (if (upFirst) b else a).takeIf { t[it.i1]-t[it.i0] in T_PHASE_MIN..T_PHASE_MAX }
        if (!upFirst && ecc != null) con = lockBeforeExit(ecc, con) ?: beforeRack(con, home)
        val m = computeRepMetrics(ecc, con, upFirst)
        if (m == null) { rejectCandidate("DEGENERATE", t[con.i0]); continue }
        if (!accept(m)) continue
        stationaryMetrics(m, tp.i, a.i0)
        usedUpTo = tp.pair+1
        survivors.add(m)
    }
    if (survivors.size < REL_GATE_MIN_CANDIDATES) return survivors
    val mid = median(survivors.map { it.rom }.toDoubleArray())
    return survivors.filter {
        when {
            it.rom < ROM_REL_LOW*mid -> rejectCandidate("ROM_REL_LOW", it.tStart, "ROM" to it.rom)
            it.rom > ROM_REL_HIGH*mid -> rejectCandidate("ROM_REL_HIGH", it.tStart, "ROM" to it.rom)
            else -> return@filter true
        }
        false
    }
}
