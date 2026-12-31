package com.meetpr.barpath

import kotlin.math.*

internal class Series(
    val t: DoubleArray, val raw: DoubleArray, val X: DoubleArray, val Y: DoubleArray,
    val V: DoubleArray, val q: DoubleArray, val blocks: Blocks, val gaps: Gaps,
    val sigma: Double, val vOn: Double, val vOff: Double, val incompleteRaw: Boolean, val controls: Controls
) {
    val left = blocks.left
    val right = blocks.right
    val n = t.size
    val rejected = mutableListOf<Map<String, Any>>()
    var reviewHome = false

    // missingBetween
    fun missingBetween(a: Double, b: Double) =
        gaps.times.any { it >= a && it <= b } || gaps.holes.any { it.end > a && it.start < b }
}

internal class Analysis(
    val series: Series, val reps: List<Metrics>, val d: Derivative, val scale: Scale,
    val originX: Double, val originY: Double, val valid: Int, val qMin: Double, val metersPerPixel: Double
)

// resolveScale
internal fun resolveScale(samples: List<Sample>, user: Double): Scale {
    val rim = samples.firstOrNull { (it.rimRadiusPx ?: 0.0) > 0 }?.rimRadiusPx
    return Scale(user, user, "user", rim, null, if (rim == null) 0 else 1)
}

// analyzeTracked / tracker-core.analyze / toPhysical
internal fun analyzeTracked(p: Plan, samples: List<Sample>): Analysis {
    val c = p.controls
    val scale = resolveScale(samples, p.r)
    val m = p.request.diameterM/(2*scale.usedRadiusPx)
    val phys = mutableListOf<Sample>()
    val missing = mutableListOf<Double>()
    val exits = mutableListOf<Double>()
    for ((i, s) in samples.withIndex()) {
        if (i%256 == 0) c.check()
        if (s.valid && s.x?.isFinite() == true && s.y?.isFinite() == true) phys.add(s)
        else {
            missing.add(s.time)
            if (s.partialCircle) exits.add(s.time)
        }
    }
    if (phys.size < 8) c.reject("NO_REPS")
    val step = max(4*median(diffArray(p.times)), WINDOW_SECONDS/2)
    val holes = mutableListOf<Hole>()
    for (i in 1 until p.times.size)
        if (p.times[i]-p.times[i-1] > step+1e-9) holes.add(Hole(p.times[i-1], p.times[i]))
    val gaps = Gaps(missing, exits, holes)
    val originX = checkNotNull(phys.first().x)
    val originY = checkNotNull(phys.first().y)
    val qRaw = DoubleArray(phys.size) { phys[it].gamma }
    val qMin = (median(qRaw)-3*1.4826*mad(qRaw)).coerceIn(.10, .30).takeIf { it.isFinite() } ?: .15
    val yRaw = DoubleArray(phys.size) { -(checkNotNull(phys[it].y)-originY)*m }
    val tRaw = DoubleArray(phys.size) { phys[it].time }
    val rawBlocks = gaps.observationBlocks(tRaw)
    val masks = c.classifyPositions(yRaw, rawBlocks)
    c.filterExcursions(tRaw, yRaw, qRaw, rawBlocks, masks.keep)
    val clean = phys.indices.filter { masks.keep[it] }
    val n = clean.size
    if (n < 8) c.reject("NO_REPS")
    val t = DoubleArray(n) { tRaw[clean[it]] }
    val y = DoubleArray(n) { yRaw[clean[it]] }
    val x = DoubleArray(n) { (checkNotNull(phys[clean[it]].x)-originX)*m }
    val q = DoubleArray(n) { qRaw[clean[it]] }
    val blocks = if (n == phys.size) rawBlocks else gaps.observationBlocks(t)
    val d = c.derivative(t, y, blocks)
    val dx = c.derivative(t, x, blocks)
    val sigma = c.quietNoise(t, y, blocks, masks, gaps)
    val vOn = max(MIN_SPEED_ON, 5*(sigma*d.noiseGain))
    val series = Series(t, y, dx.y, d.y, d.v, q, blocks, gaps, sigma, vOn, .4*vOn, n != samples.size, c)
    val reps = series.segmentReps()
    if (reps.isEmpty()) c.reject("NO_REPS")
    return Analysis(series, reps, d, scale, originX, originY, phys.size, qMin, m)
}

// tracker-core.analyze stages 3a / 3b
private fun Controls.filterExcursions(t: DoubleArray, y: DoubleArray, q: DoubleArray, blocks: Blocks, keep: BooleanArray) {
    for (i in 1 until t.lastIndex) {
        if (i%128 == 0) check()
        if (blocks.left[i] == i || blocks.right[i] == i) continue
        if (abs(y[i]-y[i-1])/(t[i]-t[i-1]) > PHYS_SPEED_LIMIT &&
            abs(y[i+1]-y[i])/(t[i+1]-t[i]) > PHYS_SPEED_LIMIT) keep[i] = false
    }
    var l = 0
    var r = 0
    for (i in 1 until t.lastIndex) {
        if (i%16 == 0) check()
        if (blocks.left[i] == i || blocks.right[i] == i) continue
        val a = t[i]-t[i-1]
        val b = t[i+1]-t[i]
        val acc = abs((y[i+1]-y[i])/b-(y[i]-y[i-1])/a)/((a+b)/2)
        if (acc+1e-6 < ACCEL_LIMIT) continue
        l = max(l, blocks.left[i])
        r = max(r, l)
        while (l < i && t[i]-t[l] > QUALITY_BASELINE_S+CLOCK_EPS_S) l++
        while (r <= blocks.right[i] && t[r]-t[i] <= QUALITY_BASELINE_S+CLOCK_EPS_S) r++
        var qWin = Double.POSITIVE_INFINITY
        for (j in l until r) if (abs(t[j]-t[i]) <= EXCURSION_WINDOW_S+CLOCK_EPS_S) qWin = min(qWin, q[j])
        val base = median(q.copyOfRange(l, r))
        if (base <= 0 || qWin >= QUALITY_COLLAPSE_REL*base) continue
        for (j in l until r) if (abs(t[j]-t[i]) <= EXCURSION_WINDOW_S+CLOCK_EPS_S) keep[j] = false
    }
}
